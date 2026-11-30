import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import "@babylonjs/loaders/glTF";
import "@babylonjs/loaders/OBJ/objFileLoader";
import type { BoundingState, MateConstraint, PartGroup, PartState } from "../types";
import { GROUP_LABEL } from "../types";
import { bboxOf, uid } from "../lib/math";
import {
  extrudeFace,
  findVerticesNearLoop,
  shiftVertices,
  splitMeshByPolygon,
} from "../lib/cutter";
import { buildSeamLinks, type EditorStore, type PartGeometry } from "../state/store";
import type { BabylonScene } from "../viewport/BabylonScene";

import { buildStressField, buildTransportBoat, vertexDataToGeo } from "../lib/demoModel";

function bboxState(geo: PartGeometry): BoundingState {
  const pts: Vector3[] = [];
  for (let i = 0; i < geo.positions.length; i += 9) {
    pts.push(new Vector3(geo.positions[i], geo.positions[i + 1], geo.positions[i + 2]));
  }
  const bb = bboxOf(pts.length ? pts : [Vector3.Zero()]);
  return {
    min: [bb.min.x, bb.min.y, bb.min.z],
    max: [bb.max.x, bb.max.y, bb.max.z],
    center: [bb.center.x, bb.center.y, bb.center.z],
    size: [bb.size.x, bb.size.y, bb.size.z],
  };
}

function makePartState(
  id: string,
  seq: number,
  group: PartGroup,
  geo: PartGeometry,
): PartState {
  const bb = bboxState(geo);
  return {
    id,
    seq,
    name: `${GROUP_LABEL[group]} #${seq}`,
    group,
    visible: true,
    position: [0, 0, 0],
    bbox: bb,
  };
}

export class EditorController {
  constructor(
    private store: EditorStore,
    private bs: BabylonScene,
  ) {
    this.bs.onCut = (e) => this.applyCut(e.points, e.sourcePartId);
    this.bs.onSelect = (id) => store.setSelectedId(id);
    this.bs.onExtrudeStart = (partId, faceId) => this.beginExtrude(partId, faceId);
    this.bs.onExtrudeMove = (d) => this.updateExtrude(d);
    this.bs.onExtrudeEnd = () => this.commitExtrude();
    this.bs.onRequestResync = () => this.syncMeshes();
  }

  /** 手动静态合批(几千件时把 draw call 压到分组数) */
  rebuildBatches(): number {
    return this.bs.rebuildBatches();
  }
  // ---------- 1b. 内置白模 / 压力场 ----------

  /** 清空当前场景(分件/约束/缝点/序号),供重新载入 */
  private resetInto(draft: ReturnType<EditorStore["state"]>, geo: PartGeometry, _message: string) {
    const id = this.store.newId();
    const state = makePartState(id, 1, "hull", geo);
    draft.parts = { [id]: state };
    draft.geometry = { [id]: geo };
    draft.children = { [id]: [] };
    draft.rootIds = [id];
    draft.constraints = [];
    draft.seams = [];
    draft.nextSeq = 2;
    const bb = bboxOf(this.allPoints(geo));
    draft.totalLength = bb.size.z;
    draft.baseLength = bb.size.z;
    draft.wheelbase = bb.size.z * 0.45;
    draft.baseWheelbase = bb.size.z * 0.45;
    return state.id;
  }

  loadDemo(stress = false) {
    if (stress) {
      const boxes = buildStressField();
      this.store.mutate((draft) => {
        draft.parts = {};
        draft.geometry = {};
        draft.children = {};
        draft.constraints = [];
        draft.seams = [];
        draft.rootIds = [];
        let seq = 1;
        for (const vd of boxes) {
          const geo = vertexDataToGeo(vd);
          const id = this.store.newId();
          const part = makePartState(id, seq, "hull", geo);
          draft.parts[id] = part;
          draft.geometry[id] = geo;
          draft.children[id] = [];
          draft.rootIds.push(id);
          seq++;
        }
        draft.nextSeq = seq;
        // 基于全部件求整体包围盒
        const all: Vector3[] = [];
        for (const g of Object.values(draft.geometry)) all.push(...this.allPoints(g));
        const bb = bboxOf(all);
        draft.totalLength = bb.size.z;
        draft.baseLength = bb.size.z;
        draft.wheelbase = bb.size.z * 0.45;
        draft.baseWheelbase = bb.size.z * 0.45;
      }, `载入 ${boxes.length} 件压力场`);
      this.syncMeshes();
      this.frameAll();
      this.store.setSelectedId(null);
      return;
    }

    const vd = buildTransportBoat();
    const geo = vertexDataToGeo(vd);
    let rootId = "";
    this.store.mutate((draft) => {
      rootId = this.resetInto(draft, geo, "运输艇白模");
    }, "载入运输艇白模");
    this.syncMeshes();
    this.frameAll();
    this.store.setSelectedId(rootId);
  }

