// 全局类型定义

export type BandId = 0 | 1 | 2 | 3 | 4;

export const BAND_NAMES = ['谷底', '坡脚', '坡腰', '坡肩', '坡顶'];

/** 树种参考 */
export interface Species {
  id: string;
  name: string;
  /** 高度区间（米），树实例在该区间内确定性取值 */
  minH: number;
  maxH: number;
  /** 坡位偏好权重，依次对应 谷底/坡脚/坡腰/坡肩/坡顶 */
  bandWeight: [number, number, number, number, number];
  /** 冠形：针叶 / 阔叶 */
  form: 'conifer' | 'broadleaf';
  /** 树冠颜色（hex） */
  color: string;
  enabled: boolean;
}

/** 单个植被实例（位置与树高解耦：heightT 固定在 [0,1]） */
export interface TreeInstance {
  id: number;
  speciesId: string;
  x: number;
  z: number;
  y: number;
  /** 0..1，树高 = minH + heightT * (maxH - minH)，改高度区间只换缩放不挪位置 */
  heightT: number;
  /** 确定性偏航角（弧度） */
  yaw: number;
  /** 所在网格单元 */
  ix: number;
  iz: number;
}

export type BrushMode = 'dense' | 'sparse' | 'erase';

/** 手刷覆盖单元：locked=true 的单元不参与自动重撒 */
export interface PaintCell {
  /** -1（最疏）.. 1（最密），erase 后单元移除 */
  value: number;
  /** 覆盖强度 0..1，笔刷边缘通过径向衰减累积，保证过渡不生硬 */
  strength: number;
}

export interface ScatterParams {
  seed: number;
  /** 坡度阈值（度）：越陡密度越低，超过该角度按陡度衰减到陡坡系数 */
  slopeThreshold: number;
  /** 陡坡最低密度系数 0..1 */
  steepFactor: number;
  /** 各坡位基础密度（棵/100㎡） */
  bandBaseDensity: [number, number, number, number, number];
  /** 目标总棵数软上限，0 表示不限 */
  maxTrees: number;
}

export interface CameraShot {
  name: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface ExportPayload {
  formatVersion: 1;
  exportedAt: string;
  terrain: {
    width: number;
    depth: number;
    nx: number;
    nz: number;
    cell: number;
    heights: number[];
    contourInterval: number;
  };
  scatter: ScatterParams;
  /** 手刷覆盖层：key = iz*nx+ix */
  paintMap: Record<string, PaintCell>;
  species: Species[];
  /** 每镜（相机书签）对应的密度参数快照 */
  shots: Array<{
    name: string;
    camera: CameraShot;
    densityParams: {
      slopeThreshold: number;
      steepFactor: number;
      bandBaseDensity: number[];
    };
    treeCount: number;
  }>;
  trees: Array<{
    speciesId: string;
    x: number;
    y: number;
    z: number;
    height: number;
    yaw: number;
    band: number;
    slopeDeg: number;
  }>;
}
