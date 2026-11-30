/* 领域逻辑冒烟测试：node --import tsx scripts/smoke.ts */
import { useProjectStore } from '../src/domain/store'
import { nextId } from '../src/domain/rules'
import { CenterlinePath, profileAt, sampleProfile } from '../src/geometry/profile'
import { segmentSegmentDistance } from '../src/geometry/vector'
import { rodGeom, buildGeoms } from '../src/geometry/component'
import { createDefaultProject } from '../src/domain/defaults'
import { pipeCode } from '../src/domain/rules'

let passed = 0
let failed = 0
function check(name: string, cond: boolean, extra = '') {
  if (cond) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    console.error(`  ✗ ${name} ${extra}`)
  }
}

// ---------- 几何 ----------
console.log('[几何] 断面轮廓与中心线')
const proj = createDefaultProject()
const samples = sampleProfile(proj.profile, 128)
check('轮廓采样点数=129', samples.length === 129)
check('轮廓 s=0 在左墙脚附近(y<0,z≈0)', samples[0].y < -2 && Math.abs(samples[0].z) < 0.01)
check('拱顶外法线向上', Math.abs(profileAt(proj.profile, 0.5).normal[2] - 1) < 0.02)
const path = new CenterlinePath(proj.centerline.points)
check('中心线总长≈60m', Math.abs(path.totalLength - 60) < 0.5, `实际 ${path.totalLength}`)
const f0 = path.frameAt(0)
const f30 = path.frameAt(30)
check('里程坐标架正交', Math.abs(f0.axis[0] * f0.side[0] + f0.axis[1] * f0.side[1] + f0.axis[2] * f0.side[2]) < 1e-9)
check('里程30在中段', f30.origin[0] > 10 && f30.origin[0] < 40)
const d = segmentSegmentDistance([0, 0, 0], [10, 0, 0], [5, 1, 0], [5, 2, 0])
check('线段距离算法', Math.abs(d.distance - 1) < 1e-9)

// ---------- 排布与校验（走 store，含历史） ----------
console.log('[装配] 批量布置')
const store = useProjectStore()
const s = store.store
store.addRods({
  kind: 'bolt', specId: 'spec-bolt-20', batchId: nextId('b'),
  stationFrom: 0, stationTo: 60, rowSpacing: 1, spacing: 0.8, angleDeg: 0, layout: 'rectangular'
})
const bolts = s.project.components.filter((c) => c.kind === 'bolt')
check('矩形布置生成多排锚杆', bolts.length > 50, `实际 ${bolts.length}`)
const row0 = bolts.filter((b) => b.station === 0).sort((a, b) => a.s - b.s)
check('每排≥5根', row0.length >= 5)
check('同排 s 单调递增', row0.every((b, i) => i === 0 || b.s > row0[i - 1].s))
const h1 = store.history().length
check('布置产生历史快照', h1 === 1)

store.addRods({
  kind: 'cable', specId: 'spec-cable-178', batchId: nextId('b'),
  stationFrom: 2, stationTo: 58, rowSpacing: 2, spacing: 1.6, angleDeg: 5, layout: 'plum'
})
const cables = s.project.components.filter((c) => c.kind === 'cable')
check('锚索按梅花形生成', cables.length > 20)
const cableRows = [...new Set(cables.map((c) => c.station))].sort((a, b) => a - b)
const cRowA = cables.filter((c) => c.station === cableRows[0]).map((c) => c.s)
const cRowB = cables.filter((c) => c.station === cableRows[1]).map((c) => c.s)
check('梅花形相邻排 s 错开', Math.abs(cRowA[0] - cRowB[0]) > 1e-4)

store.addArches('spec-arch-u29', 1.5, 0, 60, nextId('b'))
const arches = s.project.components.filter((c) => c.kind === 'arch')
check('钢棚按棚距排开', arches.length >= 40 && arches.every((a, i) => i === 0 || a.station - arches[i - 1].station === 1.5))

store.addMesh('spec-mesh-rebar', 2, 0, 60, nextId('b'))
const meshes = s.project.components.filter((c) => c.kind === 'mesh')
check('金属网逐片铺满', meshes.length === 30)

console.log('[校验] 角度/间距/碰撞')
check('初始状态无角度违规', !s.project.components.some((c) => c.issues.some((i) => i.type === 'angle')))
// 制造角度超限
const target = bolts[0]
store.updateComponent(target.id, { angleDeg: 30 })
check('角度超限变红(有angle issue)', s.project.components.find((c) => c.id === target.id)!.issues.some((i) => i.type === 'angle'))
// 撤销后恢复
store.undo()
check('撤销后角度恢复且违规消失', !s.project.components.find((c) => c.id === target.id)!.issues.some((i) => i.type === 'angle'))
store.redo()
check('重做后角度超限再次出现', s.project.components.find((c) => c.id === target.id)!.issues.some((i) => i.type === 'angle'))
store.undo() // 还原