  // ---------- 1. 导入白模 ----------

  async importWhiteModel(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      const result = await SceneLoader.ImportMeshAsync("", "", url, this.bs.scene);
      const meshes = result.meshes.filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
      if (!meshes.length) throw new Error("文件里没有可用网格");

      // 合并所有网格到世界空间,作为初始根件
      const merged = this.mergeMeshes(meshes);
      for (const m of meshes) m.dispose();

      const geo: PartGeometry = {
        positions: new Float32Array(merged.positions!),
        indices: new Int32Array(merged.indices!),
      };
      let rootId = "";
      this.store.mutate((draft) => {
        rootId = this.resetInto(draft, geo, "导入白模");
      }, "导入白模");
      this.syncMeshes();
      this.frameAll();
      this.store.setSelectedId(rootId);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private mergeMeshes(meshes: Mesh[]): VertexData {
    const positions: number[] = [];
    const indices: number[] = [];
    for (const mesh of meshes) {
      const vd = VertexData.ExtractFromMesh(mesh, true);
      const base = positions.length / 3;
      const world = mesh.getWorldMatrix();
      const p = vd.positions!;
      const v = Vector3.Zero();
      for (let i = 0; i < p.length; i += 3) {
        v.copyFromFloats(p[i], p[i + 1], p[i + 2]);
        Vector3.TransformCoordinatesToRef(v, world, v);
        positions.push(v.x, v.y, v.z);
      }
      for (const i of vd.indices!) indices.push(i + base);
    }
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    return vd;
  }

  private allPoints(geo: PartGeometry): Vector3[] {
    const out: Vector3[] = [];
    for (let i = 0; i < geo.positions.length; i += 3) {
      out.push(new Vector3(geo.positions[i], geo.positions[i + 1], geo.positions[i + 2]));
    }
    return out;
  }

  private frameAll() {
    const bb = this.bs.worldBBox();
    if (bb) this.bs.initCameras(bb.center, bb.radius);
  }

  /** store → Babylon 网格全量同步(回退/重排后调用) */
  syncMeshes() {
    const s = this.store.state();
    // 释放可能存在的静态合批(合批 mesh 不在 partMeshes 里,需单独清)
    this.bs.disposeBatchesExternal();
    const live = new Set(Object.keys(s.parts));
    for (const mesh of this.bs.allMeshes()) {
      if (!live.has(mesh.name)) this.bs.removePart(mesh.name);
    }
    for (const [id, part] of Object.entries(s.parts)) {
      this.bs.upsertPart(id, part.group, s.geometry[id], part.visible);
      this.bs.getMesh(id)?.setEnabled(part.visible);
    }
    this.bs.applyHighlight(this.store.selectedId(), this.store.activeGroupFilter());
    this.bs.applyPerformanceStrategy();
  }

  // ---------- 2. 切割 ----------

  applyCut(worldPoints: Vector3[], sourcePartId: string): void {
    const s = this.store.state();
    const source = s.geometry[sourcePartId];
    if (!source) return;
    const result = splitMeshByPolygon(source.positions, source.indices, worldPoints);
    if (!result.inside || !result.outside) {
      this.store.setStatusMessage("轮廓没有切到有效区域,请重新画");
      return;
    }

    const insideGeo: PartGeometry = {
      positions: new Float32Array(result.inside.positions!),
      indices: new Int32Array(result.inside.indices!),
    };
    const outsideGeo: PartGeometry = {
      positions: new Float32Array(result.outside.positions!),
      indices: new Int32Array(result.outside.indices!),
    };

    // 新分件分组:按轮廓中心落在哪个功能区,默认 hull,用户可在树里改
    const group: PartGroup = this.guessGroup(worldPoints);

    // 记录新件 id(mutate 闭包内生成,先占一个 id)
    const newPartId = this.store.newId();
    const newSeq = this.store.allocSeq();

    this.store.mutate((draft) => {
      const sourcePart = draft.parts[sourcePartId];
      // 源件保留为外侧(母体),新件为内侧切出件
      draft.geometry[sourcePartId] = outsideGeo;
      sourcePart.bbox = bboxState(outsideGeo);

      const newPart: PartState = {
        id: newPartId,
        seq: newSeq,
        name: `${GROUP_LABEL[group]} #${newSeq}`,
        group,
        visible: true,
        position: [0, 0, 0],
        bbox: bboxState(insideGeo),
      };
      draft.parts[newPartId] = newPart;
      draft.geometry[newPartId] = insideGeo;
      draft.children[sourcePartId] = [...(draft.children[sourcePartId] ?? []), newPartId];
      draft.children[newPartId] = [];
      draft.nextSeq = newSeq + 1;

      // 自动建立缝点链接(回退随快照保留)
      const links = buildSeamLinks(sourcePartId, newPartId, outsideGeo.positions, insideGeo.positions);
      draft.seams.push(...links);

      // 自动建立贴合面约束(切割平面即共享贴合面,默认锁定)
      const n = result.frame.normal;
      const d = Vector3.Dot(n, result.frame.origin);
      const constraint: MateConstraint = {
        id: uid("mate"),
        partA: sourcePartId,
        partB: newPartId,
        normal: [n.x, n.y, n.z],
        dA: d,
        dB: d,
        gap: 0,
        locked: true,
      };
      draft.constraints.push(constraint);
    }, `切出 ${GROUP_LABEL[group]} #${newSeq}`);

    this.syncMeshes();
    this.store.setSelectedId(newPartId);
  }

  /** 根据切割点在包围盒中的位置猜测功能分组 */
  private guessGroup(points: Vector3[]): PartGroup {
    const s = this.store.state();
    const c = points.reduce((acc, p) => acc.addInPlace(p), Vector3.Zero()).scale(1 / points.length);
    // 用所有分件总包围盒判断
    let min = new Vector3(Infinity, Infinity, Infinity);
    let max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const geo of Object.values(s.geometry)) {
      for (let i = 0; i < geo.positions.length; i += 3) {
        min.minimizeInPlaceFromFloats(geo.positions[i], geo.positions[i + 1], geo.positions[i + 2]);
        max.maximizeInPlaceFromFloats(geo.positions[i], geo.positions[i + 1], geo.positions[i + 2]);
      }
    }
    const size = max.subtract(min);
    const tz = (c.z - min.z) / Math.max(size.z, 1e-6);
    const ty = (c.y - min.y) / Math.max(size.y, 1e-6);
    // 尾部上方 → 推进器;下半部 → 悬挂;侧壁前后 → 舱门
    if (tz > 0.72 && ty > 0.45) return "thruster";
    if (ty < 0.35) return "suspension";
    if (tz < 0.35 || tz > 0.65) return "door";
    return "hull";
  }

