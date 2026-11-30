// 全局类型定义

/** 图层标识：自下而上的栅格地形层 */
export type LayerId = 'base' | 'gravel' | 'wet' | 'veg' | 'trees';

export interface LayerState {
  id: LayerId;
  name: string;
  visible: boolean;
  /** 0~1，各层独立可调透明度 */
  opacity: number;
  /** 是否允许在图层面板调整顺序（底图固定最下，调查表始终浮在最上） */
  orderLocked?: boolean;
}

export type ToolId = 'brushAdd' | 'brushSub' | 'select' | 'pan';

export interface BrushSettings {
  /** 项目坐标下的笔刷直径（px） */
  size: number;
  /** 0~1，越接近 1 边缘越硬 */
  hardness: number;
  /** 0~1，落笔强度 */
  flow: number;
}

/** 溪流调查点（来自溪流调查表） */
export interface SurveyPoint {
  id: string;
  /** 项目坐标 */
  x: number;
  y: number;
  /** 桩号/编号 */
  station: string;
  /** 常水位宽 m */
  waterWidth: number;
  /** 流量 m³/s */
  discharge: number;
  /** 常水位高程 m */
  waterLevel: number;
  /** 跌水位置 */
  knickpoint?: boolean;
  /** 跌水落差 m */
  dropHeight?: number;
  note?: string;
}

/** 一次可撤销操作 */
export type HistoryKind = 'stroke' | 'transform' | 'regen';

export interface DeltaPatch {
  /** 相对整块蒙版的偏移 */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 操作前该脏区的 ImageData（撤销用） */
  before: ImageData;
  /** 操作后该脏区的 ImageData（重做用） */
  after?: ImageData;
}

export interface HistoryEntry {
  kind: HistoryKind;
  label: string;
  patches: DeltaPatch[];
}

export interface MoistureSample {
  /** 0~1 湿度（蒙版 alpha/255） */
  moisture: number;
  x: number;
  y: number;
}

export interface EngineCallbacks {
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  onReady?: (step: string, ratio: number) => void;
  onSample?: (s: MoistureSample | null) => void;
}
