// 超挖栅格蒙版:固定格网(默认 2cm),笔划落格、按格计面积
// 每个断面一个实例,模块级 Map 持有,不进入 React 状态
import { rleEncode, rleDecode } from './geometry.js'

export const CELL_SIZE = 0.02 // 米

export class MaskGrid {
  constructor(bounds, cell = CELL_SIZE) {
    this.bounds = bounds
    this.cell = cell
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cell)
    this.rows = Math.ceil((bounds.maxY - bounds.minY) / cell)
    this.cells = new Uint8Array(this.cols * this.rows)
  }

  index(cx, cy) {
    return cy * this.cols + cx
  }

  cellCenterDomain(idx) {
    const cx = idx % this.cols
    const cy = Math.floor(idx / this.cols)
    return [
      this.bounds.minX + (cx + 0.5) * this.cell,
      this.bounds.minY + (cy + 0.5) * this.cell,
    ]
  }

  domainToCell(x, y) {
    return [
      Math.floor((x - this.bounds.minX) / this.cell),
      Math.floor((y - this.bounds.minY) / this.cell),
    ]
  }

  get count() {
    let n = 0
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i]) n++
    return n
  }

  get area() {
    return this.count * this.cell * this.cell
  }

  /** 圆形笔戳;accept 为约束(如仅超挖区),返回本次新记录的 [idx, 旧值] 列表 */
  stamp(x, y, radius, accept, touched) {
    const rCells = radius / this.cell
    const [ccx, ccy] = this.domainToCell(x, y)
    const r = Math.ceil(rCells)
    for (let cy = Math.max(0, ccy - r); cy <= Math.min(this.rows - 1, ccy + r); cy++) {
      for (let cx = Math.max(0, ccx - r); cx <= Math.min(this.cols - 1, ccx + r); cx++) {
        const ddx = cx - ccx
        const ddy = cy - ccy
        if (ddx * ddx + ddy * ddy > rCells * rCells) continue
        const idx = this.index(cx, cy)
        if (this.cells[idx]) continue
        const center = this.cellCenterDomain(idx)
        if (accept && !accept(center)) continue
        touched.push([idx, this.cells[idx]])
        this.cells[idx] = 1
      }
    }
  }

  /** 沿线段连续落笔,避免快速拖动出现断痕 */
  paintSegment(p1, p2, radius, accept, touched) {
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1])
    const steps = Math.max(1, Math.ceil(len / (this.cell * 0.5)))
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      this.stamp(
        p1[0] + (p2[0] - p1[0]) * t,
        p1[1] + (p2[1] - p1[1]) * t,
        radius,
        accept,
        touched
      )
    }
  }

  restore(touched) {
    for (const [idx, prev] of touched) this.cells[idx] = prev
  }

  toRLE() {
    return {
      bounds: this.bounds,
      cell: this.cell,
      cols: this.cols,
      rows: this.rows,
      rle: rleEncode(this.cells),
    }
  }

  static fromRLE(data) {
    const grid = new MaskGrid(data.bounds, data.cell)
    grid.cells = rleDecode(data.rle)
    return grid
  }
}

/** 断面 id -> MaskGrid,切换断面不丢失蒙版 */
const grids = new Map()

export function getGrid(sectionId) {
  return grids.get(sectionId)
}

export function ensureGrid(sectionId, bounds) {
  let g = grids.get(sectionId)
  if (!g) {
    g = new MaskGrid(bounds)
    grids.set(sectionId, g)
  }
  return g
}

export function setGrid(sectionId, grid) {
  grids.set(sectionId, grid)
}

export function strokeArea(touched) {
  // 该笔新增格数(旧值为 0)× 单格面积
  let n = 0
  for (const [, prev] of touched) if (!prev) n++
  return n * CELL_SIZE * CELL_SIZE
}
