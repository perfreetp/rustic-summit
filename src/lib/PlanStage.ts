/**
 * PixiJS 平面舞台: 村道底图 + 院落 + 方案节点(台阶/挡墙)渲染,
 * 支持平移缩放、节点点选、挡墙转角拖拽(手改锁定)、右键解锁、双视图联动。
 */
import { Application, Container, Graphics, Text, TextStyle } from 'pixi.js'
import type { NodeGen, Pt, Scheme, VillageRoad, Courtyard } from '../types.ts'
import { pointInPolygon, roadEdges, distToSegment } from './geometry.ts'
export interface StageView {
  scale: number
  offsetX: number
  offsetY: number
}

export interface StageState {
  roads: VillageRoad[]
  courtyards: Courtyard[]
  scheme: Scheme
  selectedNodeId: string | null
}

export interface StageEvents {
  onSelectNode?: (id: string | null) => void
  onVertexDrag?: (nodeId: string, vertexId: string, p: Pt) => void
  onVertexReleased?: () => void
  onUnlock?: (nodeId: string, vertexId: string) => void
  onViewChange?: (v: StageView) => void
}

const COLORS = {
  bg: 0x0f1420,
  grid: 0x1d2738,
  roadFill: 0x2b3550,
  roadEdge: 0x7c8db0,
  center: 0xd8e0f0,
  yardFill: 0x243447,
  yardEdge: 0x5fa8d3,
  stair: 0x46c08a,
  ramp: 0x46a0e0,
  tick: 0xdfe8f5,
  wall: 0xd98b4a,
  wallLocked: 0xf2c14e,
  warn: 0xff7a45,
  select: 0xffe066,
  text: 0xe8eefc,
  dim: 0x9fd3ff
}

const HIT_RADIUS = 0.3 // 转角抓取半径 (m)

export class PlanStage {
  private app: Application
  private root: Container
  private roadLayer = new Graphics()
  private yardLayer = new Graphics()
  private nodeLayer = new Graphics()
  private labelLayer = new Container()
  private state: StageState
  private events: StageEvents
  private view: StageView = { scale: 6, offsetX: 60, offsetY: 60 }
  private drag:
    | { mode: 'pan'; startX: number; startY: number; ox: number; oy: number }
    | { mode: 'vertex'; nodeId: string; vertexId: string }
    | null = null
  private labelStyle: TextStyle
  private smallLabelStyle: TextStyle

  constructor(host: HTMLElement, state: StageState, events: StageEvents) {
    this.state = state
    this.events = events
    this.labelStyle = new TextStyle({ fontFamily: 'Microsoft YaHei, PingFang SC, sans-serif', fontSize: 13, fill: COLORS.text })
    this.smallLabelStyle = new TextStyle({ fontFamily: 'Microsoft YaHei, PingFang SC, sans-serif', fontSize: 11, fill: COLORS.dim })
    this.app = new Application()
    this.root = new Container()
    void this.init(host)
  }

  private async init(host: HTMLElement) {
    await this.app.init({
      resizeTo: host,
      background: COLORS.bg,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1
    })
    host.appendChild(this.app.canvas)
    this.app.stage.eventMode = 'static'
    this.app.stage.hitArea = this.app.screen
    this.root.addChild(this.roadLayer, this.yardLayer, this.nodeLayer, this.labelLayer)
    this.app.stage.addChild(this.root)
    this.fitView()
    this.bindEvents()
    this.render()
  }

  // ---------- 坐标变换 ----------
  private toWorld(sx: number, sy: number): Pt {
    return { x: (sx - this.view.offsetX) / this.view.scale, y: (sy - this.view.offsetY) / this.view.scale }
  }

  /** 世界坐标 → canvas 屏幕坐标 (供自动化测试精确定位) */
  worldToScreen(w: Pt): Pt {
    return { x: w.x * this.view.scale + this.view.offsetX, y: w.y * this.view.scale + this.view.offsetY }
  }

  /** 当前节点挡墙顶点的世界坐标 (测试用) */
  wallVertexWorld(nodeId: string, vertexId: string): Pt | null {
    const n = this.state.scheme.nodes.find((x) => x.id === nodeId)
    return n?.wall.verts.find((v) => v.id === vertexId)?.p ?? null
  }

