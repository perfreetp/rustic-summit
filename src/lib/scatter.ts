// 撒播引擎：
//  - 自动层：按 (seed, ix, iz) 确定性生成，坡度阈值/坡位密度变化只重算未锁定单元
//  - 手刷层：paintMap 中的单元被锁定，独立于 seed 重生成，阈值改动不会冲掉
//  - 树实例位置与树高解耦（heightT 固定），改树种高度区间只换缩放不挪位置
import { HeightField } from './terrain';
import { hashCell, mulberry32, clamp, smoothstep, weightedPick } from './rng';
import type {
  PaintCell,
  ScatterParams,
  Species,
  TreeInstance,
  BandId,
} from './types';

/** 手刷层使用与 seed 无关的固定盐，保证换种子也不影响已圈区域 */
const PAINT_SALT_BASE = 0x5eed;

export class ScatterEngine {
  terrain: HeightField;
  params: ScatterParams;
  species: Species[];
  trees: TreeInstance[] = [];
  /** key = iz * nx + ix */
  paintMap = new Map<number, PaintCell>();

  constructor(terrain: HeightField, params: ScatterParams, species: Species[]) {
    this.terrain = terrain;
    this.params = params;
    this.species = species;
  }

  /**
   * 确定性实例 ID：由单元索引 + 单元内序号派生，
   * 全量重撒、增量笔刷重建都保持稳定且不重复。
   * 自动单元与手刷单元各占一段 ID 空间；每单元预留 64 个槽位
   * （cell=2m 时单元面积 4㎡，即便最高密度 + 密林刷也不会超过该上限）。
   */
  private treeId(ix: number, iz: number, order: number, painted: boolean): number {
    const cellIndex = iz * (this.terrain.nx - 1) + ix;
    const base = painted ? 1 << 28 : 0;
    return base + cellIndex * 64 + (order % 64) + 1;
  }

  /** 手刷密度系数：value -1..1 映射到约 0.43x .. 2.34x，过渡平滑 */
  static paintMultiplier(cell: PaintCell): number {
    return Math.exp(cell.value * cell.strength * 0.85);
  }

  private bandWeights(): number[][] {
    const rows: number[][] = [];
    for (let b = 0; b < 5; b++) {
      rows.push(
        this.species.map((s) => (s.enabled ? Math.max(0, s.bandWeight[b]) : 0)),
      );
    }
    return rows;
  }

  /** 坡度衰减：阈值内全密度，阈值以上随陡度线性降到陡坡系数 */
  private slopeFactor(slopeDeg: number): number {
    const { slopeThreshold, steepFactor } = this.params;
    const t = smoothstep(slopeThreshold, slopeThreshold + 30, slopeDeg);
    return 1 - (1 - clamp(steepFactor, 0, 1)) * t;
  }

  private cellLambda(
    ix: number,
    iz: number,
    weights: number[][],
    /** 锁定（手刷）单元与坡度阈值解耦：只保留坡位基础密度 × 手刷系数 */
    ignoreSlope = false,
  ): number {
    const t = this.terrain;
    const ci = t.idx(ix, iz);
    const band = t.band[ci] as BandId;
    const slope = t.slopeDeg[ci];
    const area = t.cell * t.cell;
    let lambda = (this.params.bandBaseDensity[band] / 100) * area;
    if (!ignoreSlope) lambda *= this.slopeFactor(slope);
    const painted = this.paintMap.get(ci);
    if (painted) lambda *= ScatterEngine.paintMultiplier(painted);
    // 该坡位没有启用树种则不出树
    const wsum = weights[band].reduce((a, b) => a + b, 0);
    if (wsum <= 0) lambda = 0;
    return lambda;
  }

