// 轮廓导入:支持 JSON(点数组)与 CSV(x,y 每行一点)
// 可选自动对齐:将轮廓底板中点平移到巷道基准原点(中心线 x=0,底板 y=0)
import { bbox } from './geometry.js'

function parsePoints(text) {
  const trimmed = text.trim()
  if (trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed)
    if (!Array.isArray(data)) throw new Error('JSON 顶层必须是点数组')
    return data.map((p, i) => {
      if (Array.isArray(p) && p.length >= 2) return [Number(p[0]), Number(p[1])]
      if (p && typeof p === 'object' && 'x' in p) return [Number(p.x), Number(p.y)]
      throw new Error(`第 ${i + 1} 个点格式无效`)
    })
  }
  const pts = []
  const lines = trimmed.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const parts = line.split(/[,\t;]|\s+/).filter(Boolean)
    if (parts.length < 2) continue
    const x = Number(parts[0])
    const y = Number(parts[1])
    if (Number.isNaN(x) || Number.isNaN(y)) {
      if (i === 0 && /[a-zA-Z]/.test(line)) continue // 跳过表头
      throw new Error(`第 ${i + 1} 行坐标无法解析: ${line}`)
    }
    pts.push([x, y])
  }
  if (pts.length < 3) throw new Error('有效点数不足 3 个,无法构成断面轮廓')
  return pts
}

/** 自动对齐:底板基准(最低点 y)-> 0,水平中心 -> 0 */
export function alignToBenchmark(points) {
  const b = bbox(points)
  const cx = (b.minX + b.maxX) / 2
  const dy = -b.minY
  return points.map(([x, y]) => [x - cx, y + dy])
}

export function importOutline(text, { autoAlign = true } = {}) {
  const pts = parsePoints(text)
  return autoAlign ? alignToBenchmark(pts) : pts
}

/** 触发浏览器下载(导出当前轮廓 JSON) */
export function downloadJSON(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
