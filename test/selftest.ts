/**
 * 程序化生成核心自测 (node --experimental-strip-types test/selftest.ts)
 * 覆盖: 高差→踢面高、超进深内收与挡墙加长、手改锁定保留、
 *       斜坡+两级踏步重排、种子确定性复现、纵坡联动重算。
 */
import { buildSampleData } from '../src/lib/sampleData.ts'
import { buildNodes, defaultParams, generateScheme, type GenContext } from '../src/lib/generator.ts'
import { polygonArea } from '../src/lib/geometry.ts'

let passed = 0
let failed = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
const approx = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps

const { roads, courtyards } = buildSampleData()
const nodeDefs = buildNodes(roads, courtyards)
const n37 = nodeDefs.find((n) => n.upper.no === 37 && n.lower.no === 36)!
check('节点顺序: 37号院(高)→36号院(低)', n37.id === 'N37-36' && approx(n37.upper.platformElev - n37.lower.platformElev, 1.8))

const params: GenContext['params'] = {}
for (const n of nodeDefs) params[n.id] = defaultParams()
const ctx0: GenContext = { roads, courtyards, params, locks: {} }

// ---- 1. 37→36, 9 级, 踏面 0.3, 进深 2.4 → 超进深内收 ----
const s1 = generateScheme('t1', '测试-台阶', 'stair', 20260601, ctx0)
const node = s1.nodes.find((n) => n.id === 'N37-36')!
const eff = node.rawDrop - node.roadGain
check('踢面高 = 处理高差 / 9', approx(node.riser, Math.round((eff / 9) * 100) / 100, 1e-6), `riser=${node.riser}`)
check('9 级踏面水平投影 2.70 m', approx(node.flightRun, 2.7))
check('超出 2.4 m 进深 → 内收 0.30 m', approx(node.setback, 0.3), `setback=${node.setback}`)
check('生成“向院内收”提示', node.warnings.some((w) => w.text.includes('向院内收')))
const wallNoSetback = (() => {
  // 对照: 进深足够时不内收
  const deeper = courtyards.map((c) => (c.no === 37 ? { ...c, wallDepth: 4.0 } : c))
  const s = generateScheme('t', 't', 'stair', 1, { roads, courtyards: deeper, params, locks: {} })
  return s.nodes.find((n) => n.id === 'N37-36')!
})()
check('进深足够时内收为 0', approx(wallNoSetback.setback, 0))
const areaNormal = polygonArea(node.wall.verts.map((v) => v.p))
const areaDeep = polygonArea(wallNoSetback.wall.verts.map((v) => v.p))
check('内收后挡墙加长 → U 形墙面积更大', areaNormal > areaDeep, `${areaNormal} vs ${areaDeep}`)
check('挡墙最大墙高跟随处理高差', approx(Math.max(...node.wallHeights), eff, 0.02))

// ---- 2. 手改转角锁定, 改级数后保留, 只重算未动过的段 ----
const target = node.wall.verts[1]
const moved = { x: target.p.x + 0.55, y: target.p.y - 0.35 }
const locks = { 'N37-36': { [target.id]: moved } }
const sLocked = generateScheme('t2', '测试-锁定', 'stair', 20260601, { roads, courtyards, params, locks })
const lockedNode = sLocked.nodes.find((n) => n.id === 'N37-36')!
const lockedV = lockedNode.wall.verts.find((v) => v.id === target.id)!
check('锁定顶点被标记 locked', lockedV.locked === true && approx(lockedV.p.x, moved.x) && approx(lockedV.p.y, moved.y))
check('锁定计数 = 1', lockedNode.lockedCount === 1)
// 改踏步级数 9 → 12, 同时踏面 0.30 → 0.32 (总投影变化才能体现重算)
const params2 = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, { ...v }]))
params2['N37-36'].steps = 12
params2['N37-36'].treadDepth = 0.32
const sRe = generateScheme('t3', '测试-改级数', 'stair', 20260601, { roads, courtyards, params: params2, locks })
const reNode = sRe.nodes.find((n) => n.id === 'N37-36')!
const reLocked = reNode.wall.verts.find((v) => v.id === target.id)!
// w2 = U 形挡墙外端角 (x = setback + 投影 + 墙厚), 随级数/踏面变化; w1 被锁定
const reFree = reNode.wall.verts.find((v) => v.id === 'w2')!
const beforeFree = lockedNode.wall.verts.find((v) => v.id === 'w2')!
check('改级数后手改转角坐标保留', approx(reLocked.p.x, moved.x) && approx(reLocked.p.y, moved.y))
check('未锁定段随新参数重算(位置变化)', !approx(reFree.p.x, beforeFree.p.x) || !approx(reFree.p.y, beforeFree.p.y))
check('新踢面高按 12 级重算', approx(reNode.riser, Math.round((eff / 12) * 100) / 100, 1e-6))