  /**
   * 全量/增量重撒。
   * full=false（默认）：只重建自动单元，手刷锁定单元原样保留 ——
   * 调坡度阈值/坡位密度时下游已手刷的密林区不会被冲掉。
   */
  recompute(full = false): TreeInstance[] {
    if (full) this.paintMap.clear();
    const t = this.terrain;
    const weights = this.bandWeights();
    const ncx = t.nx - 1;
    const ncz = t.nz - 1;

    // 第一遍：只统计自动单元的期望总数，按 maxTrees 软上限整体缩放。
    // 锁定（手刷）单元不参与 cap，保证手刷密林区的棵数不受全局缩放/阈值改动影响。
    let expected = 0;
    const lambdas = new Float32Array(ncx * ncz);
    for (let iz = 0; iz < ncz; iz++) {
      for (let ix = 0; ix < ncx; ix++) {
        const ci = t.idx(ix, iz);
        if (!full && this.paintMap.has(ci)) {
          lambdas[iz * ncx + ix] = -1; // 标记：锁定单元，跳过自动重算
          continue;
        }
        const l = this.cellLambda(ix, iz, weights);
        lambdas[iz * ncx + ix] = l;
        expected += l;
      }
    }
    const cap = this.params.maxTrees > 0 ? this.params.maxTrees : Infinity;
    const capScale = expected > cap ? cap / expected : 1;

    const keptKeys = new Set<number>();
    if (!full) {
      for (const tr of this.trees) {
        if (this.paintMap.has(t.idx(tr.ix, tr.iz))) keptKeys.add(t.idx(tr.ix, tr.iz));
      }
    }

    const out: TreeInstance[] = [];
    for (let iz = 0; iz < ncz; iz++) {
      for (let ix = 0; ix < ncx; ix++) {
        const ci = t.idx(ix, iz);
        if (!full && this.paintMap.has(ci)) continue;
        const lambda = lambdas[iz * ncx + ix] * capScale;
        if (lambda <= 0) continue;
        out.push(...this.generateCell(ix, iz, lambda, weights, false));
      }
    }
    // 锁定单元独立重建：lambda 不乘 capScale、不吃坡度衰减，
    // 位置由固定盐派生（与 seed 无关），改坡度阈值不会冲掉手刷密林区
    for (const ci of keptKeys) {
      const ix = ci % t.nx;
      const iz = Math.floor(ci / t.nx);
      const lambda = this.cellLambda(ix, iz, weights, true);
      if (lambda > 0) out.push(...this.generateCell(ix, iz, lambda, weights, true));
    }

    this.trees = out;
    return out;
  }

  /** 增量重建指定单元（笔刷拖动时用，避免整坡重撒） */
  regenerateCells(cells: Iterable<number>): TreeInstance[] {
    const t = this.terrain;
    const weights = this.bandWeights();
    const set = new Set(cells);
    this.trees = this.trees.filter((tr) => !set.has(t.idx(tr.ix, tr.iz)));
    for (const ci of set) {
      const ix = ci % t.nx;
      const iz = Math.floor(ci / t.nx);
      if (ix >= t.nx - 1 || iz >= t.nz - 1) continue;
      // 手刷单元与坡度阈值解耦
      const lambda = this.cellLambda(ix, iz, weights, true);
      if (lambda <= 0) continue;
      this.trees.push(...this.generateCell(ix, iz, lambda, weights, true));
    }
    return this.trees;
  }

