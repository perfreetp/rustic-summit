/*!
 * geo.js — 坝址地形可视化核心几何引擎（纯函数，无浏览器依赖，可在 Node 中测试）
 * UMD: window.Geo / module.exports
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Geo = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ============ 基础工具 ============ */

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist2 = (ax, ay, bx, by) => {
    const dx = ax - bx, dy = ay - by;
    return dx * dx + dy * dy;
  };
  const dist = (ax, ay, bx, by) => Math.sqrt(dist2(ax, ay, bx, by));

  function pointSegDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return dist(px, py, ax, ay);
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
    return dist(px, py, ax + t * dx, ay + t * dy);
  }

  function pointInPolygon(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > y) !== (yj > y)) &&
        (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function polylineLength(pts) {
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    return L;
  }

  // 道格拉斯-普克化简（平面 xy）
  function douglasPeucker(points, eps) {
    if (points.length < 3 || eps <= 0) return points.slice();
    const keep = new Uint8Array(points.length);
    keep[0] = keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    while (stack.length) {
      const [first, last] = stack.pop();
      let maxD = -1, idx = -1;
      const a = points[first], b = points[last];
      for (let i = first + 1; i < last; i++) {
        const d = pointSegDist(points[i][0], points[i][1], a[0], a[1], b[0], b[1]);
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (maxD > eps && idx > 0) {
        keep[idx] = 1;
        stack.push([first, idx], [idx, last]);
      }
    }
    const out = [];
    for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
    return out;
  }

  /* ============ 确定性值噪声 ============ */

  function hash2(ix, iy) {
    const h = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function vnoise(x, y) {
    const sx = x / 75, sy = y / 75;
    const ix = Math.floor(sx), iy = Math.floor(sy);
    const fx = smooth(sx - ix), fy = smooth(sy - iy);
    const a = hash2(ix, iy), b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
  }

  /* ============ 默认坝址地形（峡谷 + 下游山脊 + 右岸台阶） ============ */

  function defaultHeight(x, y) {
    let z = 880 - 0.010 * y;                                   // 河床纵坡，下游(+y)降低
    const ax = Math.abs(x);
    z += 40 * Math.pow(ax / 130, 1.55);                       // 峡谷谷坡
    if (x < 0) z += 60 * Math.pow(-x / 420, 1.8);             // 左岸更陡峻
    if (x > 0) z += 26 * Math.pow(x / 560, 1.7);              // 右岸相对缓
    // 右岸台阶（弃渣场候选台地）
    z -= 26 * Math.exp(-((x - 540) * (x - 540)) / (2 * 170 * 170)) *
          Math.exp(-((y - 920) * (y - 920)) / (2 * 260 * 260));
    // 下游阻挡山脊（视线校核演示用，窄而高）
    z += 115 * Math.exp(-((y - 440) * (y - 440)) / (2 * 120 * 120)) *
          Math.exp(-((x - 180) * (x - 180)) / (2 * 300 * 300));
    // 起伏山峦
    z += 14 * Math.sin(x / 240 + 1.3) * Math.sin(y / 330 - 0.6);
    z += 9 * Math.sin(x / 120 + y / 200 + 2.1);
    z += 6 * Math.sin(y / 90 + 0.4) * Math.cos(x / 170);
    z += (vnoise(x, y) - 0.5) * 14;
    return z;
  }

  /* ============ 规则网格 ============ */

  function createGrid(xmin, xmax, ymin, ymax, step) {
    const xs = [], ys = [];
    for (let x = xmin; x <= xmax + 1e-9; x += step) xs.push(+x.toFixed(2));
    for (let y = ymin; y <= ymax + 1e-9; y += step) ys.push(+y.toFixed(2));
    const z = Array.from({ length: ys.length }, () => new Array(xs.length).fill(0));
    return { xs, ys, z, xmin, xmax, ymin, ymax, step };
  }

  function sampleTerrain(grid, hFn) {
    for (let j = 0; j < grid.ys.length; j++)
      for (let i = 0; i < grid.xs.length; i++)
        grid.z[j][i] = +hFn(grid.xs[i], grid.ys[j]).toFixed(2);
    grid.zmin = Infinity; grid.zmax = -Infinity;
    for (const row of grid.z) for (const v of row) {
      if (v < grid.zmin) grid.zmin = v;
      if (v > grid.zmax) grid.zmax = v;
    }
    return grid;
  }

  function bilinear(grid, x, y) {
    const { xs, ys, z } = grid;
    if (x < xs[0] || x > xs[xs.length - 1] || y < ys[0] || y > ys[ys.length - 1]) return null;
    let i = 0; while (i < xs.length - 2 && xs[i + 1] < x) i++;
    let j = 0; while (j < ys.length - 2 && ys[j + 1] < y) j++;
    const tx = (x - xs[i]) / ((xs[i + 1] - xs[i]) || 1e-12);
    const ty = (y - ys[j]) / ((ys[j + 1] - ys[j]) || 1e-12);
    return lerp(lerp(z[j][i], z[j][i + 1], tx), lerp(z[j + 1][i], z[j + 1][i + 1], tx), ty);
  }

  /* ============ 等高线：移动方块 + 线段拼环 ============ */

  function marchingSquares(grid, level) {
    const { xs, ys, z } = grid;
    const nx = xs.length, ny = ys.length;
    const segments = [];
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const interp = (va, vb, pa, pb) => {
      const d = vb - va;
      const t = Math.abs(d) < 1e-9 ? 0.5 : (level - va) / d;
      return [lerp(pa[0], pb[0], t), lerp(pa[1], pb[1], t)];
    };
    // 边: 0=底 1=右 2=顶 3=左
    const TABLE = {
      1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]],
      5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]],
      8: [[2, 3]], 9: [[0, 3]], 10: [[0, 1], [2, 3]],
      11: [[1, 2]], 12: [[1, 3]], 13: [[0, 1]], 14: [[0, 3]]
    };
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const v00 = z[j][i], v10 = z[j][i + 1], v11 = z[j + 1][i + 1], v01 = z[j + 1][i];
        let idx = 0;
        if (v00 > level) idx |= 1;
        if (v10 > level) idx |= 2;
        if (v11 > level) idx |= 4;
        if (v01 > level) idx |= 8;
        if (idx === 0 || idx === 15) continue;
        const x0 = xs[i], x1 = xs[i + 1], y0 = ys[j], y1 = ys[j + 1];
        const bot = Math.abs(v10 - v00) < 1e-9 ? mid([x0, y0], [x1, y0]) : interp(v00, v10, [x0, y0], [x1, y0]);
        const right = Math.abs(v11 - v10) < 1e-9 ? mid([x1, y0], [x1, y1]) : interp(v10, v11, [x1, y0], [x1, y1]);
        const top = Math.abs(v11 - v01) < 1e-9 ? mid([x0, y1], [x1, y1]) : interp(v01, v11, [x0, y1], [x1, y1]);
        const left = Math.abs(v01 - v00) < 1e-9 ? mid([x0, y0], [x0, y1]) : interp(v00, v01, [x0, y0], [x0, y1]);
        const edges = [bot, right, top, left];
        for (const pair of TABLE[idx]) segments.push([edges[pair[0]], edges[pair[1]]]);
      }
    }
    return stitchSegments(segments);
  }

  function qkey(p) { return Math.round(p[0] * 10) + '_' + Math.round(p[1] * 10); }

  function stitchSegments(segments) {
    const adj = new Map();
    for (const [a, b] of segments) {
      const ka = qkey(a), kb = qkey(b);
      if (!adj.has(ka)) adj.set(ka, []);
      if (!adj.has(kb)) adj.set(kb, []);
      adj.get(ka).push({ to: kb, p: b });
      adj.get(kb).push({ to: ka, p: a });
    }
    const used = new Set();
    const rings = [];
    const edgeId = (a, b) => a < b ? a + '|' + b : b + '|' + a;
    const consumed = new Set();
    for (const [start, links] of adj) {
      for (let li = 0; li < links.length; li++) {
        const eid = edgeId(start, links[li].to);
        if (consumed.has(eid)) continue;
        consumed.add(eid);
        let prevKey = start, cur = links[li];
        const ring = [lookupPoint(adj, start), cur.p];
        let guard = 0;
        while (cur.to !== start && guard++ < 20000) {
          const nexts = adj.get(cur.to) || [];
          let nxt = null;
          for (const cand of nexts) {
            const ce = edgeId(cur.to, cand.to);
            if (!consumed.has(ce)) { nxt = cand; consumed.add(ce); break; }
          }
          if (!nxt) break;
          ring.push(nxt.p);
          prevKey = cur.to;
          cur = { to: nxt.to, p: nxt.p };
        }
        if (ring.length >= 2) rings.push(ring);
      }
    }
    return rings;
  }
  function lookupPoint(adj, key) {
    const links = adj.get(key);
    return links && links.length ? (links[0].p) : null;
  }

  function buildContours(grid, interval, eps) {
    const lo = Math.ceil(grid.zmin / interval) * interval;
    const hi = Math.floor(grid.zmax / interval) * interval;
    const out = [];
    let cid = 0;
    for (let level = lo; level <= hi + 1e-9; level += interval) {
      const raw = marchingSquares(grid, level);
      const rings = raw.map(r => douglasPeucker(r, eps == null ? 9 : eps)).filter(r => r.length >= 2);
      if (rings.length) out.push({ id: 'c' + (cid++), level: +level.toFixed(1), rings });
    }
    return out;
  }

  /* ============ 桩号（沿河谷轴 y，坝轴线 y=0） ============ */

  const chainageOf = (p) => p[1];
  function formatChainage(y) {
    const abs = Math.abs(y);
    const km = Math.floor(abs / 1000);
    const m = (abs - km * 1000).toFixed(1).padStart(5, '0');
    const side = y >= 0 ? '下游' : '上游';
    return `K${km}+${m}（${side}）`;
  }
  function formatKShort(y) {
    const abs = Math.abs(y);
    const km = Math.floor(abs / 1000);
    const m = (abs - km * 1000).toFixed(0).padStart(3, '0');
    return `K${km}+${m}`;
  }

  /* ============ 开挖面 ============ */

  function buildExcavation(id, bank, name, line2d, grid, depth) {
    const vertices = line2d.map(([x, y]) => {
      const zg = +bilinear(grid, x, y).toFixed(2);
      return { x, y, zg, zc: +(zg - depth).toFixed(2), k: +y.toFixed(1) };
    });
    // 开挖面条带：原地面线 + 开挖底线反向闭合
    const band = vertices.map(v => [v.x, v.y])
      .concat(vertices.slice().reverse().map(v => [v.x, v.y]));
    return { id, bank, name, depth, vertices, band };
  }

  function centroid(ring) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const f = ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
      a += f; cx += (ring[i][0] + ring[j][0]) * f; cy += (ring[i][1] + ring[j][1]) * f;
    }
    a *= 0.5;
    if (Math.abs(a) < 1e-9) {
      cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
      cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    } else {
      cx /= 6 * a; cy /= 6 * a;
    }
    return [cx, cy];
  }

  function meanGroundInside(grid, ring) {
    let sum = 0, n = 0;
    const step = grid.step * 2;
    for (let y = grid.ymin; y <= grid.ymax; y += step) {
      for (let x = grid.xmin; x <= grid.xmax; x += step) {
        if (pointInPolygon(x, y, ring)) { const z = bilinear(grid, x, y); if (z != null) { sum += z; n++; } }
      }
    }
    return n ? sum / n : null;
  }

  /* ============ 地形剖面与视线遮挡 ============ */

  function terrainProfile(grid, p0, p1, step) {
    const L = dist(p0[0], p0[1], p1[0], p1[1]);
    const n = Math.max(2, Math.ceil(L / (step || 10)));
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = lerp(p0[0], p1[0], t), y = lerp(p0[1], p1[1], t);
      out.push({ t, d: +(L * t).toFixed(2), x: +x.toFixed(2), y: +y.toFixed(2), z: +bilinear(grid, x, y).toFixed(2) });
    }
    return out;
  }

  /**
   * 视线遮挡分析
   * p0/p1: [x,y,z]；clearance: 净空(m)；步长默认 10m
   * 返回逐采样点状态与连续遮挡段（含桩号区间、最大入岩深度）
   */
  function analyzeSightline(grid, p0, p1, opts) {
    opts = opts || {};
    const clearance = opts.clearance || 0;
    const step = opts.step || 10;
    const L = dist(p0[0], p0[1], p1[0], p1[1]);
    const n = Math.max(2, Math.ceil(L / step));
    const samples = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = lerp(p0[0], p1[0], t), y = lerp(p0[1], p1[1], t);
      const sightZ = lerp(p0[2], p1[2], t);
      const ground = bilinear(grid, x, y);
      const blocked = ground != null && sightZ - clearance < ground;
      samples.push({
        t, d: +(L * t).toFixed(1), x: +x.toFixed(2), y: +y.toFixed(1),
        sightZ: +sightZ.toFixed(2), ground: ground == null ? null : +ground.toFixed(2),
        penetration: ground == null ? 0 : +(ground - (sightZ - clearance)).toFixed(2),
        blocked
      });
    }
    // 合并连续遮挡段
    const segments = [];
    let i = 0;
    while (i < samples.length) {
      if (!samples[i].blocked) { i++; continue; }
      const start = i;
      while (i < samples.length && samples[i].blocked) i++;
      const end = i - 1;
      let maxP = -Infinity, at = null;
      for (let k = start; k <= end; k++) {
        if (samples[k].penetration > maxP) { maxP = samples[k].penetration; at = samples[k]; }
      }
      segments.push({
        kStart: +samples[start].y.toFixed(1),
        kEnd: +samples[end].y.toFixed(1),
        dStart: samples[start].d, dEnd: samples[end].d,
        maxPenetration: +maxP.toFixed(2),
        at: at ? { x: at.x, y: at.y, ground: at.ground, sightZ: at.sightZ } : null
      });
    }
    const blockedLen = segments.reduce((s, g) => s + (g.dEnd - g.dStart), 0);
    return {
      p0, p1, length: +L.toFixed(1), clearance,
      blocked: segments.length > 0,
      blockedRatio: +(blockedLen / L).toFixed(3),
      segments, samples
    };
  }

  /* ============ 高程分层配色（浏览器离屏画布） ============ */

  const BAND_PALETTE = [
    '#1a3a52', '#1f5c6b', '#2e7d6b', '#4c9a54', '#8bbf4d',
    '#c7d95a', '#e8c95a', '#e5a44b', '#d97b3f', '#c25438', '#9c3f46'
  ];

  function renderElevationOverlay(canvas, grid, bandStep, opacity) {
    if (typeof document === 'undefined') return null;
    const W = canvas.width || 900, H = canvas.height || 900;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(W, H);
    const lo = Math.floor(grid.zmin / bandStep) * bandStep;
    const nBands = Math.ceil((grid.zmax - lo) / bandStep) + 1;
    const colorAt = (z) => {
      const idx = clamp(Math.floor((z - lo) / bandStep), 0, BAND_PALETTE.length - 1);
      const hex = BAND_PALETTE[idx % BAND_PALETTE.length];
      return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    };
    for (let py = 0; py < H; py++) {
      const y = grid.ymax - (py / (H - 1)) * (grid.ymax - grid.ymin);
      for (let px = 0; px < W; px++) {
        const x = grid.xmin + (px / (W - 1)) * (grid.xmax - grid.xmin);
        const z = bilinear(grid, x, y);
        const [r, g, b] = colorAt(z);
        const o = (opacity == null ? 0.55 : opacity) * 255;
        const k = (py * W + px) * 4;
        img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = o;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  /* ============ 标注防重叠（屏幕空间网格哈希） ============ */

  function declutterLabels(items, minPx) {
    const cell = minPx || 46;
    const occupied = new Set();
    const out = [];
    // 优先级高的先占位
    const sorted = items.slice().sort((a, b) => (a.priority || 0) - (b.priority || 0));
    for (const it of sorted) {
      const cx = Math.round(it.px / cell), cy = Math.round(it.py / cell);
      const key = cx + '_' + cy;
      if (occupied.has(key)) continue;
      occupied.add(key);
      out.push(it);
    }
    return out;
  }

  /* ============ 数据导入 ============ */

  function parseCSV(text) {
    const rows = [];
    const lines = text.split(/\r?\n/);
    let header = null;
    for (let ln = 0; ln < lines.length; ln++) {
      const line = lines[ln].trim();
      if (!line) continue;
      const parts = line.split(/[,\t;]|\s+/).filter(s => s !== '');
      if (ln === 0 && /[a-zA-Z]/.test(line)) { header = parts.map(s => s.toLowerCase()); continue; }
      if (parts.length < 3) continue;
      const nums = parts.map(Number);
      if (nums.some(v => Number.isNaN(v))) continue;
      if (header) {
        const xi = Math.max(0, header.findIndex(h => h === 'x' || h.includes('东') || h.includes('lon')));
        const yi = Math.max(0, header.findIndex(h => h === 'y' || h.includes('北') || h.includes('lat')));
        const zi = header.findIndex(h => h === 'z' || h.includes('高') || h.includes('ele'));
        rows.push([nums[xi], nums[yi], nums[zi >= 0 ? zi : 2]]);
      } else {
        rows.push([nums[0], nums[1], nums[2]]);
      }
    }
    return rows;
  }

  // 离散点 → 规则网格：规则排列直接填充，否则分箱均值 + 邻域补洞
  function pointsToGrid(rows, step) {
    const xs = [...new Set(rows.map(r => +r[0].toFixed(2)))].sort((a, b) => a - b);
    const ys = [...new Set(rows.map(r => +r[1].toFixed(2)))].sort((a, b) => a - b);
    const regular = rows.length === xs.length * ys.length;
    if (regular) {
      const grid = createGrid(xs[0], xs[xs.length - 1], ys[0], ys[ys.length - 1], xs[1] - xs[0]);
      const ix = new Map(xs.map((v, i) => [v, i])), iy = new Map(ys.map((v, i) => [v, i]));
      for (const [x, y, z] of rows) grid.z[iy.get(+y.toFixed(2))][ix.get(+x.toFixed(2))] = z;
      grid.zmin = Math.min(...rows.map(r => r[2])); grid.zmax = Math.max(...rows.map(r => r[2]));
      return grid;
    }
    const st = step || Math.max((xs[xs.length - 1] - xs[0]) / 120, (ys[ys.length - 1] - ys[0]) / 120);
    const grid = createGrid(xs[0], xs[xs.length - 1], ys[0], ys[ys.length - 1], st);
    const cnt = Array.from({ length: grid.ys.length }, () => new Array(grid.xs.length).fill(0));
    for (const [x, y, z] of rows) {
      const i = clamp(Math.round((x - grid.xmin) / st), 0, grid.xs.length - 1);
      const j = clamp(Math.round((y - grid.ymin) / st), 0, grid.ys.length - 1);
      grid.z[j][i] += z; cnt[j][i]++;
    }
    for (let j = 0; j < grid.ys.length; j++)
      for (let i = 0; i < grid.xs.length; i++)
        if (cnt[j][i]) grid.z[j][i] /= cnt[j][i];
    // 邻域扩散补洞
    for (let pass = 0; pass < 6; pass++) {
      let holes = 0;
      for (let j = 0; j < grid.ys.length; j++) for (let i = 0; i < grid.xs.length; i++) {
        if (cnt[j][i] === 0) {
          let s = 0, n = 0;
          for (const [dj, di] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const jj = j + dj, ii = i + di;
            if (jj >= 0 && jj < grid.ys.length && ii >= 0 && ii < grid.xs.length && (cnt[jj][ii] || (pass > 0 && grid.z[jj][ii]))) {
              s += grid.z[jj][ii]; n++;
            }
          }
          if (n) { grid.z[j][i] = s / n; cnt[j][i] = 1; } else holes++;
        }
      }
      if (!holes) break;
    }
    let zmin = Infinity, zmax = -Infinity;
    for (const row of grid.z) for (const v of row) { zmin = Math.min(zmin, v); zmax = Math.max(zmax, v); }
    grid.zmin = zmin; grid.zmax = zmax;
    return grid;
  }

  function parseGeoJSONContours(geo) {
    const feats = geo.type === 'FeatureCollection' ? geo.features :
      (geo.type === 'Feature' ? [geo] : []);
    const out = [];
    let cid = 0;
    const pickLevel = (props, fallback) => {
      if (!props) return fallback;
      for (const k of ['level', 'elevation', 'ELEV', 'HEIGHT', '高程', '等高距', 'z']) {
        if (props[k] != null && !Number.isNaN(+props[k])) return +props[k];
      }
      return fallback;
    };
    for (const f of feats) {
      const g = f.geometry || f;
      const lines = g.type === 'LineString' ? [g.coordinates] :
        g.type === 'MultiLineString' ? g.coordinates : [];
      const level = pickLevel(f.properties, cid * 20);
      for (const coords of lines) {
        const ring = coords.map(c => [+c[0], +c[1]]);
        out.push({ id: 'gj' + (cid++), level, rings: [douglasPeucker(ring, 6)] });
      }
    }
    // 同高程合并为一条 contour 项
    const map = new Map();
    for (const c of out) {
      if (!map.has(c.level)) map.set(c.level, { id: 'c' + map.size, level: c.level, rings: [] });
      map.get(c.level).rings.push(...c.rings);
    }
    return [...map.values()];
  }

  /* ============ 示例工程 ============ */

  function generateSampleProject() {
    const grid = sampleTerrain(createGrid(-1100, 1100, -1500, 1500, 25), defaultHeight);
    const contours = buildContours(grid, 20, 9);

    const leftLine = [[-620, -420], [-480, -260], [-360, -80], [-300, 120], [-280, 300], [-330, 480], [-420, 620]];
    const rightLine = [[300, -400], [330, -200], [380, 20], [450, 240], [520, 430], [560, 600], [600, 720]];
    const excavations = [
      buildExcavation('exL', 'left', '左岸岸坡开挖线', leftLine, grid, 28),
      buildExcavation('exR', 'right', '右岸岸坡开挖线', rightLine, grid, 24)
    ];

    const dam = { id: 'dam', p1: [-820, 0], p2: [820, 0], crestZ: 950, width: 18 };

    const spoilRing = [[360, 760], [640, 740], [700, 940], [620, 1100], [380, 1080], [320, 920]];
    const c = centroid(spoilRing);
    const mg = meanGroundInside(grid, spoilRing);
    const spoils = [{
      id: 'sp1', name: '1# 弃渣场（右岸下游台阶）',
      polygon: spoilRing, centroid: c,
      topZ: +(mg + 28).toFixed(1), area: polygonArea(spoilRing)
    }];

    // 预置视线：坝顶中点 → 弃渣场中心
    const sightP0 = [0, 0, dam.crestZ];
    const sightP1 = [+c[0].toFixed(1), +c[1].toFixed(1), spoils[0].topZ];
    const sights = [analyzeSightline(grid, sightP0, sightP1, { clearance: 2 })];
    sights[0].id = 'sl1';
    sights[0].name = '坝顶 → 1#弃渣场';

    return {
      meta: { name: '示例工程 · 峡谷坝址', note: '程序生成的演示地形，含下游阻挡山脊与右岸弃渣台阶' },
      grid, contours, excavations, dam, spoils, sights
    };
  }

  function polygonArea(ring) {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return Math.abs(a / 2);
  }

  return {
    clamp, lerp, dist, dist2, pointSegDist, pointInPolygon, polylineLength,
    douglasPeucker, defaultHeight, createGrid, sampleTerrain, bilinear,
    marchingSquares, stitchSegments, buildContours,
    chainageOf, formatChainage, formatKShort,
    buildExcavation, centroid, meanGroundInside, polygonArea,
    terrainProfile, analyzeSightline,
    BAND_PALETTE, renderElevationOverlay, declutterLabels,
    parseCSV, pointsToGrid, parseGeoJSONContours,
    generateSampleProject
  };
});
