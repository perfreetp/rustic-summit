import type {
  BoltLayout,
  ComponentKind,
  ConflictEntry,
  ProjectState,
  Spec,
  SupportComponent
} from '../domain/types'
import { COMPONENT_LABEL } from '../domain/types'
import { CenterlinePath } from '../geometry/profile'
import {
  buildGeoms,
  polyPolyDistance,
  rodPolyDistance,
  rodRodDistance,
  type ComponentGeom,
  type RodGeom
} from '../geometry/component'

import { arcLength } from './arcLength'

const CODE_PREFIX: Record<ComponentKind, string> = {
  bolt: 'MG',
  cable: 'MS',
  arch: 'GP',
  mesh: 'MW',
  pipe: 'GX'
}

let uid = 0
export function nextId(prefix: string): string {
  uid += 1
  return `${prefix}-${Date.now().toString(36)}-${uid}`
}

export function makeCode(kind: ComponentKind, seq: number): string {
  return `${CODE_PREFIX[kind]}-${String(seq).padStart(3, '0')}`
}

export interface GenerateOptions {
  kind: 'bolt' | 'cable'
  specId: string
  batchId: string
  stationFrom: number
  stationTo: number
  rowSpacing: number // 排距 m
  spacing: number // 间距 m（断面内）
  angleDeg: number
  layout: BoltLayout
  /** 断面内布置弧段 s∈[sMin,sMax]，默认全断面 */
  sMin?: number
  sMax?: number
}

/**
 * 按规则批量生成锚杆/锚索。
 * 矩形：每排位置相同；梅花形：相邻排断面内错开半个间距。
 * 已存在的 manual 构件占位，自动构件在同里程/同 s 处跳过。
 */
export function generateRods(state: ProjectState, opt: GenerateOptions): SupportComponent[] {
  const spec = state.specs.find((s) => s.id === opt.specId)
  if (!spec) return []
  const path = new CenterlinePath(state.centerline.points)
  const length = Math.min(opt.stationTo, path.totalLength)
  const sMin = opt.sMin ?? 0.02
  const sMax = opt.sMax ?? 0.98
  const span = sMax - sMin
  const perRow = Math.max(2, Math.round(span / (opt.spacing / arcLength(state.profile))) + 1)
  const created: SupportComponent[] = []
  const occupied = new Set(
    state.components
      .filter((c) => c.manual && (c.kind === opt.kind))
      .map((c) => `${c.station.toFixed(3)}|${c.s.toFixed(3)}`)
  )

  let row = 0
  for (let st = opt.stationFrom; st <= length + 1e-6; st += opt.rowSpacing) {
    const offset = opt.layout === 'plum' && row % 2 === 1 ? 0.5 / perRow : 0
    for (let i = 0; i < perRow; i++) {
      const s = sMin + span * ((i + 0.5) / perRow) + offset * span
      const ss = Math.min(sMax, Math.max(sMin, s))
      const key = `${st.toFixed(3)}|${ss.toFixed(3)}`
      if (occupied.has(key)) continue
      const seq = state.nextSeq[opt.kind] + created.filter((c) => c.kind === opt.kind).length + 1
      created.push({
        id: nextId(opt.kind),
        code: makeCode(opt.kind, seq),
        kind: opt.kind,
        specId: spec.id,
        station: round3(st),
        s: round3(ss),
        length: spec.length,
        angleDeg: opt.angleDeg,
        rowSpacing: opt.rowSpacing,
        spacing: opt.spacing,
        manual: false,
        batchId: opt.batchId,
        issues: []
      })
    }
    row++
  }
  // 同步序号
  const count = created.filter((c) => c.kind === opt.kind).length
  state.nextSeq[opt.kind] += count
  return created
}

/** 钢棚：按棚距沿轴向整圈排开 */
export function generateArches(
  state: ProjectState,
  specId: string,
  bay: number,
  stationFrom: number,
  stationTo: number,
  batchId: string
): SupportComponent[] {
  const realSpec = state.specs.find((x) => x.id === specId)
  if (!realSpec) return []
  const path = new CenterlinePath(state.centerline.points)
  const end = Math.min(stationTo, path.totalLength)
  const out: SupportComponent[] = []
  for (let st = stationFrom; st <= end + 1e-6; st += bay) {
    state.nextSeq.arch += 1
    out.push({
      id: nextId('arch'),
      code: makeCode('arch', state.nextSeq.arch),
      kind: 'arch',
      specId,
      station: round3(st),
      s: 0,
      length: arcLength(state.profile),
      angleDeg: 0,
      rowSpacing: bay,
      spacing: bay,
      bay,
      manual: false,
      batchId,
      issues: []
    })
  }
  return out
}

