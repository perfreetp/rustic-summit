import {
  ArcRotateCamera,
  Color3,
  Color4,
  DynamicTexture,
  Engine,
  HemisphericLight,
  LinesMesh,
  Mesh,
  MeshBuilder,
  PointerEventTypes,
  Quaternion,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3
} from '@babylonjs/core'
import type { ProjectState, SupportComponent, Vec3 } from '../domain/types'
import { CenterlinePath, profileOutline } from '../geometry/profile'
import { buildGeoms, type PolyGeom, type RodGeom } from '../geometry/component'
import { useProjectStore } from '../domain/store'

const COLORS = {
  bolt: new Color3(0.2, 0.55, 0.95),
  cable: new Color3(0.95, 0.75, 0.15),
  arch: new Color3(0.85, 0.4, 0.2),
  mesh: new Color3(0.45, 0.7, 0.45),
  pipe: new Color3(0.6, 0.6, 0.7),
  bad: new Color3(0.95, 0.15, 0.15),
  selected: new Color3(0.95, 0.95, 0.95),
  profile: new Color3(0.7, 0.9, 1),
  center: new Color3(1, 0.55, 0.2),
  contour: new Color3(0.5, 0.4, 0.25)
}

function toV3(p: Vec3): Vector3 {
  return new Vector3(p[0], p[1], p[2])
}

export class SceneManager {
  private engine: Engine
  private scene: Scene
  private camera: ArcRotateCamera
  private root: TransformNode
  private path!: CenterlinePath
  private componentRoot = new Map<string, Mesh[]>()
  private store = useProjectStore()
  private dragging: { id: string; lastX: number } | null = null

