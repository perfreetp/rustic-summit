/**
 * 导出产物校验: DXF 结构 / CSV 行 / JSON 工程往返 (node --experimental-strip-types)
 */
import { writeFileSync } from 'node:fs'
import { buildSampleData } from '../src/lib/sampleData.ts'
import { defaultParams, buildNodes, generateScheme } from '../src/lib/generator.ts'
import { baseDxfEntities, buildDimensionsCsv, buildDxf, buildProjectJson } from '../src/lib/exporter.ts'
import { roadEdges } from '../src/lib/geometry.ts'

let passed = 0
let failed = 0
const check = (name: string, cond: boolean, detail = '') => {
  if (cond) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    console.error(`  ✗ ${name} ${detail}`)
  }
}

const { roads, courtyards } = buildSampleData()
const params: Record<string, ReturnType<typeof defaultParams>> = {}
for (const n of buildNodes(roads, courtyards)) params[n.id] = defaultParams()
const locks = { 'N37-36': { w1: { x: 70.5, y: 8.2 } } }
const schemeA = generateScheme('A', '方案甲 · 全台阶', 'stair', 20260601, { roads, courtyards, params, locks })
const schemeB = generateScheme('B', '方案乙 · 斜坡+两级踏步', 'ramp', 20260601, { roads, courtyards, params, locks: {} })

// DXF
const base = baseDxfEntities(
  roads.map((r) => ({ name: r.name, centerline: r.centerline, edges: [roadEdges(r, 2).left, roadEdges(r, 2).right] })),
  courtyards.map((c) => ({ no: c.no, footprint: c.footprint }))
)
const dxf = buildDxf([schemeA, schemeB], base)
check('DXF 含 HEADER/ENTITIES/EOF 结构', dxf.includes('$ACADVER') && dxf.includes('ENTITIES') && dxf.trimEnd().endsWith('EOF'))
check('DXF 含两个方案的图层前缀', dxf.includes('1_STAIR') && dxf.includes('2_RAMP'))
check('DXF 含墙高标注 H', dxf.includes('H1.') && dxf.includes('[锁]'))
check('DXF 含道路与院落实体', dxf.includes('ROAD') && dxf.includes('COURTYARD'))
const linePairs = (dxf.match(/^LINE$/gm) || []).length
check('DXF 输出了 LINE 实体 (>80)', linePairs > 80, `lines=${linePairs}`)

// CSV
const csv = buildDimensionsCsv([schemeA, schemeB])
const rows = csv.replace(/^﻿/, '').split('\n')
check('CSV 表头正确', rows[0].startsWith('方案,节点,类型,台基高差m'))
check('CSV 行数 = 2 方案 × 5 节点 + 表头', rows.length === 11, `rows=${rows.length}`)
check('CSV 含斜坡方案行', rows.some((r) => r.includes('斜坡+踏步')))
check('CSV 含 37-36 节点与锁定数', rows.some((r) => r.includes('37-36') && r.endsWith('1')))

// JSON 工程往返
const project = buildProjectJson(
  20260601,
  roads,
  courtyards,
  params,
  [
    { id: 'A', name: schemeA.name, kind: 'stair', seed: 20260601, locks },
    { id: 'B', name: schemeB.name, kind: 'ramp', seed: 20260601, locks: {} }
  ]
)
const json = JSON.stringify(project)
const round = JSON.parse(json)
check('JSON 可解析且版本为 1', round.version === 1)
check('JSON 按方案分开保存锁, A 方案含 N37-36/w1', !!round.schemes[0].locks['N37-36']?.w1)
check('JSON 含共享节点参数', round.params['N37-36'].steps === 9)
const rebuiltA = generateScheme('A', round.schemes[0].name, 'stair', round.seed, {
  roads: round.roads,
  courtyards: round.courtyards,
  params: round.params,
  locks: round.schemes[0].locks
})
const sig = (s: ReturnType<typeof generateScheme>) =>
  s.nodes.map((n) => n.wall.verts.map((v) => `${v.p.x.toFixed(3)},${v.p.y.toFixed(3)}`).join('|')).join(';;')
check('导入工程后重生成轮廓逐点一致(可复现)', sig(rebuiltA) === sig(schemeA))
const rebuiltLock = rebuiltA.nodes.find((n) => n.id === 'N37-36')!.wall.verts.find((v) => v.id === 'w1')!
check('往返后手改锁定点坐标还原', rebuiltLock.locked && rebuiltLock.p.x === 70.5 && rebuiltLock.p.y === 8.2)

writeFileSync('test/_artifacts_dxf.txt', dxf)
writeFileSync('test/_artifacts_csv.txt', csv)
console.log(`\n结果: ${passed} 通过, ${failed} 失败`)
if (failed > 0) process.exit(1)
