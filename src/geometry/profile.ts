import type { ProfileSpec, Vec3 } from '../domain/types'
import { add, cross, normalize, scale, sub, v } from './vector'

/** 断面上的采样点（局部坐标 y,z + 外法线） */
export interface ProfileSample {
  y: number
  z: number
  /** 外法线（断面平面内，指向围岩） */
  normal: Vec3
  /** 归一化弧长参数 0..1（自左墙脚沿轮廓到右墙脚） */
  s: number
}

interface ProfileSeg {
  type: 'line' | 'arc'
  a: Vec3
  b: Vec3
  center?: Vec3
  radius?: number
}

/** 把断面轮廓离散为线段/圆弧段（局部 y-z 平面，x=0） */
function buildSegments(spec: ProfileSpec): ProfileSeg[] {
  const segs: ProfileSeg[] = []
  const w = spec.width / 2
  const h = spec.wallHeight

  if (spec.kind === 'arch') {
    const r = spec.archRadius ?? spec.width / 2
    // 左直墙 (左下→左上)，左墙脚起
    segs.push({ type: 'line', a: v(0, -w, 0), b: v(0, -w, h) })
    // 拱：圆心 (0,h)，从左拱脚(角度π)到右拱脚(角度0)，逆时针上拱
    segs.push({ type: 'arc', a: v(0, -w, h), b: v(0, w, h), center: v(0, 0, h), radius: r })
    // 右直墙 (右上→右下)
    segs.push({ type: 'line', a: v(0, w, h), b: v(0, w, 0) })
    return segs
  }

  const bw = (spec.bottomWidth ?? spec.width) / 2
  if (spec.kind === 'trapezoid') {
    // 左墙 → 顶梁 → 右墙
    segs.push({ type: 'line', a: v(0, -bw, 0), b: v(0, -w, h) })
    segs.push({ type: 'line', a: v(0, -w, h), b: v(0, w, h) })
    segs.push({ type: 'line', a: v(0, w, h), b: v(0, bw, 0) })
  } else {
    // 矩形
    segs.push({ type: 'line', a: v(0, -w, 0), b: v(0, -w, h) })
    segs.push({ type: 'line', a: v(0, -w, h), b: v(0, w, h) })
    segs.push({ type: 'line', a: v(0, w, h), b: v(0, w, 0) })
  }
  return segs
}

function segLength(seg: ProfileSeg): number {
  if (seg.type === 'line') {
    return Math.hypot(seg.b[1] - seg.a[1], seg.b[2] - seg.a[2])
  }
  const r = seg.radius!
  return Math.PI * r // 半圆
}

function pointAt(seg: ProfileSeg, t: number): { p: Vec3; normal: Vec3 } {
  if (seg.type === 'line') {
    const p: Vec3 = [
      0,
      seg.a[1] + (seg.b[1] - seg.a[1]) * t,
      seg.a[2] + (seg.b[2] - seg.a[2]) * t
    ]
    const d = normalize(sub(seg.b, seg.a))
    // 行进方向 d（在 yz 平面），外法线 = d 顺时针转 90°: (dy,dz) -> (dz,-dy)
    const normal: Vec3 = [0, d[2], -d[1]]
    return { p, normal }
  }
  // 圆弧：角度 π → 0
  const theta = Math.PI * (1 - t)
  const r = seg.radius!
  const c = seg.center!
  const p: Vec3 = [0, c[1] + r * Math.cos(theta), c[2] + r * Math.sin(theta)]
  const normal: Vec3 = [0, Math.cos(theta), Math.sin(theta)]
  return { p, normal }
}

/** 按弧长参数 s∈[0,1] 采样断面轮廓 */
export function sampleProfile(spec: ProfileSpec, samples = 128): ProfileSample[] {
  const segs = buildSegments(spec)
  const lengths = segs.map(segLength)
  const total = lengths.reduce((a, b) => a + b, 0)
  const out: ProfileSample[] = []
  for (let i = 0; i <= samples; i++) {
    const target = (i / samples) * total
    let acc = 0
    let idx = 0
    while (idx < segs.length - 1 && acc + lengths[idx] < target) {
      acc += lengths[idx]
      idx++
    }
    const t = lengths[idx] > 1e-9 ? (target - acc) / lengths[idx] : 0
    const { p, normal } = pointAt(segs[idx], t)
    out.push({ y: p[1], z: p[2], normal, s: i / samples })
  }
  return out
}

/** 取轮廓上指定 s 处的位置与外法线 */
export function profileAt(spec: ProfileSpec, s: number): { y: number; z: number; normal: Vec3 } {
  const ss = sampleProfile(spec, 200)
  const x = Math.min(0.999999, Math.max(0, s)) * (ss.length - 1)
  const i = Math.floor(x)
  const t = x - i
  const a = ss[i]
  const b = ss[Math.min(i + 1, ss.length - 1)]
  return {
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    normal: normalize([
      0,
      a.normal[1] + (b.normal[1] - a.normal[1]) * t,
      a.normal[2] + (b.normal[2] - a.normal[2]) * t
    ])
  }
}

/** 断面轮廓世界坐标折线（用于渲染） */
export function profileOutline(spec: ProfileSpec): Vec3[] {
  return sampleProfile(spec, 96).map((p) => v(0, p.y, p.z))
}

/** 巷道中心线坐标架：在里程 station 处返回原点 + 轴向 + 断面基向量 */
export interface CenterFrame {
  origin: Vec3
  axis: Vec3 // 轴向（前进方向）
  side: Vec3 // 断面水平方向
  up: Vec3 // 竖直方向
  station: number
  /** 累计里程对应的折线位置 */
  segmentIndex: number
}

export class CenterlinePath {
  readonly points: Vec3[]
  readonly cumulative: number[]
  readonly totalLength: number

  constructor(points: Vec3[]) {
    this.points = points
    this.cumulative = [0]
    for (let i = 1; i < points.length; i++) {
      this.cumulative.push(
        this.cumulative[i - 1] +
          Math.hypot(
            points[i][0] - points[i - 1][0],
            points[i][1] - points[i - 1][1],
            points[i][2] - points[i - 1][2]
          )
      )
    }
    this.totalLength = this.cumulative[this.cumulative.length - 1]
  }

  frameAt(station: number): CenterFrame {
    const s = Math.min(this.totalLength, Math.max(0, station))
    let idx = 0
    while (idx < this.points.length - 2 && this.cumulative[idx + 1] < s) idx++
    const segLen = this.cumulative[idx + 1] - this.cumulative[idx] || 1
    const t = (s - this.cumulative[idx]) / segLen
    const a = this.points[idx]
    const b = this.points[idx + 1]
    const origin: Vec3 = [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    ]
    const axis = normalize(sub(b, a))
    const worldUp: Vec3 = [0, 0, 1]
    let side = normalize(cross(worldUp, axis))
    if (Math.hypot(side[0], side[1], side[2]) < 1e-6) side = [0, 1, 0]
    const up = normalize(cross(axis, side))
    return { origin, axis, side, up, station: s, segmentIndex: idx }
  }

  /** 断面局部点(y,z) → 世界坐标 */
  toWorld(frame: CenterFrame, y: number, z: number): Vec3 {
    return add(add(frame.origin, scale(frame.side, y)), scale(frame.up, z))
  }
}
