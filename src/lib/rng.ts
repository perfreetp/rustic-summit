/**
 * 确定性随机数: 同一 (种子, 节点, 用途) 永远产生同一序列,
 * 保证同样的高差与参数每次生成同一套台阶和挡墙 (施工复现要求)。
 */

/** 字符串哈希 (FNV-1a 32bit) */
export function hashString(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** mulberry32 PRNG */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 为某节点的某用途取独立随机流, 互不干扰 */
export function nodeRng(seed: number, nodeId: string, use: string): () => number {
  return mulberry32(hashString(`${seed}|${nodeId}|${use}`))
}

/** [min,max) 均匀扰动 */
export function jitter(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min)
}