/** 金属网：沿轴向逐片、贴轮廓铺设（每片覆盖全断面弧段） */
export function generateMesh(
  state: ProjectState,
  specId: string,
  sheetLength: number,
  stationFrom: number,
  stationTo: number,
  batchId: string
): SupportComponent[] {
  const spec = state.specs.find((x) => x.id === specId)
  if (!spec) return []
  const path = new CenterlinePath(state.centerline.points)
  const end = Math.min(stationTo, path.totalLength)
  const out: SupportComponent[] = []
  for (let st = stationFrom; st < end - 1e-6; st += sheetLength) {
    state.nextSeq.mesh += 1
    out.push({
      id: nextId('mesh'),
      code: makeCode('mesh', state.nextSeq.mesh),
      kind: 'mesh',
      specId,
      station: round3(st),
      s: 0,
      meshWidth: 1, // 覆盖全轮廓
      bay: Math.min(sheetLength, end - st),
      length: arcLength(state.profile),
      angleDeg: 0,
      rowSpacing: sheetLength,
      spacing: 0,
      manual: false,
      batchId,
      issues: []
    })
  }
  return out
}

/**
 * 按分段批量调整间排距/角度，整段重排；manual 构件保留。
 * 只处理属于指定批次（或同 kind）的自动构件。
 */
export function applySegmentAdjust(
  state: ProjectState,
  seg: { from: number; to: number },
  patch: { rowSpacing?: number; spacing?: number; angleDeg?: number },
  kind: 'bolt' | 'cable'
): void {
  const inSeg = (c: SupportComponent) => c.station >= seg.from - 1e-6 && c.station <= seg.to + 1e-6
  // 1. 取出该段自动构件，按排分组
  const auto = state.components.filter((c) => c.kind === kind && !c.manual && inSeg(c))
  const manualKept = state.components.filter((c) => c.kind === kind && c.manual && inSeg(c))
  if (auto.length === 0 && manualKept.length === 0) return

  const rowSpacing = patch.rowSpacing ?? auto[0]?.rowSpacing ?? 1
  const spacing = patch.spacing ?? auto[0]?.spacing ?? 0.8
  const angleDeg = patch.angleDeg ?? auto[0]?.angleDeg ?? 0
  const specId = auto[0]?.specId ?? manualKept[0]?.specId
  const batchId = auto[0]?.batchId ?? nextId('batch')
  if (!specId) return

  // 2. 删除段内自动构件（manual 保留），回收序号无需处理（编号只增）
  state.components = state.components.filter((c) => !(c.kind === kind && !c.manual && inSeg(c)))

  // 3. 以新排距重新生成，manual 占位跳过
  const reborn = generateRods(state, {
    kind,
    specId,
    batchId,
    stationFrom: seg.from,
    stationTo: seg.to,
    rowSpacing,
    spacing,
    angleDeg,
    layout: 'rectangular'
  })
  // 恢复角度（generateRods 统一角度，逐根写回即可）
  for (const c of reborn) {
    if (patch.angleDeg !== undefined) c.angleDeg = angleDeg
    if (patch.spacing !== undefined) c.spacing = spacing
    if (patch.rowSpacing !== undefined) c.rowSpacing = rowSpacing
  }
  state.components.push(...reborn)
}

/** 碰撞配对是否需要检查（网片之间、网与钢棚等贴附关系不查） */
function pairRelevant(a: SupportComponent, b: SupportComponent): boolean {
  if (a.id === b.id) return false
  const kinds = [a.kind, b.kind].sort().join('+')
  const skip = new Set(['mesh+mesh'])
  return !skip.has(kinds)
}