  getView(): StageView {
    return { ...this.view }
  }

  /** 外部(另一视图联动)设置视角, 不回传事件 */
  setView(v: StageView) {
    this.view = { ...v }
    this.applyTransform()
  }

  private applyTransform() {
    this.root.scale.set(this.view.scale)
    this.root.position.set(this.view.offsetX, this.view.offsetY)
    for (const child of this.labelLayer.children) child.scale.set(1 / this.view.scale)
  }

  fitView() {
    const pts: Pt[] = []
    for (const r of this.state.roads) pts.push(...r.centerline)
    for (const c of this.state.courtyards) pts.push(...c.footprint)
    if (!pts.length) return
    const minX = Math.min(...pts.map((p) => p.x)) - 8
    const maxX = Math.max(...pts.map((p) => p.x)) + 8
    const minY = Math.min(...pts.map((p) => p.y)) - 8
    const maxY = Math.max(...pts.map((p) => p.y)) + 8
    const w = this.app.screen.width || 800
    const h = this.app.screen.height || 600
    const scale = Math.min(w / (maxX - minX), h / (maxY - minY))
    this.view = {
      scale,
      offsetX: (w - scale * (minX + maxX)) / 2,
      offsetY: (h - scale * (minY + maxY)) / 2
    }
    this.applyTransform()
  }

