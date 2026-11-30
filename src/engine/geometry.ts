// 基础几何与确定性随机工具

/** mulberry32 种子随机，保证植被撒播可复现 */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Pt {
  x: number;
  y: number;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(v: number, lo = 0, hi = 1): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 折线（溪流中心线）按弧长等距重采样 */
export function resamplePolyline(points: Pt[], step: number): Pt[] {
  if (points.length < 2) return points.slice();
  const out: Pt[] = [{ ...points[0] }];
  let acc = 0;
  let prev = points[0];
  for (let i = 1; i < points.length; i++) {
    const cur = points[i];
    const segLen = dist(prev.x, prev.y, cur.x, cur.y);
    if (segLen < 1e-6) continue;
    let travelled = 0;
    while (acc + segLen - travelled >= step) {
      const t = (step - acc + travelled) / segLen;
      const nx = lerp(prev.x, cur.x, t);
      const ny = lerp(prev.y, cur.y, t);
      out.push({ x: nx, y: ny });
      travelled += step;
      acc = 0;
    }
    acc += segLen - travelled;
    prev = cur;
  }
  return out;
}

/** 点到折线最近点，返回最近点、距离与所在段索引 */
export function nearestOnPolyline(
  px: number,
  py: number,
  line: Pt[],
): { point: Pt; distance: number; segIndex: number } {
  let best = { point: { ...line[0] }, distance: Infinity, segIndex: 0 };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    let t = len2 > 0 ? ((px - a.x) * vx + (py - a.y) * vy) / len2 : 0;
    t = clamp(t, 0, 1);
    const qx = a.x + vx * t;
    const qy = a.y + vy * t;
    const d = dist(px, py, qx, qy);
    if (d < best.distance) best = { point: { x: qx, y: qy }, distance: d, segIndex: i };
  }
  return best;
}

/** 折线在某段的单位方向与法线 */
export function segmentFrame(line: Pt[], segIndex: number): { tx: number; ty: number; nx: number; ny: number } {
  const i = Math.min(Math.max(segIndex, 0), line.length - 2);
  const a = line[i];
  const b = line[i + 1];
  const len = dist(a.x, a.y, b.x, b.y) || 1;
  const tx = (b.x - a.x) / len;
  const ty = (b.y - a.y) / len;
  return { tx, ty, nx: -ty, ny: tx };
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function unionBounds(a: Bounds | null, b: Bounds): Bounds {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const r = Math.max(a.x + a.w, b.x + b.w);
  const bt = Math.max(a.y + a.h, b.y + b.h);
  return { x, y, w: r - x, h: bt - y };
}

export function inflateBounds(b: Bounds, pad: number, maxW: number, maxH: number): Bounds {
  const x = Math.max(0, Math.floor(b.x - pad));
  const y = Math.max(0, Math.floor(b.y - pad));
  const r = Math.min(maxW, Math.ceil(b.x + b.w + pad));
  const bt = Math.min(maxH, Math.ceil(b.y + b.h + pad));
  return { x, y, w: r - x, h: bt - y };
}
