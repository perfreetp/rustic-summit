// 纯几何工具:全部基于工程坐标(米,x 向右、y 向上,原点为中心线与底板交点)

export function pointInPolygon(point, polygon) {
  const [x, y] = point
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]
    const [xj, yj] = polygon[j]
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

export function polygonArea(polygon) {
  let sum = 0
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    sum += polygon[j][0] * polygon[i][1] - polygon[i][0] * polygon[j][1]
  }
  return Math.abs(sum) / 2
}

export function bbox(polygon, pad = 0) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of polygon) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }
}

export function unionBbox(a, b, pad = 0) {
  return {
    minX: Math.min(a.minX, b.minX) - pad,
    minY: Math.min(a.minY, b.minY) - pad,
    maxX: Math.max(a.maxX, b.maxX) + pad,
    maxY: Math.max(a.maxY, b.maxY) + pad,
  }
}

export function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

/** 点到闭合折线各边的最小距离 */
export function minDistanceToPolygonEdges(point, polygon) {
  let min = Infinity
  const [px, py] = point
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j]
    const [bx, by] = polygon[i]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2
    t = Math.max(0, Math.min(1, t))
    const cx = ax + t * dx
    const cy = ay + t * dy
    const d = Math.hypot(px - cx, py - cy)
    if (d < min) min = d
  }
  return min
}

/** 点到闭合折线最近边上的投影点 */
export function nearestPointOnPolygon(point, polygon) {
  const [px, py] = point
  let best = { point: polygon[0], dist: Infinity }
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j]
    const [bx, by] = polygon[i]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2
    t = Math.max(0, Math.min(1, t))
    const cx = ax + t * dx
    const cy = ay + t * dy
    const d = Math.hypot(px - cx, py - cy)
    if (d < best.dist) best = { point: [cx, cy], dist: d }
  }
  return best
}

/** 按最大边长加密多边形(不增加首尾重合点) */
export function densify(polygon, maxLen = 0.05) {
  const out = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const seg = dist(a, b)
    const n = Math.max(1, Math.ceil(seg / maxLen))
    for (let k = 0; k < n; k++) {
      const t = k / n
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  return out
}

export function centroid(points) {
  let x = 0, y = 0
  for (const p of points) {
    x += p[0]
    y += p[1]
  }
  return [x / points.length, y / points.length]
}

/**
 * 欠挖分析:在圈选多边形内,沿设计轮廓采样,
 * 返回距实测轮廓最远的设计点 = 最大欠挖深度及其位置
 */
export function analyzeUnderbreak(region, designOutline, measuredOutline) {
  const samples = densify(designOutline, 0.05).filter((p) =>
    pointInPolygon(p, region)
  )
  let maxDepth = 0
  let location = null
  for (const p of samples) {
    const d = minDistanceToPolygonEdges(p, measuredOutline)
    if (d > maxDepth) {
      maxDepth = d
      location = p
    }
  }
  return {
    maxDepth,
    location,
    area: polygonArea(region),
    sampleCount: samples.length,
  }
}

/** 超挖约束:实测轮廓之内、设计轮廓之外的点 */
export function isOverbreakPoint(point, measuredOutline, designOutline) {
  return (
    pointInPolygon(point, measuredOutline) &&
    !pointInPolygon(point, designOutline)
  )
}

/** 蒙版网格 RLE 序列化(0/1 序列 -> [run, value] 紧凑数组) */
export function rleEncode(uint8) {
  const out = []
  let run = 1
  for (let i = 1; i <= uint8.length; i++) {
    if (i < uint8.length && uint8[i] === uint8[i - 1]) {
      run++
    } else {
      out.push(run, uint8[i - 1])
      run = 1
    }
  }
  return out
}

export function rleDecode(rle) {
  const total = rle.filter((_, i) => i % 2 === 0).reduce((s, n) => s + n, 0)
  const out = new Uint8Array(total)
  let pos = 0
  for (let i = 0; i < rle.length; i += 2) {
    out.fill(rle[i + 1], pos, pos + rle[i])
    pos += rle[i]
  }
  return out
}
