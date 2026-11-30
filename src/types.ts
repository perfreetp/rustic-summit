import type { Vector3 } from "@babylonjs/core/Maths/math.vector";

/** 分件分组:运输艇的舱门 / 悬挂 / 推进器 / 机身 */
export type PartGroup = "hull" | "door" | "suspension" | "thruster";

export const GROUP_LABEL: Record<PartGroup, string> = {
  hull: "机身",
  door: "舱门",
  suspension: "悬挂",
  thruster: "推进器",
};

export const GROUP_COLOR: Record<PartGroup, [number, number, number]> = {
  hull: [0.78, 0.8, 0.84],
  door: [0.36, 0.62, 0.95],
  suspension: [0.95, 0.62, 0.3],
  thruster: [0.55, 0.85, 0.55],
};

export type ViewKind = "perspective" | "side" | "top" | "front";

export type ToolKind = "select" | "cut" | "extrude";

/** 一对贴合面约束:两个分件各自的一个平面,互相锁定贴合 */
export interface MateConstraint {
  id: string;
  partA: string;
  partB: string;
  /** 世界坐标平面 normal·x = d,normal 由 A 指向 B 外侧 */
  normal: [number, number, number];
  dA: number;
  dB: number;
  /** 锁定的贴合间距(通常 0),参数化重排时保持 */
  gap: number;
  /** 是否启用锁定(用户可在检查器里开关) */
  locked: boolean;
}

export interface BoundingState {
  min: [number, number, number];
  max: [number, number, number];
  center: [number, number, number];
  size: [number, number, number];
}

export interface PartState {
  id: string;
  /** 单调编号,回退不回收,保证历史里编号稳定 */
  seq: number;
  name: string;
  group: PartGroup;
  visible: boolean;
  /** 挤出/切割累积的世界变换,烘焙进几何后始终为单位变换 */
  position: [number, number, number];
  bbox: BoundingState;
}

export interface HistorySnapshot {
  label: string;
}

export interface EditorStats {
  partCount: number;
  constraintCount: number;
  baked: boolean;
  fps: number;
  drawCalls: number;
  activeTool: ToolKind;
  view: ViewKind;
  canUndo: boolean;
  canRedo: boolean;
  hoverInfo: string;
}

/** 切割轮廓点(拾取到的白模表面点) */
export interface SurfacePoint {
  position: Vector3;
  sourceId: string;
}