function geomDistance(
  ga: ComponentGeom[],
  gb: ComponentGeom[]
): { distance: number; point: import('../domain/types').Vec3 } | null {
  let best: { distance: number; point: import('../domain/types').Vec3 } | null = null
  for (const x of ga) {
    for (const y of gb) {
      let r: { distance: number; point: import('../domain/types').Vec3 }
      if (x.kind === 'rod' && y.kind === 'rod') {
        r = rodRodDistance(x, y)
      } else if (x.kind === 'rod' && y.kind === 'poly') {
        r = rodPolyDistance(x, y)
      } else if (x.kind === 'poly' && y.kind === 'rod') {
        r = rodPolyDistance(y, x)
      } else if (x.kind === 'poly' && y.kind === 'poly') {
        r = polyPolyDistance(x, y)
      } else {
        continue
      }
      if (!best || r.distance < best.distance) best = r
    }
  }
  return best
}

/**
 * 全量校验：角度超限、间距不足、构件/管线碰撞。
 * 结果直接写回每个构件的 issues，并返回冲突清单。
 */
export function validateAll(state: ProjectState): ConflictEntry[] {
  const path = new CenterlinePath(state.centerline.points)
  const { map, pipes } = buildGeoms(state, path)
  const conflicts: ConflictEntry[] = []
  const clear = (c: SupportComponent) => {
    c.issues = []
  }
  state.components.forEach(clear)

  const rods = state.components.filter((c) => c.kind === 'bolt' || c.kind === 'cable')
  const issueMap = new Map<string, SupportComponent>()
  state.components.forEach((c) => issueMap.set(c.id, c))
  const pushIssue = (id: string, type: 'angle' | 'spacing' | 'collision', message: string, otherId?: string) => {
    issueMap.get(id)?.issues.push({ type, message, otherId })
  }

  // 1. 角度校验
  for (const c of rods) {
    if (c.angleDeg < state.angleLimit[0] || c.angleDeg > state.angleLimit[1]) {
      pushIssue(
        c.id,
        'angle',
        `安装角 ${c.angleDeg}° 超出允许范围 [${state.angleLimit[0]}°, ${state.angleLimit[1]}°]`
      )
    }
  }

  // 2. 间距校验：同排相邻杆体（弧长≈|Δs|×轮廓弧长）、相邻排（里程差）
  const arc = arcLength(state.profile)
  const byRow = new Map<number, SupportComponent[]>()
  for (const c of rods) {
    const key = Math.round(c.station * 1000)
    const arr = byRow.get(key) ?? []
    arr.push(c)
    byRow.set(key, arr)
  }
  for (const arr of byRow.values()) {
    arr.sort((x, y) => x.s - y.s)
    for (let i = 1; i < arr.length; i++) {
      const d = Math.abs(arr[i].s - arr[i - 1].s) * arc
      if (d < state.minSpacing) {
        pushIssue(arr[i].id, 'spacing', `与 ${arr[i - 1].code} 间距 ${d.toFixed(3)}m < 规定 ${state.minSpacing}m`, arr[i - 1].id)
        pushIssue(arr[i - 1].id, 'spacing', `与 ${arr[i].code} 间距 ${d.toFixed(3)}m < 规定 ${state.minSpacing}m`, arr[i].id)
      }
    }
  }
  // 排距
  const stations = [...byRow.keys()].sort((x, y) => x - y)
  for (let i = 1; i < stations.length; i++) {
    const d = (stations[i] - stations[i - 1]) / 1000
    if (d < state.minSpacing) {
      for (const c of byRow.get(stations[i])!) {
        pushIssue(c.id, 'spacing', `排距 ${d.toFixed(3)}m < 规定 ${state.minSpacing}m`)
      }
    }
  }

  // 3. 构件之间碰撞（含半径与安全间隙）
  const comps = state.components
  for (let i = 0; i < comps.length; i++) {
    if (!pairRelevant(comps[i], comps[i])) continue
    for (let j = i + 1; j < comps.length; j++) {
      if (!pairRelevant(comps[i], comps[j])) continue
      const ga = map.get(comps[i].id)
      const gb = map.get(comps[j].id)
      if (!ga || !gb) continue
      const r = geomDistance(ga, gb)
      if (!r) continue
      const radii = radiusOf(comps[i]) + radiusOf(comps[j])
      if (r.distance - radii < state.collisionGap) {
        conflicts.push({
          a: comps[i].code,
          b: comps[j].code,
          kindA: comps[i].kind,
          kindB: comps[j].kind,
          point: r.point,
          distance: r.distance
        })
        pushIssue(comps[i].id, 'collision', `与 ${comps[j].code} 碰撞（净距 ${Math.max(0, r.distance - radii).toFixed(3)}m）`, comps[j].id)
        pushIssue(comps[j].id, 'collision', `与 ${comps[i].code} 碰撞（净距 ${Math.max(0, r.distance - radii).toFixed(3)}m）`, comps[i].id)
      }
    }
  }

  // 4. 构件与管线碰撞
  for (const pipe of pipes) {
    const pipeCode = state.pipelines.find((p) => p.id === pipe.id)?.code ?? pipe.id
    const pipeRod: RodGeom = {
      kind: 'rod',
      start: pipe.points[0],
      end: pipe.points[1],
      radius: pipe.radius
    }
    for (const c of comps) {
      const geoms = map.get(c.id)
      if (!geoms) continue
      for (const g of geoms) {
        const r = g.kind === 'rod' ? rodRodDistance(g, pipeRod) : rodPolyDistance(pipeRod, g)
        const radii = pipe.radius + radiusOf(c)
        if (r.distance - radii < state.collisionGap) {
          conflicts.push({
            a: c.code,
            b: pipeCode,
            kindA: c.kind,
            kindB: 'pipe',
            point: r.point,
            distance: r.distance
          })
          pushIssue(c.id, 'collision', `与管线 ${pipeCode} 冲突（净距 ${Math.max(0, r.distance - radii).toFixed(3)}m）`, pipe.id)
        }
      }
    }
  }

  return conflicts
}