  // ---------- 3. 挤出 + 接缝传播 ----------

  private previewPartId: string | null = null;
  private previewBase: PartGeometry | null = null;
  private pendingFaceId = -1;
  private pendingDistance = 0;

  private beginExtrude(partId: string, faceId: number) {
    const geo = this.store.state().geometry[partId];
    this.previewPartId = partId;
    this.previewBase = {
      positions: new Float32Array(geo.positions),
      indices: new Int32Array(geo.indices),
    };
    this.pendingFaceId = faceId;
    this.pendingDistance = 0;
  }

  private updateExtrude(distance: number) {
    if (!this.previewPartId || !this.previewBase || this.pendingFaceId < 0) return;
    const partId = this.previewPartId;
    const { vertexData } = extrudeFace(
      this.previewBase.positions,
      this.previewBase.indices,
      this.pendingFaceId,
      distance,
    );
    const geo: PartGeometry = {
      positions: new Float32Array(vertexData.positions!),
      indices: new Int32Array(vertexData.indices!),
    };
    // 实时预览:只更新 Babylon 网格,不写 store / 不进历史
    this.bs.upsertPart(partId, this.store.state().parts[partId].group, geo);
    this.pendingDistance = distance;
  }

  private commitExtrude() {
    if (!this.previewPartId || !this.previewBase || this.pendingFaceId < 0) {
      this.previewPartId = null;
      return;
    }
    const partId = this.previewPartId;
    const faceId = this.pendingFaceId;
    const distance = this.pendingDistance;
    const base = this.previewBase;
    const partName = this.store.state().parts[partId]?.name ?? "";

    this.store.mutate((draft) => {
      const { vertexData, seamLoop, normal } = extrudeFace(
        base.positions,
        base.indices,
        faceId,
        distance,
      );
      const geo: PartGeometry = {
        positions: new Float32Array(vertexData.positions!),
        indices: new Int32Array(vertexData.indices!),
      };
      draft.geometry[partId] = geo;
      draft.parts[partId].bbox = bboxState(geo);

      // 接缝传播:相邻分件的缝点跟着挤出方向走 → 不留缝
      this.propagateSeams(draft, partId, seamLoop, normal.scale(distance));
    }, `挤出 ${partName} ${distance.toFixed(2)}`);

    this.syncMeshes();
    this.previewPartId = null;
    this.previewBase = null;
    this.pendingFaceId = -1;
    this.pendingDistance = 0;
  }

