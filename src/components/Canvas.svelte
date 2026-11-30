<script>
  import { onMount } from 'svelte';
  import Two from 'two.js';
  import {
    project, currentFloorId, selectedPointId, selectedUnitId,
    overlayMode, snapOn, addPointMode, view, pushUndo, updateProject, toast,
  } from '../lib/store.js';
  import { layoutLabels, estimateBox } from '../lib/labels.js';
  import { findFloor, nextPointNo, uid, boundaryLines } from '../lib/model.js';
  import { pointInPolygon } from '../lib/geometry.js';

  let container;
  let two;

  // store 镜像(订阅驱动重绘)
  let P = null, floorId = null, selPt = null, selUnit = null;
  let overlay = 'none', snap = true, addMode = false;
  let V = { scale: 30, cx: 300, cy: 300 };

  const UNIT_FILLS = ['#e3f2fd', '#e8f5e9', '#fff3e0', '#f3e5f5', '#fffde7', '#e0f7fa'];

  // 拖拽瞬态
  let drag = null;       // {type:'pan'|'point', ...}
  let dragSnap = null;   // 吸附指示 {x,y}(屏幕坐标)
  let lastProjectId = null;
  let needsFit = false;

  const w2s = (x, y) => [x * V.scale + V.cx, -y * V.scale + V.cy];
  const s2w = (sx, sy) => [(sx - V.cx) / V.scale, -(sy - V.cy) / V.scale];
  const floor = () => (P ? findFloor(P, floorId) : null);

  onMount(() => {
    two = new Two({ type: Two.Types.svg, autostart: false });
    two.appendTo(container);
    const resize = () => {
      if (!two) return;
      two.renderer.setSize(container.clientWidth, container.clientHeight);
      render();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    const unsubs = [
      project.subscribe((v) => { P = v; render(); }),
      currentFloorId.subscribe((v) => { floorId = v; render(); }),
      selectedPointId.subscribe((v) => { selPt = v; render(); }),
      selectedUnitId.subscribe((v) => { selUnit = v; render(); }),
      overlayMode.subscribe((v) => { overlay = v; render(); }),
      snapOn.subscribe((v) => { snap = v; }),
      addPointMode.subscribe((v) => { addMode = v; render(); }),
      view.subscribe((v) => { V = v; render(); }),
    ];

    const el = two.renderer.domElement;
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointerleave', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      ro.disconnect();
      unsubs.forEach((u) => u());
      two.clear();
    };
  });

  // ---------- 交互 ----------
  function evPos(e) {
    const r = container.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  function hitPoint(sx, sy) {
    const f = floor();
    if (!f) return null;
    let best = null, bd = 9;
    for (const p of f.points) {
      const [px, py] = w2s(p.x, p.y);
      const d = Math.hypot(px - sx, py - sy);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function nearestSnap(wx, wy) {
    const f = floor();
    if (!f) return null;
    const r = 10 / V.scale;
    let best = null, bd = r;
    for (const t of f.snapTargets) {
      const d = Math.hypot(t.x - wx, t.y - wy);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  function onDown(e) {
    if (!P) return;
    const [sx, sy] = evPos(e);
    if (addMode) { addPointAt(sx, sy); return; }
    const hit = hitPoint(sx, sy);
    if (hit) {
      selectedPointId.set(hit.id);
      selectedUnitId.set(null);
      drag = { type: 'point', id: hit.id, moved: false, undo: false };
    } else {
      drag = { type: 'pan', sx, sy, cx: V.cx, cy: V.cy, moved: false };
    }
    two.renderer.domElement.setPointerCapture(e.pointerId);
  }

  function onMove(e) {
    if (!drag) return;
    const [sx, sy] = evPos(e);
    if (drag.type === 'pan') {
      if (Math.abs(sx - drag.sx) + Math.abs(sy - drag.sy) > 3) drag.moved = true;
      view.update((v) => ({ ...v, cx: drag.cx + (sx - drag.sx), cy: drag.cy + (sy - drag.sy) }));
      return;
    }
    // 拖界址点:吸附墙线交点/端点
    const [wx, wy] = s2w(sx, sy);
    let fx = wx, fy = wy;
    dragSnap = null;
    if (snap) {
      const t = nearestSnap(wx, wy);
      if (t) { fx = t.x; fy = t.y; dragSnap = w2s(t.x, t.y); }
    }
    if (!drag.undo) { pushUndo(); drag.undo = true; }
    drag.moved = true;
    const id = drag.id;
    updateProject((p) => {
      const f = findFloor(p, floorId);
      const pt = f.points.find((x) => x.id === id);
      if (pt) { pt.x = fx; pt.y = fy; }
    });
  }

  function onUp(e) {
    if (!drag) return;
    if (drag.type === 'pan' && !drag.moved) {
      // 单击空白:命中户体块则选户,否则清空选择
      const [sx, sy] = evPos(e);
      const [wx, wy] = s2w(sx, sy);
      const f = floor();
      const u = f && f.units.find((u) => pointInPolygon(wx, wy, u.polygon));
      selectedUnitId.set(u ? u.id : null);
      if (!u) selectedPointId.set(null);
    }
    if (drag.type === 'point' && drag.moved) toast('点位已更新,标注已重排');
    drag = null;
    dragSnap = null;
    render();
  }

  function onWheel(e) {
    e.preventDefault();
    const [sx, sy] = evPos(e);
    const [wx, wy] = s2w(sx, sy);
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    view.update((v) => {
      const ns = Math.min(3000, Math.max(1, v.scale * factor));
      return { scale: ns, cx: sx - wx * ns, cy: sy + wy * ns };
    });
  }

  function addPointAt(sx, sy) {
    const [wx, wy] = s2w(sx, sy);
    let fx = wx, fy = wy;
    if (snap) {
      const t = nearestSnap(wx, wy);
      if (t) { fx = t.x; fy = t.y; }
    }
    pushUndo();
    updateProject((p) => {
      const f = findFloor(p, floorId);
      const pt = {
        id: uid('J'), no: nextPointNo(f), x: fx, y: fy,
        unitIds: [], kind: 'manual',
        label: { mode: 'auto', anchor: 1, dx: 0, dy: 0 },
        neighbors: [],
      };
      f.points.push(pt);
      selectedPointId.set(pt.id);
    });
    addPointMode.set(false);
    toast('已落界址点(请在右侧面板补相邻关系)');
  }

  /** 适应视图 */
  export function fit() {
    const f = floor();
    if (!f || !container) return;
    let minx = 1e18, miny = 1e18, maxx = -1e18, maxy = -1e18;
    for (const w of f.walls) {
      for (const [x, y] of [w.a, w.b]) {
        minx = Math.min(minx, x); maxx = Math.max(maxx, x);
        miny = Math.min(miny, y); maxy = Math.max(maxy, y);
      }
    }
    const bw = maxx - minx, bh = maxy - miny;
    const cw = container.clientWidth, ch = container.clientHeight;
    const s = Math.min(cw / bw, ch / bh) * 0.82;
    view.set({
      scale: s,
      cx: cw / 2 - ((minx + maxx) / 2) * s,
      cy: ch / 2 + ((miny + maxy) / 2) * s,
    });
  }

  // ---------- 渲染 ----------
  function polyOf(pts, closed = true) {
    const path = new Two.Path(pts.map((p) => new Two.Anchor(p[0], p[1])), closed);
    return path;
  }

  function render() {
    if (!two || !container) return;
    if (P && P.id !== lastProjectId) { lastProjectId = P.id; needsFit = true; }
    if (needsFit && container.clientWidth > 10 && container.clientHeight > 10) {
      needsFit = false;
      fit();
      return; // fit 会经 view 订阅触发重绘
    }
    two.clear();
    const f = floor();
    if (!P || !f) { two.update(); return; }

    // 相邻层叠加(叠着看相邻关系)
    if (overlay !== 'none') {
      const idx = P.floors.indexOf(f);
      const of = overlay === 'above' ? P.floors[idx + 1] : P.floors[idx - 1];
      if (of) drawGhost(of);
    }

    // 共有部位体块
    for (const c of f.commons) {
      const path = polyOf(c.polygon.map((p) => w2s(p[0], p[1])));
      path.fill = '#cfd8dc'; path.opacity = 0.55; path.stroke = '#90a4ae'; path.linewidth = 1;
      two.add(path);
      const [cx, cy] = w2s(c.center[0], c.center[1]);
      const t = two.makeText(c.name, cx, cy, { size: 10, fill: '#78909c', family: 'sans-serif' });
      t.alignment = 'center'; t.baseline = 'middle';
    }

    // 户体块 + 户界
    f.units.forEach((u, i) => {
      const path = polyOf(u.polygon.map((p) => w2s(p[0], p[1])));
      path.fill = UNIT_FILLS[i % UNIT_FILLS.length];
      path.opacity = u.id === selUnit ? 1 : 0.75;
      path.stroke = u.id === selUnit ? '#6a1b9a' : '#9575cd';
      path.linewidth = u.id === selUnit ? 2.2 : 1.2;
      path.dashes = [6, 4];
      two.add(path);
    });

    // 墙体中心线
    for (const w of f.walls) {
      const [ax, ay] = w2s(w.a[0], w.a[1]);
      const [bx, by] = w2s(w.b[0], w.b[1]);
      const line = two.makeLine(ax, ay, bx, by);
      line.stroke = w.kind === 'outer' ? '#37474f' : '#78909c';
      line.linewidth = w.kind === 'outer' ? 2 : 1;
      if (w.kind === 'inner') line.dashes = [3, 3];
    }

    // 界址线
    for (const { a, b } of boundaryLines(f)) {
      const [ax, ay] = w2s(a.x, a.y);
      const [bx, by] = w2s(b.x, b.y);
      const line = two.makeLine(ax, ay, bx, by);
      line.stroke = '#e53935'; line.linewidth = 1.2;
    }

    // 户室文字(点号标注需要避让的障碍)
    const obstacles = [];
    for (const u of f.units) {
      const text = `${u.code} ${u.usage}`;
      const [cx, cy] = w2s(u.center[0], u.center[1]);
      const { w, h } = estimateBox(text, 11);
      obstacles.push({ x: cx - w / 2, y: cy - h / 2, w, h });
      const t = two.makeText(text, cx, cy, { size: 11, fill: '#546e7a', family: 'sans-serif' });
      t.alignment = 'center'; t.baseline = 'middle';
    }

    // 点号标注自动排布(改任何点号/点位都会整体重排)
    const items = f.points.map((p) => {
      const [sx, sy] = w2s(p.x, p.y);
      return {
        id: p.id, text: p.no, x: sx, y: sy,
        manual: p.label.mode === 'manual',
        anchor: p.label.anchor, dx: p.label.dx, dy: p.label.dy,
        priority: (p.label.mode === 'manual' ? 1000 : 0) + p.unitIds.length * 10,
      };
    });
    const markers = items.map((i) => ({ id: i.id, x: i.x - 4, y: i.y - 4, w: 8, h: 8 }));
    const placements = layoutLabels(items, obstacles, markers);

    // 界址点
    for (const p of f.points) {
      const [sx, sy] = w2s(p.x, p.y);
      const c = two.makeCircle(sx, sy, p.id === selPt ? 4.5 : 2.8);
      c.fill = p.id === selPt ? '#ffb300' : '#e53935';
      c.stroke = p.id === selPt ? '#e65100' : '#b71c1c';
      c.linewidth = 1;
    }

    // 点号标注(白底 + 引线)
    for (const p of f.points) {
      const pl = placements[p.id];
      if (!pl) continue;
      const [sx, sy] = w2s(p.x, p.y);
      const { w, h } = estimateBox(p.no, 12);
      const lead = two.makeLine(sx, sy, pl.x, pl.y);
      lead.stroke = '#ef9a9a'; lead.linewidth = 0.7;
      const bg = two.makeRectangle(pl.x, pl.y, w, h);
      bg.fill = '#ffffff'; bg.opacity = 0.85; bg.stroke = pl.auto ? 'none' : '#90caf9'; bg.linewidth = 1;
      const t = two.makeText(p.no, pl.x, pl.y, { size: 12, fill: '#b71c1c', family: 'sans-serif', weight: pl.auto ? 'normal' : 'bold' });
      t.alignment = 'center'; t.baseline = 'middle';
    }

    // 选中点的相邻关系与边长
    const sel = f.points.find((p) => p.id === selPt);
    if (sel) {
      const [sx, sy] = w2s(sel.x, sel.y);
      for (const nid of sel.neighbors) {
        const q = f.points.find((x) => x.id === nid);
        if (!q) continue;
        const [qx, qy] = w2s(q.x, q.y);
        const line = two.makeLine(sx, sy, qx, qy);
        line.stroke = '#ff8f00'; line.linewidth = 2.5;
        const len = Math.hypot(sel.x - q.x, sel.y - q.y).toFixed(3);
        two.makeText(len, (sx + qx) / 2 + 8, (sy + qy) / 2 - 8, { size: 10, fill: '#e65100', family: 'monospace' });
      }
    }

    // 加点模式:显示吸附目标
    if (addMode) {
      for (const t of f.snapTargets) {
        const [sx, sy] = w2s(t.x, t.y);
        const c = two.makeCircle(sx, sy, 3.5);
        c.fill = 'none'; c.stroke = '#1e88e5'; c.linewidth = 1;
      }
    }

    // 吸附指示
    if (dragSnap) {
      const c = two.makeCircle(dragSnap[0], dragSnap[1], 7);
      c.fill = 'none'; c.stroke = '#1e88e5'; c.linewidth = 1.6;
    }

    two.update();
  }

  function drawGhost(of) {
    for (const u of of.units) {
      const path = polyOf(u.polygon.map((p) => w2s(p[0], p[1])));
      path.fill = '#eceff1'; path.opacity = 0.5; path.stroke = '#b0bec5'; path.linewidth = 0.8;
      two.add(path);
    }
    for (const w of of.walls) {
      const [ax, ay] = w2s(w.a[0], w.a[1]);
      const [bx, by] = w2s(w.b[0], w.b[1]);
      const line = two.makeLine(ax, ay, bx, by);
      line.stroke = '#cfd8dc'; line.linewidth = 1;
    }
    for (const p of of.points) {
      const [sx, sy] = w2s(p.x, p.y);
      const c = two.makeCircle(sx, sy, 2.5);
      c.fill = 'none'; c.stroke = '#90a4ae'; c.linewidth = 1;
      const t = two.makeText(p.no, sx + 12, sy - 6, { size: 9, fill: '#90a4ae', family: 'sans-serif' });
      t.alignment = 'center'; t.baseline = 'middle';
    }
  }
</script>

<div class="canvas-wrap" bind:this={container} class:addmode={addMode}></div>

<style>
  .canvas-wrap {
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #fafafa;
    cursor: default;
  }
  .canvas-wrap.addmode { cursor: crosshair; }
</style>