// 间距规则收紧 → 出现间距违规
store.updateRules({ minSpacing: 1.2 })
check('最小间距收紧后出现间距违规', s.project.components.some((c) => c.issues.some((i) => i.type === 'spacing')))
store.undo()

// 碰撞：放一根横穿锚杆排的管线（内侧偏移改为负仍不碰，这里直接放在锚杆轮廓点上）
const beforeConflicts = s.conflicts.length
store.addPipeline({
  id: 'pipe-test', code: pipeCode(99), name: '测试电缆管', diameter: 0.15,
  s: row0[Math.floor(row0.length / 2)].s, offset: 0, stationFrom: 0, stationTo: 60
})
check('管线碰撞被检出', s.conflicts.length > beforeConflicts, `${beforeConflicts} -> ${s.conflicts.length}`)
const conflictWithPipe = s.conflicts.find((c) => c.b === 'GX-099')
check('冲突清单含管线编号', !!conflictWithPipe && conflictWithPipe.kindB === 'pipe')
const hitComp = s.project.components.find((c) => c.code === conflictWithPipe!.a)
check('冲突构件带 collision issue', hitComp!.issues.some((i) => i.type === 'collision' && i.message.includes('GX-099')))
store.undo() // 删测试管线
check('撤销后碰撞结果同步消失', s.conflicts.length === beforeConflicts)

// 构件-构件碰撞：两根杆体放到同一位置不同长度
const dup = JSON.parse(JSON.stringify(bolts[10])) as typeof bolts[10]
dup.id = nextId('bolt')
dup.code = 'MG-999'
dup.manual = true
s.project.components.push(dup)
// 直接调用几何层验证杆-杆距离
const g1 = rodGeom(bolts[10], 0.02, s.project.profile, path)
const g2 = rodGeom({ ...bolts[10], id: 'x', code: 'y' }, 0.02, s.project.profile, path)
check('同位置杆体距离=0(碰撞算法有效)', segmentSegmentDistance(g1.start, g1.end, g2.start, g2.end).distance < 1e-9)
// 清理测试构件
s.project.components = s.project.components.filter((c) => c.id !== dup.id)

console.log('[分段] 批量调整与手改保留')
const seg2 = s.project.segments[1] // 20-40m
const manualBolt = s.project.components.find((c) => c.kind === 'bolt' && c.station >= seg2.from && c.station < seg2.to)!
store.updateComponent(manualBolt.id, { angleDeg: 8 }) // 标记 manual
const manualId = manualBolt.id
store.adjustSegment(seg2.id, { rowSpacing: 1.2, spacing: 1.0, angleDeg: -5 }, 'bolt')
const afterSeg = s.project.components.filter((c) => c.kind === 'bolt' && c.station >= seg2.from && c.station <= seg2.to)
check('分段重排后构件仍在', afterSeg.length > 0)
const autoStations = [...new Set(afterSeg.filter((c) => !c.manual).map((c) => c.station))].sort((a, b) => a - b)
const gaps = autoStations.slice(1).map((st, i) => st - autoStations[i])
check('重排后采用新排距1.2m', gaps.length > 0 && gaps.every((g) => Math.abs(g - 1.2) < 1e-6), `gaps=${gaps.slice(0, 3)}`)
const kept = s.project.components.find((c) => c.id === manualId)
check('手改构件保留且角度不变', !!kept && kept.manual && kept.angleDeg === 8)
check('自动构件应用新角度', afterSeg.filter((c) => !c.manual).every((c) => c.angleDeg === -5))

console.log('[轮廓] 断面变化重新贴合')
const { map: mapBefore } = buildGeoms(s.project, path)
const probe = s.project.components.find((c) => c.kind === 'bolt' && !c.manual)!
const worldBefore = rodGeom(probe, 0.02, s.project.profile, path).start
store.updateProfile({ width: 5.6 })
const path2 = new CenterlinePath(s.project.centerline.points)
const worldAfter = rodGeom(probe, 0.02, s.project.profile, path2).start
check('轮廓加宽后构件位置随轮廓移动', Math.abs(worldAfter[1] - worldBefore[1]) > 0.01)
check('重贴合后几何仍可完整构建', buildGeoms(s.project, path2).map.size === mapBefore.size)
store.undo()

console.log('[历史] 任意步回退一致性')
const totalHistory = store.history().length
check('历史栈有多步', totalHistory > 5)
const mid = Math.floor(totalHistory / 2)
const snapLabel = store.history()[mid].label
store.jumpToHistory(mid)
check('jumpToHistory 后历史栈缩短', store.history().length === mid)
check('回退后重做栈非空', store.futureHistory().length > 0)
check('回退后校验结果与构件状态一致(无残留冲突引用)', s.conflicts.every((c) =>
  s.project.components.some((x) => x.code === c.a)))
// 重做回去
while (store.canRedo.value) store.redo()
check('重做可回到最新状态', store.history().length >= totalHistory - 1)
console.log(`  （回退点示例：${snapLabel}）`)

console.log(`\n结果：${passed} 通过，${failed} 失败`)
process.exit(failed ? 1 : 0)