  private poissonCount(rand: () => number, lambda: number): number {
    // Knuth 泊松采样；lambda 较大时用正态近似
    if (lambda > 30) {
      const u = Math.max(1e-6, rand());
      const v = Math.max(1e-6, rand());
      const normal = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal));
    }
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= rand();
    } while (p > L);
    return k - 1;
  }

  /**
   * 生成单个网格单元内的树。
   * 沿等高线方向布置横向抖动，保证树行贴合等高线走向。
   * 自动单元用 seed 派生随机数（同 seed 完全一致）；锁定单元用固定盐。
   */
  private generateCell(
    ix: number,
    iz: number,
    lambda: number,
    weights: number[][],
    painted: boolean,
  ): TreeInstance[] {
    const t = this.terrain;
    const ci = t.idx(ix, iz);
    const band = t.band[ci] as BandId;
    const base = painted ? PAINT_SALT_BASE : this.params.seed;
    const rand = mulberry32(hashCell(base, ix, iz, 1));
    const count = this.poissonCount(rand, lambda);
    if (count <= 0) return [];

    const [tx, tz] = t.contourTangent(ix, iz);
    const nx = -tz;
    const nz = tx;
    const cx = (ix + 0.5) * t.cell;
    const cz = (iz + 0.5) * t.cell;
    const result: TreeInstance[] = [];

    for (let k = 0; k < count; k++) {
      // 沿等高线 / 垂直等高线两个方向的确定性抖动
      const along = (rand() - 0.5) * t.cell * 0.92;
      const across = (rand() - 0.5) * t.cell * 0.92;
      const x = clamp(cx + tx * along + nx * across, 0, t.width);
      const z = clamp(cz + tz * along + nz * across, 0, t.depth);
      const speciesIdx = weightedPick(weights[band], rand());
      if (speciesIdx < 0) continue;
      result.push({
        id: this.treeId(ix, iz, k, painted),
        speciesId: this.species[speciesIdx].id,
        x,
        z,
        y: t.heightAt(x, z),
        heightT: rand(),
        yaw: rand() * Math.PI * 2,
        ix,
        iz,
      });
    }
    return result;
  }

  /**
   * 笔刷涂抹。radius 为世界单位（米），边缘用 smoothstep 径向衰减。
   * 返回受影响单元，供调用方做增量重建与覆盖预览。
   */
  paintAt(
    worldX: number,
    worldZ: number,
    radius: number,
    strokeStrength: number,
    mode: 'dense' | 'sparse' | 'erase',
  ): Set<number> {
    const t = this.terrain;
    const touched = new Set<number>();
    const r = Math.max(t.cell, radius);
    const minIx = Math.max(0, Math.floor((worldX - r) / t.cell));
    const maxIx = Math.min(t.nx - 2, Math.ceil((worldX + r) / t.cell));
    const minIz = Math.max(0, Math.floor((worldZ - r) / t.cell));
    const maxIz = Math.min(t.nz - 2, Math.ceil((worldZ + r) / t.cell));

    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        const cx = (ix + 0.5) * t.cell;
        const cz = (iz + 0.5) * t.cell;
        const d = Math.hypot(cx - worldX, cz - worldZ);
        if (d > r) continue;
        // 边缘过渡：圆心 1 -> 边缘 0，smoothstep 保证不生硬
        const falloff = smoothstep(1, 0, d / r) * clamp(strokeStrength, 0.05, 1);
        const ci = t.idx(ix, iz);
        const existing = this.paintMap.get(ci);

        if (mode === 'erase') {
          if (!existing) continue;
          const s = existing.strength - falloff;
          if (s <= 0.02) this.paintMap.delete(ci);
          else this.paintMap.set(ci, { ...existing, strength: s });
          touched.add(ci);
          continue;
        }

        const sign = mode === 'dense' ? 1 : -1;
        if (!existing) {
          this.paintMap.set(ci, { value: sign, strength: clamp(falloff, 0, 1) });
        } else {
          const ns = clamp(existing.strength + falloff, 0, 1);
          // 同向涂抹强化，反向涂抹先抵消再翻转
          const nv =
            existing.value === sign
              ? sign
              : existing.value * existing.strength + sign * falloff > 0
                ? 1
                : -1;
          this.paintMap.set(ci, {
            value: Math.abs(nv) >= 1 ? sign : nv,
            strength: ns,
          });
        }
        touched.add(ci);
      }
    }
    return touched;
  }

  clearPaint(): Set<number> {
    const keys = new Set(this.paintMap.keys());
    this.paintMap.clear();
    return keys;
  }

  get lockedCellCount(): number {
    return this.paintMap.size;
  }

  /** 覆盖统计（占可撒播单元比例 + 分树种棵数） */
  stats() {
    const totalCells = (this.terrain.nx - 1) * (this.terrain.nz - 1);
    const perSpecies = new Map<string, number>();
    for (const tr of this.trees) {
      perSpecies.set(tr.speciesId, (perSpecies.get(tr.speciesId) ?? 0) + 1);
    }
    return {
      total: this.trees.length,
      lockedCells: this.paintMap.size,
      coverage: this.paintMap.size / totalCells,
      perSpecies: this.species.map((s) => ({
        id: s.id,
        name: s.name,
        count: perSpecies.get(s.id) ?? 0,
      })),
    };
  }
}
