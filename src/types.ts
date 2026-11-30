/**
 * 全局领域模型与类型定义
 * 单位: 米 (m); 平面坐标 x 向东、y 向北, 高程 z 为绝对高程 (m)
 */

/** 二维点 */
export interface Pt {
  x: number
  y: number
}

/** 带桩号的点 */
export interface ChainPoint extends Pt {
  /** 沿村道中线累计长度 (m) */
  chainage: number
}

/** 村道 */
export interface VillageRoad {
  id: string
  name: string
  /** 中线折线 (平面) */
  centerline: Pt[]
  /** 路面宽度 (m) */
  width: number
  /** 纵坡 (%)，正为沿桩号方向上坡 */
  slopePct: number
  /** 起点路面高程 (m) */
  startElev: number
}

/** 院落 */
export interface Courtyard {
  id: string
  /** 院号, 如 37 */
  no: number
  roadId: string
  /** 院落位于道路的哪一侧: +1 为局部左侧(法线正向), -1 为右侧 */
  side: 1 | -1
  /** 院门贴路点的桩号 (m) */
  chainage: number
  /** 台基(院坝)现场实测高程 (m) */
  platformElev: number
  /** 院墙进深: 从路缘向院内可用于放台阶的进深 (m) */
  wallDepth: number
  /** 院门宽度 (m) */
  gateWidth: number
  /** 院墙平面轮廓 */
  footprint: Pt[]
}

/** 台阶处理方案类型 */
export type SchemeKind = 'stair' | 'ramp'

/** 某一处节点(相邻两院之间)的设计参数 */
export interface NodeParams {
  /** 踏步级数 */
  steps: number
  /** 踏面深度 (m) */
  treadDepth: number
  /** 踏步宽度 (m) */
  stairWidth: number
  /** 斜坡方案的坡比 1:n (水平/竖直) */
  rampRatio: number
}

/** 生成过程中产生的提示/警告 */
export interface GenWarning {
  level: 'info' | 'warn'
  text: string
}

/** 生成的尺寸标注项 */
export interface DimensionItem {
  label: string
  value: string
}

/** 带顶点编号的多边形 (挡墙 / 台阶轮廓) */
export interface VertPoly {
  /** 顶点按顺序闭合; id 用于手改锁定的持久化 */
  verts: { id: string; p: Pt; locked: boolean }[]
}

/** 节点生成结果 */
export interface NodeGen {
  id: string
  roadId: string
  /** 上游(高台基)院 id */
  upperId: string
  /** 下游院 id */
  lowerId: string
  upperNo: number
  lowerNo: number
  kind: SchemeKind
  /** 台基高差 (m, 原始实测) */
  rawDrop: number
  /** 两处院门之间的路面升高 (m, 由村道纵坡推算) */
  roadGain: number
  /** 每级踏步高度 (m) */
  riser: number
  /** 踏步总水平投影长 (m) */
  flightRun: number
  /** 斜坡段长 (m), 纯台阶方案为 0 */
  rampRun: number
  /** 斜坡坡比 1:n */
  rampRatio: number
  /** 相对院墙进深的内收量 (m), 0 表示无需内收 */
  setback: number
  warnings: GenWarning[]
  dimensions: DimensionItem[]
  /** 台阶/斜坡平面轮廓 */
  feature: VertPoly
  /** 踏步边线 / 斜坡与踏步交界线 (世界坐标, 每条为两个端点) */
  ticks: Pt[][]
  /** 挡墙轮廓 (高度沿程标注在 wallHeights 中) */
  wall: VertPoly
  /** 挡墙各顶点墙高 (m), 与 wall.verts 等长 */
  wallHeights: number[]
  /** 锚点: 上游院门贴路中点 */
  anchor: Pt
  /** 手改(锁定)的挡墙转角数量 */
  lockedCount: number
}

/** 一套完整方案 */
export interface Scheme {
  id: string
  name: string
  kind: SchemeKind
  seed: number
  nodes: NodeGen[]
  /** 方案级警告汇总 */
  warnings: GenWarning[]
}

/** 工程文件 (用于导出/复现) */
export interface ProjectFile {
  version: 1
  exportedAt: string
  seed: number
  roads: VillageRoad[]
  courtyards: Courtyard[]
  /** 节点参数 (两种方案共享) */
  params: Record<string, NodeParams>
  schemes: Array<{
    id: string
    name: string
    kind: SchemeKind
    seed: number
    /** 手改锁定的挡墙顶点: nodeId -> vertexId -> 点 */
    locks: Record<string, Record<string, Pt>>
  }>
}