  // ---------- 事件 ----------
  private bindEvents() {
    const stage = this.app.stage
    stage.on('pointerdown', (e) => {
      if (e.nativeEvent.button === 2) return
      const s = e.global
      const w = this.toWorld(s.x, s.y)
      // 1) 挡墙转角优先抓取
      const hitV = this.hitWallVertex(w)
      if (hitV) {
        this.drag = { mode: 'vertex', nodeId: hitV.nodeId, vertexId: hitV.vertexId }
        this.app.canvas.style.cursor = 'crosshair'
        return
      }
      // 2) 节点轮廓点选
      const hitNode = this.hitNode(w)
      this.events.onSelectNode?.(hitNode)
      // 3) 空白处平移
      if (!hitNode) {
        this.drag = { mode: 'pan', startX: s.x, startY: s.y, ox: this.view.offsetX, oy: this.view.offsetY }
        this.app.canvas.style.cursor = 'grabbing'
      }
    })
    stage.on('globalpointermove', (e) => {
      const s = e.global
      const w = this.toWorld(s.x, s.y)
      if (this.drag?.mode === 'vertex') {
        this.events.onVertexDrag?.(this.drag.nodeId, this.drag.vertexId, w)
        return
      }
      if (this.drag?.mode === 'pan') {
        this.view.offsetX = this.drag.ox + (s.x - this.drag.startX)
        this.view.offsetY = this.drag.oy + (s.y - this.drag.startY)
        this.applyTransform()
        return
      }
      const hv = this.hitWallVertex(w)
      this.app.canvas.style.cursor = hv ? 'grab' : this.hitNode(w) ? 'pointer' : 'default'
    })
    const up = () => {
      if (this.drag?.mode === 'vertex') this.events.onVertexReleased?.()
      this.drag = null
      this.app.canvas.style.cursor = 'default'
      this.events.onViewChange?.(this.getView())
    }
    stage.on('pointerup', up)
    stage.on('pointerupoutside', up)
    this.app.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      const rect = this.app.canvas.getBoundingClientRect()
      const w = this.toWorld(e.clientX - rect.left, e.clientY - rect.top)
      const hv = this.hitWallVertex(w)
      if (hv) this.events.onUnlock?.(hv.nodeId, hv.vertexId)
    })
    this.app.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        const rect = this.app.canvas.getBoundingClientRect()
        const mx = e.clientX - rect.left
        const my = e.clientY - rect.top
        const before = this.toWorld(mx, my)
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
        this.view.scale = Math.min(60, Math.max(1, this.view.scale * factor))
        this.view.offsetX = mx - before.x * this.view.scale
        this.view.offsetY = my - before.y * this.view.scale
        this.applyTransform()
        this.events.onViewChange?.(this.getView())
      },
      { passive: false }
    )
  }

  private hitWallVertex(w: Pt): { nodeId: string; vertexId: string } | null {
    for (const n of this.state.scheme.nodes) {
      for (const v of n.wall.verts) {
        if (Math.hypot(v.p.x - w.x, v.p.y - w.y) <= HIT_RADIUS) return { nodeId: n.id, vertexId: v.id }
      }
    }
    return null
  }

  private hitNode(w: Pt): string | null {
    for (const n of [...this.state.scheme.nodes].reverse()) {
      const poly = n.feature.verts.map((v) => v.p)
      if (pointInPolygon(w, poly)) return n.id
    }
    return null
  }

  // ---------- 渲染 ----------
  setState(s: StageState) {
    this.state = s
    this.render()
  }

  private addLabel(text: string, p: Pt, style: TextStyle, color?: number): Text {
    const t = new Text({ text, style: color ? new TextStyle({ ...style, fill: color }) : style })
    t.x = p.x
    t.y = p.y
    t.scale.set(1 / this.view.scale)
    this.labelLayer.addChild(t)
    return t
  }

  private render() {
    this.roadLayer.clear()
    this.yardLayer.clear()
    this.nodeLayer.clear()
    this.labelLayer.removeChildren().forEach((c) => c.destroy())

    this.drawGrid()
    this.drawRoads()
    this.drawYards()
    this.drawNodes()
  }

  private drawGrid() {
    const g = this.roadLayer
    const tl = this.toWorld(0, 0)
    const br = this.toWorld(this.app.screen.width, this.app.screen.height)
    const step = 10
    for (let x = Math.floor(tl.x / step) * step; x < br.x; x += step) {
      g.moveTo(x, tl.y).lineTo(x, br.y).stroke({ width: 1 / this.view.scale, color: COLORS.grid, alpha: 0.6 })
    }
    for (let y = Math.floor(tl.y / step) * step; y < br.y; y += step) {
      g.moveTo(tl.x, y).lineTo(br.x, y).stroke({ width: 1 / this.view.scale, color: COLORS.grid, alpha: 0.6 })
    }
  }

  private drawRoads() {
    const g = this.roadLayer
    for (const road of this.state.roads) {
      const { left, right } = roadEdges(road, 2)
      const poly = [...left, ...right.slice().reverse()].map((p) => [p.x, p.y]).flat()
      g.poly(poly).fill({ color: COLORS.roadFill, alpha: 0.85 })
      // 两侧路缘
      for (const edge of [left, right]) {
        edge.forEach((p, i) => {
          if (i === 0) g.moveTo(p.x, p.y)
          else g.lineTo(p.x, p.y)
        })
        g.stroke({ width: 0.12, color: COLORS.roadEdge })
      }
      // 中线虚线 (手动画)
      for (let i = 1; i < road.centerline.length; i++) {
        const a = road.centerline[i - 1]
        const b = road.centerline[i]
        const len = Math.hypot(b.x - a.x, b.y - a.y)
        const dash = 1.2
        const gap = 0.8
        for (let d = 0; d < len; d += dash + gap) {
          const t0 = d / len
          const t1 = Math.min(1, (d + dash) / len)
          g.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0)
          g.lineTo(a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1)
        }
        g.stroke({ width: 0.08, color: COLORS.center, alpha: 0.8 })
      }
      this.addLabel(`${road.name}  纵坡${road.slopePct.toFixed(1)}%  宽${road.width}m`, road.centerline[0], this.smallLabelStyle, COLORS.roadEdge)
    }
  }

  private drawYards() {
    const g = this.yardLayer
    for (const c of this.state.courtyards) {
      const pts = c.footprint.map((p) => [p.x, p.y]).flat()
      g.poly(pts).fill({ color: COLORS.yardFill, alpha: 0.55 }).stroke({ width: 0.1, color: COLORS.yardEdge })
      const cx = c.footprint.reduce((s, p) => s + p.x, 0) / c.footprint.length
      const cy = c.footprint.reduce((s, p) => s + p.y, 0) / c.footprint.length
      this.addLabel(`${c.no}号院`, { x: cx - 1.2, y: cy - 0.4 }, this.labelStyle, COLORS.yardEdge)
      this.addLabel(`台基${c.platformElev.toFixed(1)} 进深${c.wallDepth}m`, { x: cx - 2.2, y: cy + 0.7 }, this.smallLabelStyle)
    }
  }

  private drawNodes() {
    const g = this.nodeLayer
    for (const n of this.state.scheme.nodes) {
      const selected = n.id === this.state.selectedNodeId
      const featColor = n.kind === 'stair' ? COLORS.stair : COLORS.ramp
      // 挡墙 (U 形)
      const wallPts = n.wall.verts.map((v) => [v.p.x, v.p.y]).flat()
      g.poly(wallPts)
        .fill({ color: n.lockedCount > 0 ? COLORS.wallLocked : COLORS.wall, alpha: 0.28 })
        .stroke({ width: n.lockedCount > 0 ? 0.18 : 0.12, color: n.lockedCount > 0 ? COLORS.wallLocked : COLORS.wall })
      // 台阶/斜坡本体
      const fp = n.feature.verts.map((v) => [v.p.x, v.p.y]).flat()
      g.poly(fp).fill({ color: featColor, alpha: 0.5 }).stroke({ width: 0.1, color: featColor })
      // 踏步/交界刻度
      for (const [a, b] of n.ticks) {
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 0.06, color: COLORS.tick, alpha: 0.9 })
      }
      // 选中描边
      if (selected) {
        g.poly(fp).stroke({ width: 0.22, color: COLORS.select })
        g.poly(wallPts).stroke({ width: 0.22, color: COLORS.select, alpha: 0.8 })
      }
      // 转角顶点 / 锁定标记
      n.wall.verts.forEach((v) => {
        if (v.locked) {
          g.circle(v.p.x, v.p.y, 0.22).fill({ color: COLORS.wallLocked })
          g.circle(v.p.x, v.p.y, 0.34).stroke({ width: 0.06, color: COLORS.wallLocked })
        } else if (selected) {
          g.circle(v.p.x, v.p.y, 0.12).fill({ color: COLORS.wall, alpha: 0.9 })
        }
      })
      // 警告标记
      if (n.warnings.some((w) => w.level === 'warn')) {
        const p = n.anchor
        g.circle(p.x, p.y - 1.6, 0.55).fill({ color: COLORS.warn })
        this.addLabel('!', { x: p.x - 0.12, y: p.y - 1.95 }, this.labelStyle, 0x2a1206)
      }
      // 节点摘要
      const label =
        n.kind === 'stair'
          ? `${n.upperNo}→${n.lowerNo} Δ${n.rawDrop.toFixed(2)} ${n.dimensions[3]?.value ?? ''} 踢${n.riser.toFixed(2)}`
          : `${n.upperNo}→${n.lowerNo} Δ${n.rawDrop.toFixed(2)} 坡1:${n.rampRatio}+2级`
      this.addLabel(label, { x: n.anchor.x + 0.3, y: n.anchor.y - 1.0 }, this.smallLabelStyle, featColor)
      // 选中节点显示墙高与内收标注
      if (selected) {
        n.wall.verts.forEach((v, i) => {
          if (i % 2 === 0) {
            this.addLabel(`H${n.wallHeights[i].toFixed(2)}${v.locked ? ' 锁' : ''}`, { x: v.p.x + 0.25, y: v.p.y + 0.2 }, this.smallLabelStyle, COLORS.wallLocked)
          }
        })
        if (n.setback > 0) this.addLabel(`内收${n.setback.toFixed(2)}m`, { x: n.anchor.x, y: n.anchor.y + 1.2 }, this.smallLabelStyle, COLORS.warn)
      }
    }
  }

  /** 供外部做悬停提示等用途的节点最近边距离 (暂留扩展点) */
  nearestNodeEdge(p: Pt): { node: NodeGen; d: number } | null {
    let best: { node: NodeGen; d: number } | null = null
    for (const n of this.state.scheme.nodes) {
      const pts = n.feature.verts.map((v) => v.p)
      for (let i = 0; i < pts.length; i++) {
        const d = distToSegment(p, pts[i], pts[(i + 1) % pts.length])
        if (!best || d < best.d) best = { node: n, d }
      }
    }
    return best
  }

  destroy() {
    this.app.destroy({ removeView: true })
  }
}