function radiusOf(c: SupportComponent): number {
  // 规格直径在 buildGeoms 里解析；校验阶段用几何自带半径更准，这里给保守默认
  if (c.kind === 'mesh') return 0.004
  if (c.kind === 'arch') return 0.07
  return c.kind === 'cable' ? 0.011 : 0.01
}

/**
 * 拖动一根锚杆时的相邻构件约束避让：
 * 角度调整后，若与同排相邻杆体间距不足，相邻杆体向远离方向微调 s（manual 构件不动）。
 */
export function resolveNeighborAvoidance(state: ProjectState, draggedId: string): void {
  const dragged = state.components.find((c) => c.id === draggedId)
  if (!dragged) return
  const arc = arcLength(state.profile)
  const mates = state.components
    .filter(
      (c) =>
        (c.kind === 'bolt' || c.kind === 'cable') &&
        c.id !== draggedId &&
        Math.abs(c.station - dragged.station) < 1e-3
    )
    .sort((a, b) => a.s - b.s)
  if (mates.length === 0) return
  const minSgap = (state.minSpacing * 1.05) / arc
  for (const c of mates) {
    if (c.manual) continue
    const near = [...mates.filter((m) => m.id !== c.id), dragged]
    for (const n of near) {
      const gap = Math.abs(c.s - n.s)
      if (gap < minSgap && gap > 1e-6) {
        const dir = c.s > n.s ? 1 : -1
        c.s = round3(Math.min(0.99, Math.max(0.01, n.s + dir * minSgap)))
      }
    }
  }
}

/** 断面轮廓变化后：所有构件保持里程与 s 不变即自动重新贴合（几何由 s 现算），
 *  长度按新轮廓弧长比例微调，manual 构件长度不动 */
export function refitAfterProfileChange(state: ProjectState, oldArc: number): void {
  const newArc = arcLength(state.profile)
  const ratio = newArc / Math.max(oldArc, 1e-6)
  for (const c of state.components) {
    if (c.manual) continue
    if (c.kind === 'arch' || c.kind === 'mesh') c.length = round3(newArc)
    else if (Math.abs(ratio - 1) > 0.02) c.length = round3(c.length * ratio)
  }
}

export function specName(specs: Spec[], id: string): string {
  return specs.find((s) => s.id === id)?.name ?? '?'
}

export function kindLabel(k: ComponentKind): string {
  return COMPONENT_LABEL[k]
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000
}

// 保留给管线编号等场景
export function pipeCode(seq: number): string {
  return `${CODE_PREFIX.pipe}-${String(seq).padStart(3, '0')}`
}