  /** 缝点链接 + 空间哈希双通道传播,保证相邻分件接缝贴合 */
  private propagateSeams(
    draft: ReturnType<EditorStore["state"]>,
    movedPartId: string,
    seamLoop: Vector3[],
    delta: Vector3,
  ) {
    if (delta.lengthSquared() < 1e-12) return;
    const tolerance = 1e-3;
    const linked = new Map<string, Set<number>>();
    // 通道 1:显式 seam links(切割时建立,随历史快照保留)
    for (const seam of draft.seams) {
      if (seam.partA === movedPartId) {
        const set = linked.get(seam.partB) ?? new Set();
        set.add(seam.vertB);
        linked.set(seam.partB, set);
      } else if (seam.partB === movedPartId) {
        const set = linked.get(seam.partA) ?? new Set();
        set.add(seam.vertA);
        linked.set(seam.partA, set);
      }
    }
    // 通道 2:空间哈希兜底(封盖新产生、尚未建 link 的顶点)
    for (const [otherId, otherGeo] of Object.entries(draft.geometry)) {
      if (otherId === movedPartId) continue;
      const near = findVerticesNearLoop(otherGeo.positions, seamLoop, tolerance);
      if (!near.size) continue;
      const set = linked.get(otherId) ?? new Set();
      for (const v of near) set.add(v);
      linked.set(otherId, set);
    }
    for (const [otherId, verts] of linked) {
      const otherGeo = draft.geometry[otherId];
      shiftVertices(otherGeo.positions, verts, delta);
      draft.parts[otherId].bbox = bboxState(otherGeo);
    }
  }

  // ---------- 4. 贴合面锁定 ----------

  toggleConstraintLock(constraintId: string) {
    this.store.mutate((draft) => {
      const c = draft.constraints.find((x) => x.id === constraintId);
      if (c) c.locked = !c.locked;
    });
  }

  /** 手动给两个选中件加锁定贴合面(取互相最近的一对平行面) */
  lockSelectedMatingFace(otherPartId: string) {
    const sel = this.store.selectedId();
    if (!sel || sel === otherPartId) return;
    const s = this.store.state();
    const a = s.geometry[sel];
    const b = s.geometry[otherPartId];
    const pair = this.findClosestFacePair(a, b);
    if (!pair) {
      this.store.setStatusMessage("没找到可锁定的平行贴合面");
      return;
    }
    this.store.mutate((draft) => {
      draft.constraints.push({
        id: uid("mate"),
        partA: sel,
        partB: otherPartId,
        normal: [pair.normal.x, pair.normal.y, pair.normal.z],
        dA: pair.dA,
        dB: pair.dB,
        gap: Math.abs(pair.dB - pair.dA),
        locked: true,
      });
    }, "锁定贴合面");
  }

