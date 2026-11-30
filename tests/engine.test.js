// 引擎逻辑冒烟测试:node --experimental-vm-modules 直接跑 ESM
import {
  polygonArea, pointInPolygon, analyzeUnderbreak, densify,
  isOverbreakPoint, bbox,
} from '../src/engine/geometry.js'
import { MaskGrid } from '../src/engine/mask.js'
import { makeDesignOutline, makeMeasuredOutline, sceneBounds, SECTIONS } from '../src/engine/sampleData.js'

let pass = 0, fail = 0
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name} ${extra}`) }
}

console.log('1) 设计断面面积(直墙半圆拱理论值)')
const d = makeDesignOutline()
const wall = 1.6, r = 2.4
const theory = 4.8 * wall + Math.PI * r * r / 2
const got = polygonArea(d)
check(`面积 ${got.toFixed(3)} ≈ 理论 ${theory.toFixed(3)}`, Math.abs(got - theory) < 0.05)

console.log('2) 实测轮廓左帮超挖存在且约 0.3m')
const m = makeMeasuredOutline(1)
// 仅统计左帮壁点(排除 y=0 的底板角点)
const leftWall = m.filter(([x, y]) => x < -2.38 && y > 0.1)
const maxBulge = -Math.min(...leftWall.map(([x]) => x)) - 2.4
check(`最大外鼓 ${maxBulge.toFixed(3)}m 在 0.25~0.35m`, maxBulge > 0.25 && maxBulge < 0.35)

console.log('3) 超挖判定:左帮鼓包处为超挖点,轮廓内部点不是')
const overPt = [-2.4 - maxBulge * 0.9, 0.85]
check('鼓包点属超挖(实测内、设计外)', isOverbreakPoint(overPt, m, d))
check('中心点不是超挖', !isOverbreakPoint([0, 2], m, d))

console.log('4) 欠挖分析:右肩圈选能算出最大欠挖深度')
const region = bbox(d, 0).minX !== undefined
  ? [[0.6, 2.6], [2.5, 2.6], [2.5, 3.8], [0.6, 3.8]]
  : []
const ana = analyzeUnderbreak(region, d, m)
check(`采样点 ${ana.sampleCount} 个,最大欠挖 ${ana.maxDepth.toFixed(3)}m 在 0.1~0.2m`,
  ana.sampleCount > 0 && ana.maxDepth > 0.08 && ana.maxDepth < 0.22)
check('欠挖位置已给出', !!ana.location)

console.log('5) 栅格蒙版:笔刷只落超挖格,面积按格计')
const grid = new MaskGrid(sceneBounds())
const touched = []
const accept = (p) => isOverbreakPoint(p, m, d)
// 在左帮超挖鼓包沿帮壁上下涂(鼓包峰值在 y≈0.85)
for (let i = 0; i < 12; i++) {
  const y = 0.55 + i * 0.04
  grid.paintSegment([-2.5, y], [-2.62, y + 0.03], 0.12, accept, touched)
}
check(`涂中 ${touched.length} 格,面积 ${grid.area.toFixed(3)}m²`, touched.length > 40 && grid.area > 0.03,
  `实际 ${touched.length} 格 / ${grid.area.toFixed(3)}m²`)
// 中心非超挖区涂不上
const before = grid.count
grid.paintSegment([0, 1.5], [0, 2.5], 0.3, accept, [])
check('约束区外无法落笔', grid.count === before)

console.log('6) 整笔撤销:restore 恢复旧值')
grid.restore(touched)
check('撤销后格数归零', grid.count === 0)
grid.paintSegment([-2.55, 0.8], [-2.55, 0.95], 0.18, accept, touched)
const snap = grid.count
grid.restore(touched)
check('第二笔撤销也归零', grid.count === 0 && snap > 0)

console.log('7) 四个示例断面均闭合且点数一致(翻段对比)')
check(SECTIONS.every((s) => s.measuredOutline.length === d.length),
  `每段 ${d.length} 点 × ${SECTIONS.length} 段`)

console.log('8) 加密采样密度(模拟扫描点云,2.5cm 间距)')
const dense = densify(d, 0.025)
const perimeter = 4.8 + 1.6 * 2 + Math.PI * 2.4 // 底板+两墙+拱 ≈ 15.54m
const expectedPts = perimeter / 0.025
check(`加密后 ${dense.length} 点(理论约 ${Math.round(expectedPts)})`, dense.length > 550)

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
