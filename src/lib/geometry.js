// 几何引擎:多边形、线段求交、墙面切分(半边结构)、吸附目标

export function signedArea(pts) {
  // 平移到首点再算,避免大测量坐标下鞋带公式灾难性相消
  const [ox, oy] = pts[0];
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const x1 = pts[i][0] - ox, y1 = pts[i][1] - oy;
    const x2 = pts[(i + 1) % pts.length][0] - ox, y2 = pts[(i + 1) % pts.length][1] - oy;
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function centroidOf(pts) {
  let cx = 0, cy = 0;
  for (const [x, y] of pts) { cx += x; cy += y; }
  return [cx / pts.length, cy / pts.length];
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// 点到线段距离,返回 {d, px, py}(垂足)
export function pointSegDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx, qy = ay + t * dy;
  return { d: Math.hypot(px - qx, py - qy), px: qx, py: qy, t };
}

// 线段-线段严格交点(不含共线)
export function segSegIntersection(a, b) {
  const [ax, ay] = a.a, [bx, by] = a.b, [cx, cy] = b.a, [dx, dy] = b.b;
  const d1x = bx - ax, d1y = by - ay, d2x = dx - cx, d2y = dy - cy;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((cx - ax) * d2y - (cy - ay) * d2x) / denom;
  const u = ((cx - ax) * d1y - (cy - ay) * d1x) / denom;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return [ax + t * d1x, ay + t * d1y];
}

const key = (x, y) => x.toFixed(6) + ',' + y.toFixed(6);

function onSeg(p, s) {
  const [x, y] = p, [ax, ay] = s.a, [bx, by] = s.b;
  const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  if (Math.abs(cross) > 1e-9) return false;
  return (x - ax) * (x - bx) + (y - ay) * (y - by) <= 1e-9;
}

/**
 * 由墙体中心线切分平面,提取所有有界面(户体块/共有部位体块)。
 * 半边结构:交点与T型节点处断开,沿有向半边左转追踪面,逆时针为正。
 * 返回 [{pts, area}]
 */
export function extractFaces(segments) {
  const segs = segments.map((s) => ({ a: s.a, b: s.b }));
  const splitPts = segs.map(() => []);
  for (let i = 0; i < segs.length; i++) {
    splitPts[i].push(segs[i].a, segs[i].b);
    for (let j = 0; j < segs.length; j++) {
      if (i === j) continue;
      if (onSeg(segs[j].a, segs[i])) splitPts[i].push(segs[j].a);
      if (onSeg(segs[j].b, segs[i])) splitPts[i].push(segs[j].b);
      const ip = segSegIntersection(segs[i], segs[j]);
      if (ip) splitPts[i].push(ip);
    }
  }
  const pts = [];
  const pmap = new Map();
  const pid = (x, y) => {
    const k = key(x, y);
    if (!pmap.has(k)) { pmap.set(k, pts.length); pts.push([x, y]); }
    return pmap.get(k);
  };
  const edgeSet = new Set();
  for (let i = 0; i < segs.length; i++) {
    const [ax, ay] = segs[i].a, [bx, by] = segs[i].b;
    const dx = bx - ax, dy = by - ay;
    const uniq = [...new Map(splitPts[i].map((p) => [key(p[0], p[1]), p])).values()];
    uniq.sort((p, q) => (p[0] - ax) * dx + (p[1] - ay) * dy - ((q[0] - ax) * dx + (q[1] - ay) * dy));
    for (let k = 0; k + 1 < uniq.length; k++) {
      const u = pid(uniq[k][0], uniq[k][1]);
      const v = pid(uniq[k + 1][0], uniq[k + 1][1]);
      if (u !== v) edgeSet.add(u < v ? u + '_' + v : v + '_' + u);
    }
  }
  const adj = pts.map(() => []);
  for (const e of edgeSet) {
    const [u, v] = e.split('_').map(Number);
    adj[u].push(v); adj[v].push(u);
  }
  for (let u = 0; u < pts.length; u++) {
    adj[u].sort((p, q) =>
      Math.atan2(pts[p][1] - pts[u][1], pts[p][0] - pts[u][0]) -
      Math.atan2(pts[q][1] - pts[u][1], pts[q][0] - pts[u][0]));
  }
  const visited = new Set();
  const faces = [];
  for (let u = 0; u < pts.length; u++) {
    for (const v of adj[u]) {
      if (visited.has(u + '>' + v)) continue;
      const face = [];
      let cu = u, cv = v, guard = 0;
      while (guard++ < 100000) {
        visited.add(cu + '>' + cv);
        face.push(pts[cu]);
        const nb = adj[cv];
        const idx = nb.indexOf(cu);
        const nxt = nb[(idx - 1 + nb.length) % nb.length];
        cu = cv; cv = nxt;
        if (cu === u && cv === v) break;
      }
      if (guard < 100000) {
        const sa = signedArea(face);
        if (sa > 1e-9) faces.push({ pts: face, area: sa });
      }
    }
  }
  return faces;
}

/**
 * 吸附目标:墙线端点、墙-墙交点、T型节点(端点在另一墙线上的垂足)。
 */
export function buildSnapTargets(walls) {
  const targets = new Map();
  const add = (x, y, type) => targets.set(key(x, y), { x, y, type });
  for (const w of walls) { add(w.a[0], w.a[1], 'endpoint'); add(w.b[0], w.b[1], 'endpoint'); }
  for (let i = 0; i < walls.length; i++) {
    for (let j = i + 1; j < walls.length; j++) {
      const ip = segSegIntersection(walls[i], walls[j]);
      if (ip) add(ip[0], ip[1], 'intersection');
    }
    for (const w2 of walls) {
      for (const e of [walls[i].a, walls[i].b]) {
        const { d, px, py, t } = pointSegDist(e[0], e[1], w2.a[0], w2.a[1], w2.b[0], w2.b[1]);
        if (d < 1e-6 && t > 1e-6 && t < 1 - 1e-6) add(px, py, 'intersection');
      }
    }
  }
  return [...targets.values()];
}