  private findClosestFacePair(
    a: PartGeometry,
    b: PartGeometry,
  ): { normal: Vector3; dA: number; dB: number } | null {
    // 简化:用两包围盒最接近的一对面
    const ba = bboxState(a);
    const bb = bboxState(b);
    const axes: Array<[number, Vector3]> = [
      [0, new Vector3(1, 0, 0)],
      [1, new Vector3(0, 1, 0)],
      [2, new Vector3(0, 0, 1)],
    ];
    let best: { normal: Vector3; dA: number; dB: number; gap: number } | null = null;
    for (const [idx, n] of axes) {
      const gaps = [
        { dA: ba.max[idx], dB: bb.min[idx], gap: Math.abs(bb.min[idx] - ba.max[idx]) },
        { dA: ba.min[idx], dB: bb.max[idx], gap: Math.abs(ba.min[idx] - bb.max[idx]) },
      ];
      for (const g of gaps) {
        if (!best || g.gap < best.gap) best = { normal: n, ...g };
      }
    }
    return best;
  }

  // ---------- 5. 参数化比例重排 ----------

  resize(totalLength: number, wheelbase: number) {
    const s = this.store.state();
    if (!s.baseLength) return;
    const lengthScale = totalLength / s.baseLength;
    const wheelbaseScale = wheelbase / Math.max(s.baseWheelbase, 1e-6);

    // 悬挂件按原始 z 中心相对车轴的位置分组记录(只算一次,基于当前快照)
    const suspensionShifts = new Map<string, number>();
    for (const [id, part] of Object.entries(s.parts)) {
      if (part.group !== "suspension") continue;
      const z = part.bbox.center[2];
      // 以包围盒 z 中点为车轴基准,正方向为前轴
      const axleRef = (s.baseLength ?? 1) / 2;
      const axleSign = z >= axleRef ? 1 : -1;
      const oldOffset = Math.abs(z - axleRef);
      const newOffset = oldOffset * wheelbaseScale;
      const newZ = axleRef + axleSign * newOffset;
      suspensionShifts.set(id, newZ - z);
    }

    this.store.mutate((draft) => {
      for (const [id, part] of Object.entries(draft.parts)) {
        const geo = draft.geometry[id];
        if (part.group === "suspension") {
          // 悬挂本体不拉伸,只沿 z 平移到新车轴位置 → 轴距锁定
          const shift = suspensionShifts.get(id) ?? 0;
          for (let i = 2; i < geo.positions.length; i += 3) geo.positions[i] += shift;
        } else {
          // 机身/舱门/推进器沿长度方向按比例缩放
          for (let i = 2; i < geo.positions.length; i += 3) geo.positions[i] *= lengthScale;
        }
        part.bbox = bboxState(geo);
      }
      draft.totalLength = totalLength;
      draft.wheelbase = wheelbase;
      // 贴合约束:锁定的保持 gap,平面位置随总长缩放
      for (const c of draft.constraints) {
        if (Math.abs(c.normal[2]) > 0.5) {
          // 法向沿长度方向的贴合面:d 跟着缩放,锁定时间距关系不变
          const newDA = c.dA * lengthScale;
          c.dB = c.locked ? newDA + c.gap : c.dB * lengthScale;
          c.dA = newDA;
        }
      }
    }, `重排:总长 ${totalLength.toFixed(2)} / 轴距 ${wheelbase.toFixed(2)}`);
    this.syncMeshes();
    const bb = this.bs.worldBBox();
    if (bb) this.bs.reframe(bb.center, bb.radius);
  }

  // ---------- 分组/显隐 ----------

  setGroupFilter(group: PartGroup | null) {
    this.store.setActiveGroupFilter(group);
    this.bs.applyHighlight(this.store.selectedId(), group);
  }

  setPartGroup(partId: string, group: PartGroup) {
    this.store.mutate((draft) => {
      draft.parts[partId].group = group;
      draft.parts[partId].name = `${GROUP_LABEL[group]} #${draft.parts[partId].seq}`;
    });
    this.syncMeshes();
  }

  setPartVisible(partId: string, visible: boolean) {
    this.store.mutate((draft) => {
      draft.parts[partId].visible = visible;
    });
    const mesh = this.bs.getMesh(partId);
    if (mesh) mesh.setEnabled(visible);
  }
}