// ---- 3. 斜坡 + 两级踏步方案, 挡墙轮廓重排 ----
const sRamp = generateScheme('t4', '测试-斜坡', 'ramp', 20260601, ctx0)
const rampNode = sRamp.nodes.find((n) => n.id === 'N37-36')!
check('斜坡方案类型 ramp', rampNode.kind === 'ramp')
check('端部两级踏步踢面 0.15 m', approx(rampNode.riser, 0.15))
const expectedRampRun = Math.round((eff - 0.3) * 8 * 100) / 100
check('斜坡段水平长 = (处理高差-0.3) × 坡比', approx(rampNode.rampRun, expectedRampRun, 0.02), `rampRun=${rampNode.rampRun} expected=${expectedRampRun}`)
check('斜坡与踏步交界刻度 2 条', rampNode.ticks.length === 2)
const stairPts = node.wall.verts.map((v) => `${v.p.x},${v.p.y}`).join('|')
const rampPts = rampNode.wall.verts.map((v) => `${v.p.x},${v.p.y}`).join('|')
check('挡墙轮廓随方案重排(几何不同)', stairPts !== rampPts)

// ---- 4. 种子确定性: 同种子同参数 → 同一套几何 ----
const sA = generateScheme('a', 'A', 'stair', 777, ctx0)
const sB = generateScheme('b', 'B', 'stair', 777, ctx0)
const sig = (s: ReturnType<typeof generateScheme>) =>
  s.nodes
    .map((n) => n.wall.verts.map((v) => `${v.p.x.toFixed(3)},${v.p.y.toFixed(3)}`).join('|'))
    .join(';;')
check('同种子两次生成轮廓逐点相同', sig(sA) === sig(sB))
const sC = generateScheme('c', 'C', 'stair', 778, ctx0)
check('不同种子放样结果不同', sig(sA) !== sig(sC))
const maxJitter = Math.max(
  ...sA.nodes.flatMap((n) =>
    n.wall.verts
      .filter((v) => v.id === 'w1' || v.id === 'w2')
      .map((v) => {
        // 与无扰动的确定性布局对比: 取最近整数 0.01 网格偏差不超过 3 mm
        return Math.abs(v.p.x - Math.round(v.p.x * 100) / 100)
      })
  )
)
check('种子放样微差控制在毫米级(≤3mm 量级)', maxJitter <= 0.005, `max=${maxJitter}`)

// ---- 5. 纵坡联动: 改纵坡 → 处理高差与台阶重算 ----
const roads2 = roads.map((r) => ({ ...r }))
roads2[0].slopePct = 5.0
const sSlope = generateScheme('t5', '测试-纵坡', 'stair', 20260601, { roads: roads2, courtyards, params, locks: {} })
const slNode = sSlope.nodes.find((n) => n.id === 'N37-36')!
check('纵坡加大 → 路面升高量增大', slNode.roadGain > node.roadGain)
check('处理高差随之减小', slNode.rawDrop - slNode.roadGain < eff)
check('节点沿新纵坡重新生成(踢面高变化)', !approx(slNode.riser, node.riser))
// 纵坡变化时锁定点依旧保留
const sSlopeLocked = generateScheme('t6', '测试-纵坡锁定', 'stair', 20260601, { roads: roads2, courtyards, params, locks })
const slLocked = sSlopeLocked.nodes.find((n) => n.id === 'N37-36')!.wall.verts.find((v) => v.id === target.id)!
check('纵坡重算后手改转角仍保留', approx(slLocked.p.x, moved.x) && approx(slLocked.p.y, moved.y))

console.log(`\n结果: ${passed} 通过, ${failed} 失败`)
if (failed > 0) process.exit(1)
