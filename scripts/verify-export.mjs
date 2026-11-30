// 验证导出：调用引擎合成，截获 toDataURL 生成的 PNG，校验尺寸与非空白
const BASE = process.env.APP_URL || 'http://127.0.0.1:4174/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  const res = await fetch('http://127.0.0.1:9222/json/new?about:blank', { method: 'PUT' });
  return (await res.json()).webSocketDebuggerUrl;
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
    } else if (msg.method) listeners.forEach((fn) => fn(msg));
  });
  return {
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        const mid = ++id;
        pending.set(mid, { resolve, reject });
        ws.send(JSON.stringify({ id: mid, method, params }));
      }),
    on: (fn) => listeners.push(fn),
  };
}

async function main() {
  const ws = new WebSocket(await getWsUrl());
  await new Promise((r) => (ws.onopen = r));
  const { send, on } = cdp(ws);
  const errors = [];
  on((m) => {
    if (m.method === 'Runtime.exceptionThrown')
      errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: BASE });
  await sleep(4000);

  const expr = `(async () => {
    const eng = window.planner;
    // 截获下载：把 a.click 改为返回 dataURL
    let captured = null;
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { captured = this.href; };
    eng.exportComposite();
    // 导出含异步图片解码，轮询等待
    for (let i = 0; i < 40 && !captured; i++) await new Promise(r => setTimeout(r, 100));
    HTMLAnchorElement.prototype.click = origClick;
    if (!captured) return { ok: false, reason: 'no download captured' };
    const res = await fetch(captured);
    const blob = await res.blob();
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = captured; });
    // 统计导出图非透明像素
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4 * 500) if (data[i] > 0) painted++;
    return {
      ok: true,
      width: img.width,
      height: img.height,
      bytes: blob.size,
      mime: blob.type,
      paintedRatio: Math.round((painted / (data.length / 4 / 500)) * 1000) / 10,
      isFullResolution: img.width === eng.width && img.height === eng.height,
    };
  })()`;
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify({ export: r.result.value, errors }, null, 2));
  ws.close();
}
main().catch((e) => {
  console.error('EXPORT_VERIFY_FAILED', e);
  process.exit(1);
});
