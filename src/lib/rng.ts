// 确定性随机工具：所有撒播结果只依赖 (seed, ix, iz, 序号)，
// 同一组参数重撒结果逐棵一致，与遍历顺序无关。

/** 32 位整数混合哈希（Thomas Wang 风格），输出 uint32 */
export function hash32(x: number): number {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** 多分量哈希：把种子与网格坐标/序号混到同一 uint32 */
export function hashCell(seed: number, ix: number, iz: number, salt = 0): number {
  let h = seed | 0;
  h = Math.imul(h ^ hash32(ix + 101), 0x9e3779b1);
  h = Math.imul(h ^ hash32(iz + 7919), 0x85ebca77);
  h = Math.imul(h ^ hash32(salt + 17), 0xc2b2ae35);
  return hash32(h);
}

/** 确定性 PRNG 生成器（mulberry32），同一 state 序列完全一致 */
export function mulberry32(state: number): () => number {
  let a = state >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 按权重做确定性选择，rand 为该单元专属随机数 */
export function weightedPick(
  weights: number[],
  rand: number,
): number {
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  if (total <= 0) return -1;
  let r = rand * total;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i]);
    if (r <= 0) return i;
  }
  return weights.length - 1;
}
