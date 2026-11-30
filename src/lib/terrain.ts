// 地形高程场：生成/导入谷底谷坡高程，派生坡度、坡位分层与等高线。
import { hash32, clamp, lerp, smoothstep } from './rng';
import type { BandId } from './types';

export interface ContourSegment {
  x1: number;
  z1: number;
  y1: number;
  x2: number;
  z2: number;
  y2: number;
}

/** 基于整数晶格的确定性值噪声（同一 seed 完全可复现） */
function valueNoise2d(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const lattice = (a: number, b: number) =>
    hash32(Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(seed, 1442695041)) /
    4294967296;
  const v00 = lattice(ix, iz);
  const v10 = lattice(ix + 1, iz);
  const v01 = lattice(ix, iz + 1);
  const v11 = lattice(ix + 1, iz + 1);
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(v00, v10, sx), lerp(v01, v11, sx), sz);
}

function fbm(x: number, z: number, seed: number, octaves = 4): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2d(x * freq, z * freq, seed + o * 1013);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm; // 0..1
}

export class HeightField {
  readonly nx: number;
  readonly nz: number;
  /** 网格间距（米） */
  readonly cell: number;
  readonly width: number;
  readonly depth: number;
  readonly heights: Float32Array;
  readonly slopeDeg: Float32Array;
  readonly band: Uint8Array;
  readonly bandCutoffs: number[];
  readonly minHeight: number;
  readonly maxHeight: number;

  private constructor(
    nx: number,
    nz: number,
    cell: number,
    heights: Float32Array,
  ) {
    this.nx = nx;
    this.nz = nz;
    this.cell = cell;
    this.width = (nx - 1) * cell;
    this.depth = (nz - 1) * cell;
    this.heights = heights;

    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < heights.length; i++) {
      if (heights[i] < min) min = heights[i];
      if (heights[i] > max) max = heights[i];
    }
    this.minHeight = min;
    this.maxHeight = max;

