import type { Vec3 } from '../domain/types'

export const v = (x = 0, y = 0, z = 0): Vec3 => [x, y, z]

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
export const dist = (a: Vec3, b: Vec3): number => len(sub(a, b))
export const normalize = (a: Vec3): Vec3 => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
]
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))

/**
 * 两线段最近距离（标准参数化算法）
 * p1+p2 段 P(s)=P1+s*u, Q(t)=Q1+t*v，s,t∈[0,1]
 */
export function segmentSegmentDistance(p1: Vec3, p2: Vec3, q1: Vec3, q2: Vec3): { distance: number; point: Vec3 } {
  const u = sub(p2, p1)
  const vv = sub(q2, q1)
  const w0 = sub(p1, q1)
  const a = dot(u, u)
  const b = dot(u, vv)
  const c = dot(vv, vv)
  const d = dot(u, w0)
  const e = dot(vv, w0)
  const denom = a * c - b * b
  let s: number
  let t: number
  if (denom > 1e-12) {
    s = clamp((b * e - c * d) / denom, 0, 1)
  } else {
    s = 0
  }
  t = (b * s + e) / c
  if (t < 0) {
    t = 0
    s = clamp(-d / a, 0, 1)
  } else if (t > 1) {
    t = 1
    s = clamp((b - d) / a, 0, 1)
  }
  const ps = add(p1, scale(u, s))
  const qt = add(q1, scale(vv, t))
  return { distance: dist(ps, qt), point: scale(add(ps, qt), 0.5) }
}

/** 点到线段最近距离 */
export function pointSegmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  if (l2 < 1e-12) return dist(p, a)
  const t = clamp(dot(sub(p, a), ab) / l2, 0, 1)
  return dist(p, lerp(a, b, t))
}
