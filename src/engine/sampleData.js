// 示例数据:直墙半圆拱巷道(工程坐标,米;原点=中心线与底板交点)
// 实测断面在左帮中部制造约 0.3m 连续超挖,右肩制造欠挖,贴合需求场景
import { bbox } from './geometry.js'

export const DESIGN = {
  width: 4.8,
  wallHeight: 1.6,
  archRadius: 2.4,
}

/** 设计断面轮廓:底板 -> 右帮 -> 拱 -> 左帮(闭合折线,不含重复首尾) */
export function makeDesignOutline() {
  const { width: w, wallHeight: h, archRadius: r } = DESIGN
  const wallSteps = 16 // 直墙加密采样,保证超挖鼓包等沿墙扰动有落点
  const pts = []
  pts.push([-w / 2, 0], [w / 2, 0])
  for (let i = 1; i <= wallSteps; i++) pts.push([w / 2, (h * i) / wallSteps])
  const archSteps = 24
  for (let i = 1; i <= archSteps; i++) {
    const theta = (i / archSteps) * Math.PI // 0 -> PI,从右拱脚到左拱脚
    pts.push([r * Math.cos(theta), h + r * Math.sin(theta)])
  }
  for (let i = wallSteps - 1; i >= 0; i--) pts.push([-w / 2, (h * i) / wallSteps])
  return pts
}

/**
 * 实测断面:在设计轮廓基础上施加扰动
 * @param {number} variant 段号(各段扰动略有差异,但左帮超挖位置连续)
 */
export function makeMeasuredOutline(variant = 0) {
  const base = makeDesignOutline()
  const drift = variant * 0.01 // 逐段轻微层位漂移
  return base.map(([x, y]) => {
    let nx = x + drift * 0.4
    let ny = y + drift * 0.2
    const leftSide = x < -DESIGN.width / 2 + 1e-6
    // 左帮中部超挖:高斯鼓包,峰值约 0.3m,各段连续存在
    if (leftSide && y > 0.25 && y < 1.45) {
      const g = Math.exp(-Math.pow((y - 0.85) / 0.28, 2))
      nx -= 0.3 * g + 0.02 * Math.sin(variant * 1.7)
    }
    // 左拱脚小超挖
    if (leftSide && y >= 1.45 && y < 2.0) {
      nx -= 0.08 * Math.exp(-Math.pow((y - 1.7) / 0.15, 2))
    }
    // 右肩欠挖:轮廓内收约 0.12~0.18m
    if (x > 0 && y > 2.6 && y < 3.6) {
      const g = Math.exp(-Math.pow((y - 3.1) / 0.3, 2))
      const inward = 0.15 * g
      const ang = Math.atan2(y - DESIGN.wallHeight, x)
      nx -= inward * Math.cos(ang)
      ny -= inward * Math.sin(ang)
    }
    // 顶板轻微起伏
    if (x > -1.2 && x < 1.2 && y > 3.4) {
      ny += 0.03 * Math.sin(x * 4 + variant)
    }
    return [nx, ny]
  })
}

/** 地质剖面:波浪状岩层分带(底图),含一条断层线 */
export function makeStrata() {
  const layers = [
    { name: '细砂岩', color: '#c8a165', topBase: 5.6, amp: 0.25, period: 7 },
    { name: '粉砂岩', color: '#b08968', topBase: 4.6, amp: 0.2, period: 6 },
    { name: '泥岩', color: '#8d99ae', topBase: 3.5, amp: 0.3, period: 8 },
    { name: '煤层', color: '#3d3a45', topBase: 2.6, amp: 0.15, period: 5 },
    { name: '砂质泥岩', color: '#9c8276', topBase: 1.4, amp: 0.22, period: 7.5 },
    { name: '底板灰岩', color: '#a8b5a0', topBase: -0.9, amp: 0.12, period: 9 },
  ]
  const xMin = -7, xMax = 7
  const xs = []
  for (let i = 0; i <= 40; i++) xs.push(xMin + ((xMax - xMin) * i) / 40)
  const bands = []
  for (let i = 0; i < layers.length; i++) {
    const L = layers[i]
    const bottom = i === 0 ? 6.6 : layers[i - 1].topBase
    const topPts = xs.map((x) => [
      x,
      L.topBase + L.amp * Math.sin((x / L.period) * Math.PI * 2 + i),
    ])
    const botPts = xs.map((x) => [
      x,
      bottom + L.amp * 0.6 * Math.sin((x / (L.period + 1)) * Math.PI * 2 + i + 1),
    ])
    bands.push({
      name: L.name,
      color: L.color,
      polygon: [...topPts, ...botPts.reverse()],
    })
  }
  // 断层:斜穿剖面的折线
  const fault = [
    [-3.8, 6.4],
    [-2.9, 4.8],
    [-2.2, 3.4],
    [-1.4, 1.8],
    [-0.8, -0.8],
  ]
  return { bands, fault }
}

/** 断面链(巷道分段),支持翻段对比连续超挖 */
export const SECTIONS = [
  { id: 'sec-1', chainage: 'K0+100', note: '初始段' },
  { id: 'sec-2', chainage: 'K0+120', note: '左帮连续超挖' },
  { id: 'sec-3', chainage: 'K0+150', note: '左帮连续超挖' },
  { id: 'sec-4', chainage: 'K0+180', note: '收敛段' },
].map((s, i) => ({
  ...s,
  designOutline: makeDesignOutline(),
  measuredOutline: makeMeasuredOutline(i),
}))

export function sceneBounds() {
  const b = bbox(makeDesignOutline())
  return {
    minX: Math.min(b.minX, -7) - 0.5,
    minY: Math.min(b.minY, -1.2) - 0.5,
    maxX: Math.max(b.maxX, 7) + 0.5,
    maxY: Math.max(b.maxY, 6.6) + 0.5,
  }
}