  constructor(private canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: true })
    this.scene = new Scene(this.engine)
    this.scene.clearColor = new Color4(0.07, 0.09, 0.12, 1)

    this.camera = new ArcRotateCamera('cam', -Math.PI / 2.2, Math.PI / 3, 26, new Vector3(30, 0, -518), this.scene)
    this.camera.attachControl(canvas, true)
    this.camera.wheelPrecision = 8
    this.camera.lowerRadiusLimit = 3
    this.camera.upperRadiusLimit = 120
    this.camera.minZ = 0.05

    new HemisphericLight('light', new Vector3(0.3, 1, 0.6), this.scene)
    this.root = new TransformNode('root', this.scene)

    this.scene.onPointerObservable.add((info) => this.onPointer(info))
    this.engine.runRenderLoop(() => this.scene.render())
    window.addEventListener('resize', this.onResize)
    // 调试/自动化入口
    ;(window as unknown as Record<string, unknown>).__sceneManager = this
  }

  private onResize = () => this.engine.resize()

  // ---------------- 场景构建 ----------------
  private rebuildQueued = false
  private pendingState: ProjectState | null = null
  private disposed = false

  /** 同一帧内的多次状态变更（如连续拖动）合并为一次重建 */
  rebuild(state: ProjectState) {
    this.pendingState = state
    if (this.rebuildQueued || this.disposed) return
    this.rebuildQueued = true
    requestAnimationFrame(() => {
      this.rebuildQueued = false
      if (!this.disposed && this.pendingState) this.rebuildNow(this.pendingState)
    })
  }

  private rebuildNow(state: ProjectState) {
    this.disposeComponents()
    this.path = new CenterlinePath(state.centerline.points)
    this.drawContours(state)
    this.drawCenterline(state)
    this.drawProfileRings(state)
    this.drawPipelines(state)
    this.drawComponents(state)
  }

  private disposeComponents() {
    for (const meshes of this.componentRoot.values()) meshes.forEach((m) => m.dispose())
    this.componentRoot.clear()
    this.scene.meshes
      .filter((m) => m.metadata && (m.metadata.layer === 'env' || m.metadata.layer === 'pipe'))
      .forEach((m) => m.dispose())
    this.materialCache.forEach((m) => m.dispose())
    this.materialCache.clear()
  }

  private drawContours(state: ProjectState) {
    for (const c of state.contours) {
      const pts = c.points.map(toV3)
      if (pts.length < 2) continue
      const line = MeshBuilder.CreateLines(`contour-${c.id}`, { points: pts }, this.scene) as LinesMesh
      line.color = COLORS.contour
      line.metadata = { layer: 'env' }
      line.parent = this.root
    }
  }

  private drawCenterline(state: ProjectState) {
    const pts = state.centerline.points.map(toV3)
    const line = MeshBuilder.CreateLines('centerline', { points: pts }, this.scene) as LinesMesh
    line.color = COLORS.center
    line.metadata = { layer: 'env' }
    line.parent = this.root
  }

  /** 每隔 5m 画一圈断面轮廓参考环 */
  private drawProfileRings(state: ProjectState) {
    const outline = profileOutline(state.profile)
    for (let st = 0; st <= this.path.totalLength + 0.01; st += 5) {
      const frame = this.path.frameAt(st)
      const pts = outline.map((lp) =>
        toV3([
          frame.origin[0] + frame.side[0] * lp[1] + frame.up[0] * lp[2],
          frame.origin[1] + frame.side[1] * lp[1] + frame.up[1] * lp[2],
          frame.origin[2] + frame.side[2] * lp[1] + frame.up[2] * lp[2]
        ])
      )
      const ring = MeshBuilder.CreateLines(`profile-${st}`, { points: pts }, this.scene) as LinesMesh
      ring.color = COLORS.profile
      ring.metadata = { layer: 'env' }
      ring.parent = this.root
    }
  }

  private drawPipelines(state: ProjectState) {
    const { pipes } = buildGeoms(state, this.path)
    for (const p of pipes) {
      const tube = MeshBuilder.CreateTube(
        p.id,
        { path: p.points.map(toV3), radius: p.radius, tessellation: 10, updatable: false },
        this.scene
      )
      tube.material = this.sharedMaterial(COLORS.pipe)
      tube.metadata = { layer: 'pipe', code: p.id, pickable: true, pipelineId: p.id }
      tube.parent = this.root
    }
  }

  private drawComponents(state: ProjectState) {
    const { map } = buildGeoms(state, this.path)
    const badIds = new Set(
      state.components.filter((c) => c.issues.length > 0).map((c) => c.id)
    )
    const selectedId = this.store.store.selectedId
    const byId = new Map(state.components.map((c) => [c.id, c]))
    // 只给选中构件和冲突涉及构件显示编号，避免上千个动态纹理
    const labelIds = new Set<string>([
      ...(selectedId ? [selectedId] : []),
      ...state.components
        .filter((c) => c.issues.some((i) => i.type === 'collision'))
        .slice(0, 30)
        .map((c) => c.id)
    ])
    for (const [id, geoms] of map) {
      const comp = byId.get(id)!
      const color = badIds.has(id)
        ? COLORS.bad
        : selectedId === id
          ? COLORS.selected
          : COLORS[comp.kind]
      const meshes: Mesh[] = []
      for (const g of geoms) {
        if (g.kind === 'rod') meshes.push(...this.makeRod(g, color, comp))
        else meshes.push(...this.makePoly(g, color, comp))
      }
      if (labelIds.has(id)) meshes.push(this.makeLabel(comp))
      this.componentRoot.set(id, meshes)
    }

    // 冲突点标记（最多显示前 60 个，防止场景对象爆炸）
    for (const cf of this.store.store.conflicts.slice(0, 60)) {
      const sphere = MeshBuilder.CreateSphere(
        `conflict-${cf.a}-${cf.b}`,
        { diameter: 0.35, segments: 10 },
        this.scene
      )
      sphere.position = toV3(cf.point)
      sphere.material = this.sharedMaterial(COLORS.bad, true)
      sphere.metadata = { componentId: null }
      this.componentRoot.set(`conflict-${cf.a}-${cf.b}`, [sphere])
    }
  }

  /** 按颜色共享材质，避免上千构件各建一份 */
  private materialCache = new Map<string, StandardMaterial>()
  private sharedMaterial(color: Color3, emissive = false): StandardMaterial {
    const key = color.toHexString() + (emissive ? '-e' : '')
    let mat = this.materialCache.get(key)
    if (!mat) {
      mat = new StandardMaterial(`sm-${key}`, this.scene)
      mat.diffuseColor = color
      mat.emissiveColor = emissive ? color : color.scale(0.25)
      this.materialCache.set(key, mat)
    }
    return mat
  }

  private makeRod(g: RodGeom, color: Color3, comp: SupportComponent): Mesh[] {
    const a = toV3(g.start)
    const b = toV3(g.end)
    const dir = b.subtract(a)
    const length = dir.length()
    const mesh = MeshBuilder.CreateCylinder(
      comp.id,
      { height: length, diameter: g.radius * 2, tessellation: 8 },
      this.scene
    )
    mesh.position = a.add(b).scale(0.5)
    mesh.rotationQuaternion = Quaternion.FromUnitVectorsToRef(
      Vector3.Up(),
      dir.normalize(),
      new Quaternion()
    )
    mesh.material = this.sharedMaterial(color)
    mesh.metadata = { componentId: comp.id, pickable: true }
    mesh.parent = this.root
    // 托板（小方块）—— 必须随构件一起销毁
    const plate = MeshBuilder.CreateBox(`${comp.id}-plate`, { size: g.radius * 6 }, this.scene)
    plate.position = a
    plate.material = this.sharedMaterial(color.scale(0.8))
    plate.metadata = { componentId: comp.id, pickable: true }
    plate.parent = this.root
    return [mesh, plate]
  }

  private makePoly(g: PolyGeom, color: Color3, comp: SupportComponent): Mesh[] {
    const out: Mesh[] = []
    if (comp.kind === 'mesh') {
      // 金属网：半透明绿色薄片感，用线条表达网格
      const line = MeshBuilder.CreateLines(`${comp.id}-line`, { points: g.points.map(toV3) }, this.scene) as LinesMesh
      line.color = color
      line.alpha = 0.85
      line.metadata = { componentId: comp.id, pickable: true }
      line.parent = this.root
      out.push(line)
      return out
    }
    const tube = MeshBuilder.CreateTube(
      comp.id,
      { path: g.points.map(toV3), radius: g.radius, tessellation: 8 },
      this.scene
    )
    tube.material = this.sharedMaterial(color)
    tube.metadata = { componentId: comp.id, pickable: true }
    tube.parent = this.root
    out.push(tube)
    return out
  }

  private makeLabel(comp: SupportComponent): Mesh {
    const tex = new DynamicTexture(`tex-${comp.id}`, { width: 256, height: 64 }, this.scene, true)
    tex.hasAlpha = true
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D
    ctx.clearRect(0, 0, 256, 64)
    ctx.font = 'bold 34px sans-serif'
    ctx.fillStyle = '#e8f1ff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(comp.code, 128, 34)
    tex.update()
    const plane = MeshBuilder.CreatePlane(`label-${comp.id}`, { width: 0.9, height: 0.24 }, this.scene)
    const mat = new StandardMaterial(`label-mat-${comp.id}`, this.scene)
    mat.diffuseTexture = tex
    mat.emissiveTexture = tex
    mat.useAlphaFromDiffuseTexture = true
    mat.backFaceCulling = false
    plane.material = mat
    const frame = this.path.frameAt(comp.station)
    plane.position = toV3(frame.origin)
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL
    plane.metadata = { componentId: comp.id, pickable: false }
    plane.parent = this.root
    plane.onDispose = () => {
      mat.dispose()
      tex.dispose()
    }
    return plane
  }

  // ---------------- 交互（拖动改角度，一次拖动一条历史） ----------------
  private onPointer(info: { type: number }) {
    if (info.type === PointerEventTypes.POINTERDOWN) {
      const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m.metadata?.pickable)
      const id = pick?.pickedMesh?.metadata?.componentId as string | undefined
      if (id) {
        const comp = this.store.project.value.components.find((c) => c.id === id)
        if (comp && (comp.kind === 'bolt' || comp.kind === 'cable')) {
          this.store.select(id)
          this.store.beginDrag(id)
          this.dragging = { id, lastX: this.scene.pointerX }
          this.camera.detachControl()
        }
      }
    } else if (info.type === PointerEventTypes.POINTERMOVE && this.dragging) {
      const comp = this.store.project.value.components.find((c) => c.id === this.dragging!.id)
      if (!comp) return
      const dx = this.scene.pointerX - this.dragging.lastX
      this.dragging.lastX = this.scene.pointerX
      if (Math.abs(dx) < 0.5) return
      const next = Math.max(-45, Math.min(45, comp.angleDeg + dx * 0.25))
      this.store.applyDragLive({ angleDeg: Math.round(next * 10) / 10 })
    } else if (
      (info.type === PointerEventTypes.POINTERUP || info.type === PointerEventTypes.POINTERDOUBLETAP) &&
      this.dragging
    ) {
      this.store.endDrag()
      this.dragging = null
      this.camera.attachControl(this.canvas, true)
    }
  }

  /** 聚焦到冲突点 */
  focusOn(point: Vec3) {
    this.camera.target = toV3(point)
  }

  /** 调试：按画布归一化坐标拾取 */
  debugPick(nx: number, ny: number) {
    const x = nx * this.engine.getRenderWidth()
    const y = ny * this.engine.getRenderHeight()
    const pick = this.scene.pick(x, y, (m) => m.metadata?.pickable)
    const id = ((pick?.pickedMesh?.metadata as Record<string, unknown> | null)?.componentId as string) ?? null
    const comp = id ? this.store.project.value.components.find((c) => c.id === id) : null
    return { id, code: comp?.code ?? null, hit: pick?.hit ? 1 : 0 }
  }

  /** 调试：拖动态与选中态 */
  debugState() {
    return {
      dragging: this.dragging,
      dragId: this.store.store.dragId,
      selectedId: this.store.store.selectedId,
      history: this.store.history().length
    }
  }

  sceneMeshCount() {
    return this.scene.meshes.filter((m) => m.metadata?.pickable).length
  }

  sceneInventory() {
    const names = new Map<string, number>()
    for (const m of this.scene.meshes) {
      const kind = (m.name.split('-')[0] ?? 'other') + (m.metadata?.pickable ? '' : '(nonpick)')
      names.set(kind, (names.get(kind) ?? 0) + 1)
    }
    return Object.fromEntries(names)
  }

  dispose() {
    this.disposed = true
    window.removeEventListener('resize', this.onResize)
    this.engine.stopRenderLoop()
    this.scene.dispose()
    this.engine.dispose()
  }
}
