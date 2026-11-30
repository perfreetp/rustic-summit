import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { CreateLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import { PointerEventTypes, PointerInfo } from "@babylonjs/core/Events/pointerEvents";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import "@babylonjs/core/Culling/Octrees/octreeSceneComponent";
import { GROUP_COLOR, type PartGroup, type ViewKind } from "../types";
import type { EditorStore } from "../state/store";
import type { PartGeometry } from "../state/store";
import { bboxOf } from "../lib/math";
import { createCameraRig, reframeCameras, type CameraRig } from "./cameras";

const DIM_ALPHA = 0.18;
const SEL_EMISSIVE = 0.35;

export interface CutEvent {
  points: Vector3[];
  sourcePartId: string;
}

export interface ExtrudeEvent {
  partId: string;
  faceId: number;
  distance: number;
}

export class BabylonScene {
  readonly engine: Engine;
  readonly scene: Scene;
  rig!: CameraRig;
  private partMeshes = new Map<string, Mesh>();
  private materials = new Map<PartGroup, StandardMaterial>();
  private cutLine: LinesMesh | null = null;
  private cutPoints: Vector3[] = [];
  private cutSourceId: string | null = null;
  private glow: GlowLayer;
  private frameObs: Observer<Scene> | null = null;
  private pickRayActive = false;
  private hoverMeshId: string | null = null;

  onCut: ((e: CutEvent) => void) | null = null;
  onExtrudeStart: ((partId: string, faceId: number, normal: Vector3) => void) | null = null;
  onExtrudeMove: ((distance: number) => void) | null = null;
  onExtrudeEnd: (() => void) | null = null;
  onSelect: ((partId: string | null) => void) | null = null;
  onFps: ((fps: number, drawCalls: number) => void) | null = null;

  private extrudeDrag: {
    partId: string;
    faceId: number;
    startY: number;
    normal: Vector3;
    anchorPoint: Vector3;
  } | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private store: EditorStore,
  ) {
    this.engine = new Engine(canvas, true, { stencil: true, antialias: true }, true);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.07, 0.08, 0.1, 1);
    this.glow = new GlowLayer("glow", this.scene, { blurKernelSize: 16 });
    this.glow.intensity = 0.6;

    this.makeLights();
    this.makeMaterials();
    // 先建一个默认相机,保证白模导入前渲染循环不报 "No camera defined"
    this.rig = createCameraRig(this.scene, this.canvas, Vector3.Zero(), 10);
    this.scene.activeCamera = this.rig.perspective;
    this.bindPointer();
    this.startRenderLoop();
  }

  private makeLights() {
    const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.85;
    const dir = new DirectionalLight("dir", new Vector3(-0.4, -0.8, -0.5), this.scene);
    dir.intensity = 0.5;
  }

  private makeMaterials() {
    for (const g of Object.keys(GROUP_COLOR) as PartGroup[]) {
      const mat = new StandardMaterial(`mat_${g}`, this.scene);
      const [r, gg, b] = GROUP_COLOR[g];
      mat.diffuseColor = new Color3(r, gg, b);
      mat.specularColor = new Color3(0.15, 0.15, 0.18);
      mat.emissiveColor = new Color3(r * 0.06, gg * 0.06, b * 0.06);
      this.materials.set(g, mat);
    }
  }

  // ---------- 相机 ----------

  initCameras(center: Vector3, radius: number) {
    // 替换构造时的占位相机:target 取包围盒中心,模型位置不跳
    const old = this.rig;
    this.rig = createCameraRig(this.scene, this.canvas, center, radius);
    this.scene.activeCamera = this.rig.byKind[this.store.view()];
    this.scene.activeCamera.attachControl(this.canvas, true);
    for (const cam of old.all) cam.dispose();
  }

  reframe(center: Vector3, radius: number) {
    reframeCameras(this.rig, center, radius);
  }

  switchView(kind: ViewKind) {
    const cam = this.rig.byKind[kind];
    cam.attachControl(this.canvas, true);
    this.scene.activeCamera = cam;
  }

  // ---------- 分件网格 ----------

  upsertPart(id: string, group: PartGroup, geo: PartGeometry, selectable = true) {
    let mesh = this.partMeshes.get(id);
    if (!mesh) {
      mesh = new Mesh(id, this.scene);
      mesh.metadata = { partId: id };
      this.partMeshes.set(id, mesh);
    }
    const vd = new VertexData();
    vd.positions = geo.positions;
    vd.indices = geo.indices;
    vd.normals = new Float32Array(geo.positions.length);
    VertexData.ComputeNormals(geo.positions, geo.indices, vd.normals);
    vd.applyToMesh(mesh, true);
    mesh.material = this.materials.get(group)!;
    mesh.isPickable = selectable;
    mesh.refreshBoundingInfo();
    return mesh;
  }

  removePart(id: string) {
    const mesh = this.partMeshes.get(id);
    if (mesh) {
      mesh.dispose();
      this.partMeshes.delete(id);
    }
  }

  getMesh(id: string) {
    return this.partMeshes.get(id);
  }

  allMeshes() {
    return [...this.partMeshes.values()];
  }

  /** 选中高亮 + 分组过滤压暗 */
  applyHighlight(selectedId: string | null, filterGroup: PartGroup | null) {
    for (const [id, mesh] of this.partMeshes) {
      const mat = mesh.material as StandardMaterial;
      const part = this.store.state().parts[id];
      if (!part) continue;
      const dimmed = filterGroup !== null && part.group !== filterGroup;
      mat.alpha = dimmed ? DIM_ALPHA : 1;
      const [r, g, b] = GROUP_COLOR[part.group];
      const isSel = id === selectedId;
      mat.emissiveColor = new Color3(
        r * (isSel ? SEL_EMISSIVE : 0.06),
        g * (isSel ? SEL_EMISSIVE : 0.06),
        b * (isSel ? SEL_EMISSIVE : 0.06),
      );
      mesh.isPickable = !dimmed;
    }
    // glow 强度统一控制,只对有自发光的选中件可见
    this.glow.intensity = 0.8;
  }

  // ---------- 切割交互 ----------

  setCutMode(on: boolean) {
    this.pickRayActive = on;
    if (!on) this.clearCutLine();
  }

  private clearCutLine() {
    this.cutLine?.dispose();
    this.cutLine = null;
    this.cutPoints = [];
    this.cutSourceId = null;
  }

  private bindPointer() {
    this.scene.onPointerObservable.add((info) => {
      const tool = this.store.tool();
      if (info.type === PointerEventTypes.POINTERMOVE) {
        this.handleHover(tool);
        if (this.extrudeDrag) this.handleExtrudeDrag();
      }
      if (info.type === PointerEventTypes.POINTERDOWN && info.event instanceof MouseEvent && info.event.button === 0) {
        if (tool === "cut") this.handleCutClick();
        else if (tool === "extrude") this.handleExtrudeDown();
        else this.handleSelectClick();
      }
      if (info.type === PointerEventTypes.POINTERUP && this.extrudeDrag) {
        this.onExtrudeEnd?.();
        this.extrudeDrag = null;
      }
      // 双击 / Enter 闭合轮廓由 UI 层调用 finishCut()
    });
  }

  private pickSurface(): { point: Vector3; mesh: Mesh; faceId: number; partId: string | null } | null {
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m.isPickable);
    if (pick && pick.hit && pick.pickedPoint && pick.pickedMesh) {
      const mesh = pick.pickedMesh as Mesh;
      return {
        point: pick.pickedPoint.clone(),
        mesh,
        faceId: pick.faceId ?? -1,
        partId: this.resolvePickedPart(mesh, pick.pickedPoint),
      };
    }
    return null;
  }

  private handleHover(tool: string) {
    const hit = this.pickSurface();
    if (hit) {
      this.hoverMeshId = hit.partId;
      this.canvas.style.cursor = tool === "cut" ? "crosshair" : tool === "extrude" ? "ns-resize" : "pointer";
    } else {
      this.hoverMeshId = null;
      this.canvas.style.cursor = "default";
    }
  }

  private handleCutClick() {
    const hit = this.pickSurface();
    if (!hit || !hit.partId) return;
    // 合批态下先拆批,保证拾取到的是独立分件 mesh
    if (this.unbatchIfNeeded()) {
      this.store.setStatusMessage("已自动取消合批以便切割,可在工具栏重新合批");
      return; // 拆批这一拍不加点,下一刀正常
    }
    if (this.cutSourceId && this.cutSourceId !== hit.partId) {
      this.store.setStatusMessage("轮廓必须落在同一个分件表面上");
      return;
    }
    this.cutSourceId = hit.partId;
    this.cutPoints.push(hit.point);
    this.renderCutLine(false);
  }

  private renderCutLine(closed: boolean) {
    this.cutLine?.dispose();
    if (this.cutPoints.length < 2) {
      this.cutLine = null;
      return;
    }
    const pts = closed ? [...this.cutPoints, this.cutPoints[0]] : this.cutPoints;
    this.cutLine = CreateLines("cutline", { points: pts, updatable: true }, this.scene);
    this.cutLine.color = new Color3(1, 0.85, 0.2);
    this.cutLine.alpha = 0.95;
    this.cutLine.isPickable = false;
  }

  /** 双击或按 Enter 闭合,返回切割事件;点数不足返回 null */
  finishCut(): CutEvent | null {
    if (!this.cutSourceId || this.cutPoints.length < 3) {
      this.store.setStatusMessage("至少需要 3 个点才能闭合轮廓");
      return null;
    }
    this.renderCutLine(true);
    const evt: CutEvent = {
      points: this.cutPoints.map((p) => p.clone()),
      sourcePartId: this.cutSourceId,
    };
    // 保留一拍让用户看到闭合线,由控制器在切完后清
    setTimeout(() => this.clearCutLine(), 250);
    return evt;
  }

  cancelCut() {
    this.clearCutLine();
  }

  // ---------- 挤出交互 ----------

  private handleExtrudeDown() {
    const hit = this.pickSurface();
    if (!hit || hit.faceId < 0 || !hit.partId) return;
    if (this.unbatchIfNeeded()) {
      this.store.setStatusMessage("已自动取消合批以便挤出,可在工具栏重新合批");
      return;
    }
    // 拆批后重新拾取一次,拿到独立 mesh 的真实 faceId
    const again = this.pickSurface();
    if (!again || again.faceId < 0 || !again.partId) return;
    const partId = again.partId;
    const normal = this.faceNormal(again.mesh, again.faceId);
    this.extrudeDrag = {
      partId,
      faceId: again.faceId,
      startY: this.scene.pointerY,
      normal,
      anchorPoint: again.point,
    };
    this.onExtrudeStart?.(partId, again.faceId, normal);
  }

  private faceNormal(mesh: Mesh, faceId: number): Vector3 {
    const normals = mesh.getVerticesData("normal")!;
    const indices = mesh.getIndices()!;
    const i = indices[faceId * 3] * 3;
    return new Vector3(normals[i], normals[i + 1], normals[i + 2]).normalize();
  }

  private handleExtrudeDrag() {
    const drag = this.extrudeDrag!;
    // 用当前鼠标射线与"过锚点、沿面法线"的平面求交,交点沿法线的位移即挤出深度。
    // 拖多远挤出多深,且与相机角度无关。
    const ray = this.scene.createPickingRay(
      this.scene.pointerX,
      this.scene.pointerY,
      null,
      this.scene.activeCamera,
    );
    const denom = Vector3.Dot(ray.direction, drag.normal);
    if (Math.abs(denom) < 1e-6) return;
    const t = Vector3.Dot(drag.anchorPoint.subtract(ray.origin), drag.normal) / denom;
    const hit = ray.origin.add(ray.direction.scale(t));
    const distance = Vector3.Dot(hit.subtract(drag.anchorPoint), drag.normal);
    this.onExtrudeMove?.(distance);
  }

  // ---------- 选择 ----------

  private handleSelectClick() {
    const hit = this.pickSurface();
    this.onSelect?.(hit?.partId ?? null);
  }

  // ---------- 约束可视化 ----------

  private constraintLines: LinesMesh[] = [];

  renderConstraints(planes: Array<{ a: Vector3; b: Vector3 }>) {
    for (const l of this.constraintLines) l.dispose();
    this.constraintLines = [];
    for (const seg of planes) {
      const line = CreateLines("mate", { points: [seg.a, seg.b] }, this.scene);
      line.color = new Color3(0.3, 1, 0.6);
      line.isPickable = false;
      this.constraintLines.push(line);
    }
  }

  // ---------- 渲染循环 / 性能 ----------

  private fpsAccum = 0;
  private fpsFrames = 0;

  private startRenderLoop() {
    this.engine.runRenderLoop(() => {
      this.scene.render();
      this.fpsAccum += this.engine.getDeltaTime();
      this.fpsFrames++;
      if (this.fpsAccum >= 500) {
        const fps = Math.round((this.fpsFrames * 1000) / this.fpsAccum);
        // _drawCalls.current 是引擎内部累计计数,这里统计当前帧实际渲染的 mesh 数
        const visibleMeshes = this.scene.meshes.filter((m) => m.isEnabled() && !m.isDisposed()).length;
        this.onFps?.(fps, visibleMeshes);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }
    });
  }

  /**
   * 几千个小分件的性能策略:
   * - 冻结世界矩阵(分件烘焙在世界空间,矩阵恒等)
   - 同组静态合批:一组一个 draw call,draw call 从 N 降到 ≤4
   - 场景级 octree 视锥剔除 + 拾取加速
   * - 500 件以上关闭 hover 拾取,切割点击拾取保留
   * 切割/挤出前通过 unbatchIfNeeded 自动拆批恢复独立 mesh。
   */
  private batchRoots = new Map<PartGroup, Mesh>();
  private batchedPartIds: string[] = [];

  applyPerformanceStrategy() {
    for (const mesh of this.partMeshes.values()) {
      mesh.freezeWorldMatrix();
      mesh.alwaysSelectAsActiveMesh = false;
    }
    this.scene.skipPointerMovePicking = this.partMeshes.size > 500;
    // 重建场景选择 octree(动态增删分件后),用于视锥剔除与拾取加速
    const meshes = this.allMeshes();
    if (meshes.length > 64) {
      this.scene.createOrUpdateSelectionOctree(64);
    }
  }

  /** 同组合批,返回合批后的 draw call 估算值 */
  batchByGroup(): number {
    this.disposeBatches();
    const groups = new Map<PartGroup, Mesh[]>();
    for (const [id, mesh] of this.partMeshes) {
      const part = this.store.state().parts[id];
      if (!part || !part.visible || mesh.isDisposed()) continue;
      const list = groups.get(part.group) ?? [];
      list.push(mesh);
      groups.set(part.group, list);
    }
    let drawCalls = 0;
    for (const [group, meshes] of groups) {
      if (meshes.length < 2) {
        drawCalls += meshes.length;
        continue;
      }
      const ids = meshes.map((m) => m.name);
      // disposeSource=false:合并失败时源 mesh 仍然存活,场景不会空
      const merged = Mesh.MergeMeshes(meshes, false, true, undefined, false, false);
      if (merged) {
        merged.name = `batch_${group}`;
        merged.material = this.materials.get(group)!;
        merged.isPickable = true;
        merged.metadata = { batchedGroup: group, partIds: ids };
        merged.freezeWorldMatrix();
        this.batchRoots.set(group, merged);
        this.batchedPartIds.push(...ids);
        for (const id of ids) this.partMeshes.delete(id);
        // 合并成功后手动释放源 mesh
        for (const m of meshes) if (!m.isDisposed()) m.dispose();
        drawCalls++;
      } else {
        // 合批失败:源 mesh 保留,继续按独立件渲染
        drawCalls += meshes.length;
      }
    }
    return drawCalls;
  }

  disposeBatches() {
    for (const batch of this.batchRoots.values()) batch.dispose();
    this.batchRoots.clear();
    this.batchedPartIds = [];
  }

  /** 切割/挤出前:若场景处于合批态,整体拆批并由控制器重建独立 mesh */
  unbatchIfNeeded() {
    if (!this.batchRoots.size) return false;
    this.disposeBatches();
    this.onRequestResync?.();
    return true;
  }

  onRequestResync: (() => void) | null = null;

  /** 控制器入口:执行同组静态合批 */
  rebuildBatches(): number {
    return this.batchByGroup();
  }

  /** 外部(控制器 syncMeshes)调用:释放合批 mesh */
  disposeBatchesExternal() {
    if (this.batchRoots.size) this.disposeBatches();
  }

  /** 拾取:合批网格命中时按命中点到各分件包围盒的距离反查具体分件 */
  private resolvePickedPart(mesh: Mesh, point: Vector3): string | null {
    if (mesh.metadata?.partId) return mesh.metadata.partId as string;
    const ids: string[] | undefined = mesh.metadata?.partIds;
    if (!ids) return null;
    let best: string | null = null;
    let bestD = Infinity;
    for (const id of ids) {
      const part = this.store.state().parts[id];
      if (!part) continue;
      const [cx, cy, cz] = part.bbox.center;
      const d = Vector3.DistanceSquared(point, new Vector3(cx, cy, cz));
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  worldBBox(): { min: Vector3; max: Vector3; center: Vector3; radius: number } | null {
    const meshes = this.allMeshes();
    if (!meshes.length) return null;
    const corners: Vector3[] = [];
    for (const m of meshes) {
      const bi = m.getBoundingInfo();
      const { minimumWorld, maximumWorld } = bi.boundingBox;
      corners.push(minimumWorld.clone(), maximumWorld.clone());
    }
    const bb = bboxOf(corners);
    const radius = Math.max(bb.size.x, bb.size.y, bb.size.z) * 0.5;
    return { ...bb, radius };
  }

  dispose() {
    if (this.frameObs) this.scene.onBeforeRenderObservable.remove(this.frameObs);
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