    this.slopeDeg = new Float32Array(nx * nz);
    this.computeSlopes();
    this.bandCutoffs = [];
    this.band = new Uint8Array(nx * nz);
    this.computeBands();
  }

  static fromHeights(nx: number, nz: number, cell: number, heights: Float32Array) {
    return new HeightField(nx, nz, cell, heights);
  }

  /** 程序化生成一条蜿蜒谷底 + 两侧抬升谷坡的高程场 */
  static generateValley(nx = 121, nz = 121, cell = 2, seed = 20261201): HeightField {
    const heights = new Float32Array(nx * nz);
    const width = (nx - 1) * cell;
    const depth = (nz - 1) * cell;
    const phase = (seed % 1000) / 1000 * Math.PI * 2;

    for (let iz = 0; iz < nz; iz++) {
      const z = iz * cell;
      // 谷底中心线沿纵深蜿蜒
      const centerX =
        width * 0.5 +
        Math.sin((z / depth) * Math.PI * 2.2 + phase) * width * 0.13 +
        Math.sin((z / depth) * Math.PI * 5.1 + phase * 1.7) * width * 0.03;
      // 谷底平底宽度也有收放
      const floorHalf =
        width * (0.085 + 0.025 * Math.sin((z / depth) * Math.PI * 3 + 1.3));

      for (let ix = 0; ix < nx; ix++) {
        const x = ix * cell;
        const dist = Math.abs(x - centerX);
        const d = Math.max(0, dist - floorHalf);

        // 纵向比降：谷底下游低、上游高
        const longitudinal = (0.5 - z / depth) * 7.0;
        // 谷底起伏噪声
        const floorNoise = (fbm(x * 0.045, z * 0.045, seed) - 0.5) * 2.4;
        // 谷坡抬升（幂函数 -> 坡脚缓、坡肩陡），叠加坡面噪声制造起伏
        const wallRise = 26 * Math.pow(d / (width * 0.42), 1.28);
        const slopeNoise =
          (fbm(x * 0.028 + 90, z * 0.028 - 40, seed ^ 0x9e37) - 0.5) *
          (2.2 + 5.2 * smoothstep(0, width * 0.42, d));

        heights[iz * nx + ix] =
          2 + longitudinal + floorNoise + wallRise + slopeNoise;
      }
    }
    return new HeightField(nx, nz, cell, heights);
  }

  idx(ix: number, iz: number) {
    return iz * this.nx + ix;
  }

  private computeSlopes() {
    const { nx, nz, cell, heights, slopeDeg } = this;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const xl = heights[this.idx(Math.max(0, ix - 1), iz)];
        const xr = heights[this.idx(Math.min(nx - 1, ix + 1), iz)];
        const zu = heights[this.idx(ix, Math.max(0, iz - 1))];
        const zd = heights[this.idx(ix, Math.min(nz - 1, iz + 1))];
        const dx = (xr - xl) / (2 * cell);
        const dz = (zd - zu) / (2 * cell);
        slopeDeg[this.idx(ix, iz)] = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
      }
    }
  }

  /** 按高程分位数划分五个坡位：谷底/坡脚/坡腰/坡肩/坡顶 */
  private computeBands() {
    const sorted = Array.from(this.heights).sort((a, b) => a - b);
    const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
    // 分位切点：谷底约 12%，坡脚约 20%，坡腰约 28%，坡肩约 25%，坡顶约 15%
    this.bandCutoffs.splice(
      0,
      this.bandCutoffs.length,
      q(0.12),
      q(0.32),
      q(0.6),
      q(0.85),
    );
    for (let i = 0; i < this.heights.length; i++) {
      const h = this.heights[i];
      let b: BandId = 4;
      if (h <= this.bandCutoffs[0]) b = 0;
      else if (h <= this.bandCutoffs[1]) b = 1;
      else if (h <= this.bandCutoffs[2]) b = 2;
      else if (h <= this.bandCutoffs[3]) b = 3;
      this.band[i] = b;
    }
  }

  /** 双线性采样世界坐标处高程 */
  heightAt(x: number, z: number): number {
    const fx = clamp(x / this.cell, 0, this.nx - 1.001);
    const fz = clamp(z / this.cell, 0, this.nz - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const h00 = this.heights[this.idx(ix, iz)];
    const h10 = this.heights[this.idx(ix + 1, iz)];
    const h01 = this.heights[this.idx(ix, iz + 1)];
    const h11 = this.heights[this.idx(ix + 1, iz + 1)];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }

  /** 等高线切线方向（与梯度垂直），用于沿等高线撒播时的横向抖动 */
  contourTangent(ix: number, iz: number): [number, number] {
    const { nx, nz, cell, heights } = this;
    const xl = heights[this.idx(Math.max(0, ix - 1), iz)];
    const xr = heights[this.idx(Math.min(nx - 1, ix + 1), iz)];
    const zu = heights[this.idx(ix, Math.max(0, iz - 1))];
    const zd = heights[this.idx(ix, Math.min(nz - 1, iz + 1))];
    const gx = (xr - xl) / (2 * cell);
    const gz = (zd - zu) / (2 * cell);
    const len = Math.hypot(gx, gz) || 1;
    return [-gz / len, gx / len];
  }

  /** Marching Squares 提取等高线线段（渲染为 LineSegments） */
  contours(interval: number): ContourSegment[] {
    const segs: ContourSegment[] = [];
    const { nx, nz, cell, heights } = this;
    const start = Math.ceil(this.minHeight / interval) * interval;

    // case -> 边对（边: 0=下 1=右 2=上 3=左）
    const TABLE: number[][][] = [
      [],
      [[0, 3]],
      [[0, 1]],
      [[1, 3]],
      [[1, 2]],
      [[0, 1], [2, 3]],
      [[0, 2]],
      [[2, 3]],
      [[2, 3]],
      [[0, 2]],
      [[0, 3], [1, 2]],
      [[1, 2]],
      [[1, 3]],
      [[0, 1]],
      [[0, 3]],
      [],
    ];

    for (let level = start; level < this.maxHeight; level += interval) {
      for (let iz = 0; iz < nz - 1; iz++) {
        for (let ix = 0; ix < nx - 1; ix++) {
          const h00 = heights[this.idx(ix, iz)];
          const h10 = heights[this.idx(ix + 1, iz)];
          const h11 = heights[this.idx(ix + 1, iz + 1)];
          const h01 = heights[this.idx(ix, iz + 1)];
          let code = 0;
          if (h00 > level) code |= 1;
          if (h10 > level) code |= 2;
          if (h11 > level) code |= 4;
          if (h01 > level) code |= 8;
          const pairs = TABLE[code];
          if (!pairs.length) continue;

          const corner = [
            [ix * cell, iz * cell, h00],
            [(ix + 1) * cell, iz * cell, h10],
            [(ix + 1) * cell, (iz + 1) * cell, h11],
            [ix * cell, (iz + 1) * cell, h01],
          ];
          // 边两端角点索引
          const EDGE: Array<[number, number]> = [
            [0, 1],
            [1, 2],
            [3, 2],
            [0, 3],
          ];
          const edgePoint = (edge: number) => {
            const [a, b] = EDGE[edge];
            const t = clamp((level - corner[a][2]) / (corner[b][2] - corner[a][2]), 0, 1);
            return [
              lerp(corner[a][0], corner[b][0], t),
              level + 0.12, // 轻微抬升避免与地形 z-fight
              lerp(corner[a][1], corner[b][1], t),
            ];
          };

          for (const [e1, e2] of pairs) {
            const p1 = edgePoint(e1);
            const p2 = edgePoint(e2);
            segs.push({
              x1: p1[0], y1: p1[1], z1: p1[2],
              x2: p2[0], y2: p2[1], z2: p2[2],
            });
          }
        }
      }
    }
    return segs;
  }
}
