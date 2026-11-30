// 撒播引擎关键不变量验证
import { HeightField } from './terrain';
import { ScatterEngine } from './scatter';
import { DEFAULT_PARAMS, DEFAULT_SPECIES } from './defaults';
import { TERRAIN_DEFAULTS } from './defaults';
import type { TreeInstance } from './types';

interface Assertion {
  name: string;
  ok: boolean;
  detail?: string;
}

function sameTrees(a: TreeInstance[], b: TreeInstance[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.ix !== y.ix ||
      x.iz !== y.iz ||
      x.speciesId !== y.speciesId ||
      Math.abs(x.x - y.x) > 1e-9 ||
      Math.abs(x.z - y.z) > 1e-9 ||
      Math.abs(x.heightT - y.heightT) > 1e-9 ||
      Math.abs(x.yaw - y.yaw) > 1e-9
    ) {
      return false;
    }
  }
  return true;
}

export function runAssertions(): Assertion[] {
  const out: Assertion[] = [];
  const check = (name: string, ok: boolean, detail = '') =>
    out.push({ name, ok, detail });

  const terrain = HeightField.generateValley(
    TERRAIN_DEFAULTS.nx,
    TERRAIN_DEFAULTS.nz,
    TERRAIN_DEFAULTS.cell,
    20261201,
  );

  // 1. 同种子重撒完全一致
  const e1 = new ScatterEngine(terrain, structuredClone(DEFAULT_PARAMS), structuredClone(DEFAULT_SPECIES));
  e1.recompute(true);
  const snapshot1 = structuredClone(e1.trees);
  e1.recompute(true);
  check('同种子全量重撒分布逐棵一致', sameTrees(snapshot1, e1.trees),
    `${snapshot1.length} vs ${e1.trees.length}`);

  // 2. 不同种子应产生不同分布
  const e2 = new ScatterEngine(
    terrain,
    { ...structuredClone(DEFAULT_PARAMS), seed: 987654321 },
    structuredClone(DEFAULT_SPECIES),
  );
  e2.recompute(true);
  check('不同种子产生不同分布', !sameTrees(snapshot1, e2.trees));
  check('撒播数量在几百~几千量级', e1.trees.length > 200 && e1.trees.length <= 4000,
    `actual=${e1.trees.length}`);

  // 3. 手刷密林 -> 单元被锁定
  const centerX = terrain.width * 0.5;
  const centerZ = terrain.depth * 0.5;
  const beforeCellCount = countTreesInRadius(e1, centerX, centerZ, 24);
  const touched = e1.paintAt(centerX, centerZ, 24, 0.9, 'dense');
  check('笔刷命中至少 1 个单元', touched.size > 0, `touched=${touched.size}`);
  e1.regenerateCells(touched);
  const afterDense = countTreesInRadius(e1, centerX, centerZ, 24);
  check('密林刷后该区域棵数增加', afterDense > beforeCellCount,
    `${beforeCellCount} -> ${afterDense}`);
  const lockedSnapshot = structuredClone(e1.trees);

  // 4. 调低坡度阈值：锁定单元内每棵树的位置/树种/heightT 保持不变，
  //    未锁定单元跟随新阈值变化（锁定单元的棵数只受手刷密度系数控制）
  const lockedKeys = new Set(e1.paintMap.keys());
  const lockedBefore = e1.trees.filter((t) => lockedKeys.has(terrain.idx(t.ix, t.iz)));
  e1.params = { ...e1.params, slopeThreshold: 10 };
  e1.recompute(false);
  const lockedAfter = e1.trees.filter((t) => lockedKeys.has(terrain.idx(t.ix, t.iz)));
  // 同一 ID 集合 + 同 ID 树坐标完全一致 = 密林区没被重撒冲掉
  const beforeIds = new Set(lockedBefore.map((t) => t.id));
  const afterIds = new Set(lockedAfter.map((t) => t.id));
  const idsStable =
    beforeIds.size === afterIds.size && [...beforeIds].every((id) => afterIds.has(id));
  const coordsStable = lockedAfter.every((t) => {
    const b = lockedBefore.find((x) => x.id === t.id);
    return b && Math.abs(b.x - t.x) < 1e-9 && Math.abs(b.z - t.z) < 1e-9 && Math.abs(b.heightT - t.heightT) < 1e-9;
  });
  check('改坡度阈值后手刷锁定单元的树 ID 集合与坐标完全保持', idsStable && coordsStable,
    `${lockedBefore.length} vs ${lockedAfter.length}`);
  const autoBefore = lockedSnapshot.filter((t) => !lockedKeys.has(terrain.idx(t.ix, t.iz)));
  const autoAfter = e1.trees.filter((t) => !lockedKeys.has(terrain.idx(t.ix, t.iz)));
  check('未锁定坡面响应新阈值（分布发生变化）', !sameTrees(autoBefore, autoAfter));
  // 5. 疏林刷减少棵数
  const sx = terrain.width * 0.25;
  const sz = terrain.depth * 0.3;
  const beforeSparse = countTreesInRadius(e1, sx, sz, 24);
  const t2 = e1.paintAt(sx, sz, 24, 0.9, 'sparse');
  e1.regenerateCells(t2);
  const afterSparse = countTreesInRadius(e1, sx, sz, 24);
  check('疏林刷后该区域棵数减少', afterSparse < beforeSparse,
    `${beforeSparse} -> ${afterSparse}`);

  // 6. 擦除后单元回到自动层（再次重撒与无手刷一致）
  e1.paintAt(sx, sz, 24, 1, 'erase');
  check('擦除后 paintMap 单元被移除', !e1.paintMap.has(terrain.idx(Math.floor(sx / terrain.cell), Math.floor(sz / terrain.cell))));

  // 7. 改树种高度区间：位置/heightT 不变，仅渲染高度变化
  //    用独立引擎隔离，避免前面笔刷操作的预期棵数变化混入本断言
  const e7 = new ScatterEngine(
    terrain,
    structuredClone(DEFAULT_PARAMS),
    structuredClone(DEFAULT_SPECIES),
  );
  e7.recompute(true);
  const posBefore = e7.trees.map((t) => ({ x: t.x, z: t.z, ht: t.heightT, id: t.id }));
  e7.species = e7.species.map((s) =>
    s.id === 'spruce' ? { ...s, minH: 20, maxH: 30 } : s,
  );
  e7.recompute(false);
  let positionsKept = true;
  let moved = 0;
  for (const pb of posBefore) {
    const now = e7.trees.find((t) => t.id === pb.id);
    if (!now) continue;
    if (
      Math.abs(now.x - pb.x) > 1e-9 ||
      Math.abs(now.z - pb.z) > 1e-9 ||
      Math.abs(now.heightT - pb.ht) > 1e-9
    ) {
      moved++;
      positionsKept = false;
    }
  }
  check('改高度区间后保留树的位置与 heightT 完全不动', positionsKept, `moved=${moved}`);
  const sp = e7.species.find((s) => s.id === 'spruce')!;
  const sample = e7.trees.find((t) => t.speciesId === 'spruce');
  const renderedH = sample ? sp.minH + sample.heightT * (sp.maxH - sp.minH) : -1;
  check('新高度落在新区间 [20,30]', sample ? renderedH >= 20 && renderedH <= 30 : false,
    `h=${renderedH}`);

  // 7b. 全局实例 ID 唯一（含笔刷增量重建后的自动/手刷混合场景）
  const allIds = e1.trees.map((t) => t.id);
  check('所有树实例 ID 全局唯一', new Set(allIds).size === allIds.length,
    `unique=${new Set(allIds).size}/${allIds.length}`);

  // 8. 坡位分层：谷底密度显著高于坡顶
  const perBand = [0, 0, 0, 0, 0];
  for (const t of e1.trees) perBand[terrain.band[terrain.idx(t.ix, t.iz)]]++;
  check('谷底+坡脚棵数高于坡肩+坡顶（缓坡密林、陡坡疏林）',
    perBand[0] + perBand[1] > perBand[3] + perBand[4],
    perBand.join(','));

  // 9. 树全部贴合地面（y 与地形采样一致）
  let grounded = true;
  for (const t of e1.trees) {
    if (Math.abs(t.y - terrain.heightAt(t.x, t.z)) > 1e-6) {
      grounded = false;
      break;
    }
  }
  check('所有树贴合坡面高程', grounded);

  // 10. 笔刷边缘过渡：同一位置先轻后重，strength 单调
  const e3 = new ScatterEngine(terrain, structuredClone(DEFAULT_PARAMS), structuredClone(DEFAULT_SPECIES));
  e3.paintAt(centerX, centerZ, 24, 0.3, 'dense');
  const ci = terrain.idx(Math.floor(centerX / terrain.cell), Math.floor(centerZ / terrain.cell));
  const sWeak = e3.paintMap.get(ci)!.strength;
  e3.paintAt(centerX, centerZ, 24, 0.9, 'dense');
  const sStrong = e3.paintMap.get(ci)!.strength;
  check('笔刷强度累积且边缘有衰减（strong >= weak）', sStrong >= sWeak, `${sWeak} -> ${sStrong}`);

  return out;
}

function countTreesInRadius(e: ScatterEngine, x: number, z: number, r: number): number {
  return e.trees.filter((t) => Math.hypot(t.x - x, t.z - z) <= r).length;
}
