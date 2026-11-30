// 巷道支护装配 —— 领域类型定义
// 单位约定：内部统一用米(m)，界面长度可按毫米(mm)展示

export type Vec3 = [number, number, number]

/** 煤层底板等高线（来自地质资料，折线点串 + 标高） */
export interface ContourLine {
  id: string
  elevation: number // 该条等高线标高 m
  points: Vec3[] // 平面折线点（z 可与 elevation 一致）
}

/** 巷道用途（来自采区设计） */
export type RoadwayPurpose =
  | 'transport' // 运输巷
  | 'return-air' // 回风巷
  | 'intake-air' // 进风巷
  | 'open-cut' // 开切眼
  | 'connection' // 联络巷
  | 'chamber' // 硐室

export const PURPOSE_LABEL: Record<RoadwayPurpose, string> = {
  transport: '运输巷',
  'return-air': '回风巷',
  'intake-air': '进风巷',
  'open-cut': '开切眼',
  connection: '联络巷',
  chamber: '硐室'
}

/** 巷道中心线（折线，沿折线做走向） */
export interface Centerline {
  points: Vec3[]
  purpose: RoadwayPurpose
  name: string
}

/** 设计断面轮廓类型 */
export type ProfileKind = 'arch' | 'rectangle' | 'trapezoid'

/**
 * 设计断面轮廓（断面局部坐标系：y 水平横向，z 竖直向上，底板 z=0）
 * arch: 直墙半圆拱  width=净宽, wallHeight=直墙高, archRadius=width/2
 * rectangle/trapezoid: width 顶宽, bottomWidth 底宽, wallHeight 高度
 */
export interface ProfileSpec {
  kind: ProfileKind
  width: number
  bottomWidth?: number
  wallHeight: number
  archRadius?: number
}

export type ComponentKind = 'bolt' | 'cable' | 'arch' | 'mesh' | 'pipe'

export const COMPONENT_LABEL: Record<ComponentKind, string> = {
  bolt: '锚杆',
  cable: '锚索',
  arch: '钢棚',
  mesh: '金属网',
  pipe: '管线'
}

/** 锚杆/锚索布置形式 */
export type BoltLayout = 'rectangular' | 'plum' // 矩形 / 梅花形

/** 构件规格（规格库条目） */
export interface Spec {
  id: string
  kind: ComponentKind
  name: string // 例如 Φ20×2400 左旋无纵筋螺纹钢锚杆
  diameter: number // 直径 m（金属网可忽略）
  length: number // 标称长度 m
}

/** 校验问题类型 */
export type IssueType = 'angle' | 'spacing' | 'collision'

/** 校验问题 */
export interface ComponentIssue {
  type: IssueType
  message: string
  otherId?: string // 冲突/间距相关的另一构件
}

/**
 * 支护构件（锚杆/锚索：沿轮廓法向打入的一根杆体）
 * 定位：沿中心线里程 station + 断面轮廓弧长参数 s(0..1)
 */
export interface SupportComponent {
  id: string
  code: string // 图面编号，如 MG-001
  kind: ComponentKind
  specId: string
  /** 中心线里程 m（钢棚/网分片的起始里程） */
  station: number
  /** 断面轮廓归一化弧长参数 0..1（锚杆/锚索/网片定位用） */
  s: number
  /** 实际长度 m */
  length: number
  /** 安装角(度)：相对轮廓外法线的偏角，0 = 沿法线 */
  angleDeg: number
  /** 排距 m（沿轴向） */
  rowSpacing: number
  /** 间距 m（断面内相邻构件） */
  spacing: number
  /** 人工手动修改/锁定，批量重排时保留 */
  manual: boolean
  /** 由哪条规则批次生成（同一批可一起重排） */
  batchId?: string
  /** 钢棚：棚距；金属网：片宽（沿轴向覆盖长度） */
  bay?: number
  /** 金属网片：沿轮廓的覆盖宽度 m */
  meshWidth?: number
  /** 校验状态 */
  issues: ComponentIssue[]
}

/** 管线（电缆管/水管/风管等，沿巷道轴向的一条折线，参与碰撞） */
export interface Pipeline {
  id: string
  code: string
  name: string
  diameter: number
  /** 断面内安装位置（轮廓参数 s） + 法向偏移 m */
  s: number
  offset: number
  /** 起止里程 */
  stationFrom: number
  stationTo: number
}

/** 分段（用于按段批量调整间排距/角度） */
export interface StationSegment {
  id: string
  name: string
  from: number
  to: number
}

/** 装配工程（可整体导入导出 / 存历史快照） */
export interface ProjectState {
  name: string
  centerline: Centerline
  profile: ProfileSpec
  contours: ContourLine[]
  specs: Spec[]
  pipelines: Pipeline[]
  segments: StationSegment[]
  components: SupportComponent[]
  /** 规则：角度允许范围 */
  angleLimit: [number, number]
  /** 规则：最小允许间距/排距 m */
  minSpacing: number
  /** 碰撞安全间隙 m（两构件表面最小净距） */
  collisionGap: number
  nextSeq: Record<ComponentKind, number>
}

/** 历史快照 */
export interface Snapshot {
  label: string
  state: ProjectState
  time: number
}

/** 冲突条目（碰撞检查结果） */
export interface ConflictEntry {
  a: string
  b: string
  kindA: ComponentKind
  kindB: ComponentKind
  point: Vec3
  distance: number
}
