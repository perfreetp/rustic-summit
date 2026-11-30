/**
 * 平面/道路几何工具
 */
import type { ChainPoint, Pt, VillageRoad } from '../types'

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function add(a: Pt, b: Pt): Pt {
  return { x: a.x + b.x, y: a.y + b.y }
}

export function sub(a: Pt, b: Pt): Pt {
  return { x: a.x - b.x, y: a.y - b.y }
}

export function scale(a: Pt, k: number): Pt {
  return { x: a.x * k, y: a.y * k }
}

/** 折线累计长度 */
export function polylineLength(pts: Pt[]): number {
  let len = 0
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i])
  return len
}

/** 沿折线按桩号取点及切线方向单位向量 */
export function pointAtChainage(pts: Pt[], chainage: number): { point: Pt; tangent: Pt } {
  let remain = Math.max(0, chainage)
  for (let i = 1; i < pts.length; i++) {
    const segLen = dist(pts[i - 1], pts[i])
    if (remain <= segLen || i === pts.length - 1) {
      const t = segLen === 0 ? 0 : Math.min(1, remain / segLen)
      const point = {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
        y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t
      }
      const tangent =
        segLen === 0 ? { x: 1, y: 0 } : { x: (pts[i].x - pts[i - 1].x) / segLen, y: (pts[i].y - pts[i - 1].y) / segLen }
      return { point, tangent }
    }
    remain -= segLen
  }
  const last = pts[pts.length - 1]
  return { point: { ...last }, tangent: { x: 1, y: 0 } }
}

/** 左法线 (切线逆时针转 90°) */
export function leftNormal(tangent: Pt): Pt {
  return { x: -tangent.y, y: tangent.x }
}

/** 带桩号的中线采样 */
export function sampleCenterline(road: VillageRoad, step = 2): ChainPoint[] {
  const total = polylineLength(road.centerline)
  const out: ChainPoint[] = []
  for (let s = 0; s <= total + 1e-9; s += step) {
    const { point } = pointAtChainage(road.centerline, Math.min(s, total))
    out.push({ ...point, chainage: Math.min(s, total) })
  }
  return out
}

/** 道路两侧路缘线 */
export function roadEdges(road: VillageRoad, step = 2): { left: ChainPoint[]; right: ChainPoint[] } {
  const samples = sampleCenterline(road, step)
  const half = road.width / 2
  const left: ChainPoint[] = []
  const right: ChainPoint[] = []
  for (const s of samples) {
    const { tangent } = pointAtChainage(road.centerline, s.chainage)
    const n = leftNormal(tangent)
    left.push({ x: s.x + n.x * half, y: s.y + n.y * half, chainage: s.chainage })
    right.push({ x: s.x - n.x * half, y: s.y - n.y * half, chainage: s.chainage })
  }
  return { left, right }
}

/** 桩号处路面高程 (纵坡: %) */
export function roadElevAt(road: VillageRoad, chainage: number): number {
  return road.startElev + (road.slopePct / 100) * chainage
}

/** 点绕原点旋转 (局部坐标 -> 世界坐标用) */
export function rotate(p: Pt, tangent: Pt): Pt {
  // tangent 为局部 +x 方向; 局部 +y = 左法线
  const n = leftNormal(tangent)
  return {
    x: tangent.x * p.x + n.x * p.y,
    y: tangent.y * p.x + n.y * p.y
  }
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100
}

export function round3(v: number): number {
  return Math.round(v * 1000) / 1000
}

/** 多边形面积 (有向, 绝对值) */
export function polygonArea(pts: Pt[]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return Math.abs(a) / 2
}

/** 点是否在多边形内 (射线法) */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x
    const yi = poly[i].y
    const xj = poly[j].x
    const yj = poly[j].y
    const intersect = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** 点到线段距离 */
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return dist(p, a)
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
