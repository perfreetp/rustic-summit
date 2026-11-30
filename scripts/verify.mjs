// 通过 Chrome DevTools Protocol 做运行时校验：等待工程异步铺层完成，
// 检查画布是否真正绘制了内容、图层/调查对象数量，并捕获控制台错误。
const BASE = process.env.APP_URL || 'http://127.0.0.1:5174/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  const res = await fetch('http://127.0.0.1:9222/json/new?about:blank', {
    method: 'PUT',
  });
  const tab = await res.json();
  return tab.webSocketDebuggerUrl;
}

function cdp(ws) {
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method) {
      listeners.forEach((fn) => fn(msg));
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  const on = (fn) => listeners.push(fn);
  return { send, on };
}

async function main() {
  const wsUrl = await getWsUrl();
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => (ws.onopen = r));
  const { send, on } = cdp(ws);
  const errors = [];
  on((m) => {
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      errors.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  const loaded = new Promise((resolve) => {
    const fn = (m) => {
      if (m.method === 'Page.loadEventFired') {
        resolve();
      }
    };
    on(fn);
  });
  await send('Page.navigate', { url: BASE });
  await Promise.race([
    loaded,
    new Promise((r) => setTimeout(r, 8000)),
  ]);
  await sleep(800);

  // 轮询等待 Solid store ready（工程异步铺层完成）
  const readyExpr = `(() => {
    const stage = document.querySelector('.stage');
    const composite = document.querySelector('#composite');
    const fabricCanvas = document.querySelector('#fabric');
    const loading = document.querySelector('.loading-mask');
    const layerItems = document.querySelectorAll('.layer-item').length;
    const surveyCards = document.querySelectorAll('.survey-card').length;
    // 读取复合画布非透明像素比例，验证确实绘制了内容
    let painted = 0;
    if (composite) {
      const ctx = composite.getContext('2d');
      const w = composite.width, h = composite.height;
      const data = ctx.getImageData(0, 0, w, h).data;
      for (let i = 3; i < data.length; i += 4 * 400) if (data[i] > 0) painted++;
      painted = Math.round((painted / (data.length / 4 / 400)) * 1000) / 10;
    }
    return {
      ready: !loading,
      layerItems,
      surveyCards,
      compositeSize: composite ? composite.width + 'x' + composite.height : null,
      fabricSize: fabricCanvas ? fabricCanvas.width + 'x' + fabricCanvas.height : null,
      paintedPct: painted,
      title: document.title,
    };
  })()`;

  let state = null;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    const r = await send('Runtime.evaluate', { expression: readyExpr, returnByValue: true });
    state = r.result.value;
    if (state.ready && state.paintedPct > 0) break;
  }

  // 通过引擎 API 做确定性验证：笔刷 -> 历史 -> 撤销/重做 -> 选区变换对齐
  const brushExpr = `(async () => {
    const eng = window.planner;
    const mask = eng.layers.mask;
    const mctx = mask.getContext('2d', { willReadFrequently: true });
    const cx = mask.width >> 1, cy = mask.height >> 1;
    const alphaAt = (x, y) => mctx.getImageData(x, y, 1, 1).data[3];
    const before = alphaAt(cx, cy);

    // 1) 模拟一笔加湿：走与指针完全相同的 history + applyBrush 路径
    eng.history.beginStroke();
    eng.applyBrush(cx - 120, cy, cx, cy);
    eng.applyBrush(cx, cy, cx + 120, cy + 40);
    eng.history.commit('stroke', '加湿笔刷', mask);
    const afterStroke = alphaAt(cx, cy);
    const canUndoAfterStroke = eng.history.canUndo;

    // 2) 撤销，应回到落笔前
    eng.undo();
    const afterUndo = alphaAt(cx, cy);
    const canRedoAfterUndo = eng.history.canRedo;

    // 3) 重做，应恢复
    eng.redo();
    const afterRedo = alphaAt(cx, cy);

    // 4) 选区变换：建框、缩放，验证蒙版随矩阵迁移且有历史
    eng.setTool('select');
    eng.createSelection({ x: cx - 200, y: cy - 150, w: 400, h: 300 });
    const rect = eng.selection;
    rect.set({ scaleX: 1.4, scaleY: 0.7 });
    eng.syncMaskToSelection();
    const transformedBounds = (() => {
      const c = rect.getCoords();
      return { xs: c.map(p=>Math.round(p.x)), ys: c.map(p=>Math.round(p.y)) };
    })();
    eng.commitSelectionTransform();
    const canUndoAfterTransform = eng.history.canUndo;

    // 5) 图层可见性开关
    eng.setLayerVisible('trees', false);
    const storeTreesVisible = document.querySelectorAll('.layer-item')[4]?.querySelector('input')?.checked;

    // 6) 植被随湿度联动：在沟岸过渡带（中心线旁、初始低湿的边缘格）加湿，株丛数应增加
    const vegBefore = eng.vegCount;
    const cl = eng.centerline;
    const mid = cl[Math.floor(cl.length / 2)];
    const next = cl[Math.floor(cl.length / 2) + 1];
    const dx = next.x - mid.x, dy = next.y - mid.y;
    const len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len; // 法线方向
    // 沿法线偏移到沟岸边缘（初始湿度接近 0 的过渡带）
    const tx = Math.round(mid.x + nx * 150);
    const ty = Math.round(mid.y + ny * 150);
    const edgeAlphaBefore = mctx.getImageData(tx, ty, 1, 1).data[3];
    eng.setTool('brushAdd');
    eng.setBrush({ size: 260, hardness: 0.4, flow: 0.9 });
    eng.history.beginStroke();
    for (let k = 0; k < 14; k++) eng.applyBrush(tx - 120, ty, tx + 120, ty);
    eng.history.commit('stroke', '沟岸加湿', mask);
    eng.afterMaskEdit();
    const vegAfter = eng.vegCount;
    const alphaWet = mctx.getImageData(tx, ty, 1, 1).data[3];

    return {
      before, afterStroke, afterUndo, afterRedo,
      strokeRaisedAlpha: afterStroke > before,
      undoRestored: afterUndo === before,
      redoReapplied: afterRedo === afterStroke,
      canUndoAfterStroke, canRedoAfterUndo, canUndoAfterTransform,
      transformedBounds,
      selectionStillExists: !!eng.selection,
      storeTreesVisible,
      edgeAlphaBefore, alphaWet,
      vegBefore, vegAfter, vegGrew: vegAfter > vegBefore,
    };
  })()`;
  const brushRes = await send('Runtime.evaluate', { expression: brushExpr, awaitPromise: true, returnByValue: true });

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.SHOT_OUT, Buffer.from(shot.data, 'base64'));

  console.log(JSON.stringify({ state, brush: brushRes.result.value, consoleErrors: errors }, null, 2));
  ws.close();
}

main().catch((e) => {
  console.error('VERIFY_FAILED', e);
  process.exit(1);
});
