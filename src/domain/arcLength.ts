import type { ProfileSpec } from './types'

/** 断面轮廓近似弧长 m（左墙脚→拱顶→右墙脚） */
export function arcLength(p: ProfileSpec): number {
  if (p.kind === 'arch') {
    const r = p.archRadius ?? p.width / 2
    return 2 * p.wallHeight + Math.PI * r
  }
  const bw = p.bottomWidth ?? p.width
  const side = Math.hypot((bw - p.width) / 2, p.wallHeight)
  return 2 * side + p.width
}
