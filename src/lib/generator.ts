/**
 * 台阶 / 挡墙程序化生成核心
 *
 * 局部坐标系 (每个节点独立):
 *   原点 O = 上游(高台基)院门贴路点
 *   局部 x = 院内法线方向 (向院内为正)
 *   局部 y = 道路切线方向 (指向下游院门)
 * 轮廓先在局部坐标生成, 再旋转平移到世界坐标。
 */
import type {
  Courtyard,
  DimensionItem,
  GenWarning,
  NodeGen,
  NodeParams,
  Pt,
  Scheme,
  SchemeKind,
  VertPoly,
  VillageRoad
} from '../types'
import { leftNormal, pointAtChainage, roadElevAt, round2, round3 } from './geometry.ts'
import { jitter, nodeRng } from './rng.ts'

/** 相邻院落 (同一条路, 按桩号排序) 两两组成节点 */
export function buildNodes(roads: VillageRoad[], courtyards: Courtyard[]) {
  return roads.flatMap((road) => {
    const onRoad = courtyards
      .filter((c) => c.roadId === road.id)
      .sort((a, b) => a.chainage - b.chainage)
    const nodes: { road: VillageRoad; upper: Courtyard; lower: Courtyard; id: string }[] = []
    for (let i = 0; i < onRoad.length - 1; i++) {
      const a = onRoad[i]
      const b = onRoad[i + 1]
      const [upper, lower] = a.platformElev >= b.platformElev ? [a, b] : [b, a]
      nodes.push({ road, upper, lower, id: `N${upper.no}-${lower.no}` })
    }
    return nodes
  })
}

export function defaultParams(): NodeParams {
  return { steps: 9, treadDepth: 0.3, stairWidth: 2.4, rampRatio: 8 }
}

interface Frame {
  origin: Pt
  /** 局部 x 轴 (向院内) */
  axisX: Pt
  /** 局部 y 轴 (沿路指向下游) */
  axisY: Pt
}

function frameOf(road: VillageRoad, upper: Courtyard, lower: Courtyard): Frame {
  const { point, tangent } = pointAtChainage(road.centerline, upper.chainage)
  const n = leftNormal(tangent)
  const axisX = { x: n.x * upper.side, y: n.y * upper.side }
  const dir = lower.chainage >= upper.chainage ? 1 : -1
  const axisY = { x: tangent.x * dir, y: tangent.y * dir }
  const origin = {
    x: point.x + n.x * upper.side * (road.width / 2),
    y: point.y + n.y * upper.side * (road.width / 2)
  }
  return { origin, axisX, axisY }
}

function toWorld(f: Frame, lx: number, ly: number): Pt {
  // 确定性的毫米级放样微调由调用方在局部坐标加入, 这里只做坐标变换
  return {
    x: round3(f.origin.x + f.axisX.x * lx + f.axisY.x * ly),
    y: round3(f.origin.y + f.axisX.y * lx + f.axisY.y * ly)
  }
}

const WALL_T = 0.25 // 挡墙厚度 (m)
const RAMP_STEP_RISER = 0.15 // 斜坡方案端部两级踏步的单级高度 (m)

interface LocalLayout {
  kind: SchemeKind
  effectiveDrop: number
  riser: number
  totalRun: number
  flightRun: number
  rampRun: number
  rampRatio: number
  setback: number
  width: number
  /** 踏步/交界刻度的局部 x 坐标 */
  tickXs: number[]
  warnings: GenWarning[]
  dimensions: DimensionItem[]
}

function computeLayout(
  kind: SchemeKind,
  p: NodeParams,
  rawDrop: number,
  roadGain: number,
  wallDepth: number,
  rng: () => number
): LocalLayout {
  const warnings: GenWarning[] = []
  const effectiveDrop = Math.max(0.1, round2(rawDrop - roadGain))
  const width = p.stairWidth
  let riser: number
  let totalRun: number
  let flightRun: number
  let rampRun = 0
  const tickXs: number[] = []

  if (kind === 'stair') {
    riser = round2(effectiveDrop / p.steps)
    flightRun = round2(p.steps * p.treadDepth)
    totalRun = flightRun
    for (let i = 1; i < p.steps; i++) tickXs.push(round2(i * p.treadDepth))
    if (riser > 0.18) {
      warnings.push({ level: 'warn', text: `每级踏步高 ${riser.toFixed(2)} m 超过 0.18 m 舒适上限, 建议增加级数` })
    }
  } else {
    const stepHeight = RAMP_STEP_RISER * 2
    const rampH = effectiveDrop - stepHeight
    if (rampH <= 0.05) {
      warnings.push({ level: 'info', text: '高差较小, 斜坡方案退化为两级踏步' })
      riser = round2(effectiveDrop / 2)
      flightRun = round2(2 * p.treadDepth)
      totalRun = flightRun
      tickXs.push(round2(p.treadDepth))
    } else {
      riser = RAMP_STEP_RISER
      rampRun = round2(rampH * p.rampRatio)
      flightRun = round2(2 * p.treadDepth)
      totalRun = round2(rampRun + flightRun)
      // 端部踏步与斜坡的交界刻度
      tickXs.push(round2(p.treadDepth), round2(p.treadDepth + rampRun))
      if (p.rampRatio < 8) {
        warnings.push({ level: 'warn', text: `斜坡坡比 1:${p.rampRatio} 陡于 1:8, 推车/无障碍通行偏陡` })
      }
    }
  }

  // 内收判断: 踏步(含斜坡)总水平投影超过院墙进深
  const setback = Math.max(0, round2(totalRun - wallDepth))
  if (setback > 0) {
    warnings.push({
      level: 'warn',
      text: `踏步水平投影 ${totalRun.toFixed(2)} m 超过院墙进深 ${wallDepth.toFixed(2)} m，需向院内收 ${setback.toFixed(
        2
      )} m，挡墙随之内延加长 ${setback.toFixed(2)} m`
    })
  }
  if (roadGain > 0.05) {
    warnings.push({
      level: 'info',
      text: `村道纵坡在两院间抬升路面 ${roadGain.toFixed(2)} m，实际处理高差由 ${rawDrop.toFixed(2)} m 降为 ${effectiveDrop.toFixed(2)} m`
    })
  }

  const dimensions: DimensionItem[] = [
    { label: '台基高差(实测)', value: `${rawDrop.toFixed(2)} m` },
    { label: '路面纵坡升高', value: `${roadGain.toFixed(2)} m` },
    { label: '实际处理高差', value: `${effectiveDrop.toFixed(2)} m` },
    ...(kind === 'stair'
      ? [
          { label: '踏步级数', value: `${p.steps} 级` },
          { label: '每级踢面高', value: `${riser.toFixed(3)} m` },
          { label: '踏面深度', value: `${p.treadDepth.toFixed(2)} m` }
        ]
      : [
          { label: '端部踏步', value: `2 级 × ${riser.toFixed(2)} m` },
          { label: '斜坡坡比', value: `1:${p.rampRatio}` },
          { label: '斜坡水平长', value: `${rampRun.toFixed(2)} m` }
        ]),
    { label: '水平投影总长', value: `${totalRun.toFixed(2)} m` },
    { label: '院内收进', value: `${setback.toFixed(2)} m` },
    { label: '挡墙最大墙高', value: `${effectiveDrop.toFixed(2)} m` },
    { label: '单侧挡墙长度', value: `${(setback + totalRun + WALL_T).toFixed(2)} m` }
  ]

  // rng 用于确定性的放样微调 (毫米级), 同一 seed 永远同一结果
  void jitter(rng, -0.003, 0.003)
  return { kind, effectiveDrop, riser, totalRun, flightRun, rampRun, rampRatio: p.rampRatio, setback, width, tickXs, warnings, dimensions }
}

/** 生成 U 形挡墙 (开口朝路) 的局部顶点与墙高; 顶点 id 稳定, 供手改锁定 */
function wallLocal(layout: LocalLayout, rng: () => number) {
  const w = layout.width
  const b = layout.setback
  const L = b + layout.totalRun + WALL_T
  const h = layout.effectiveDrop
  // 外轮廓 5 点 + 内轮廓 5 点, 首尾闭合为 U 形环
  const outer: [number, number][] = [
    [0, -w / 2 - WALL_T],
    [L, -w / 2 - WALL_T],
    [L, w / 2 + WALL_T],
    [0, w / 2 + WALL_T]
  ]
  const inner: [number, number][] = [
    [0, -w / 2],
    [b, -w / 2],
    [b + layout.totalRun, -w / 2],
    [b + layout.totalRun, w / 2],
    [b, w / 2],
    [0, w / 2]
  ]
  const localPts: [number, number][] = [...outer, ...inner]
  const heightAt = (x: number) => round2(Math.min(h, (h * x) / Math.max(L, 0.001)))
  // 确定性毫米级施工放样微调, 仅作用于外墙角点
  const micro = () => round3(jitter(rng, -0.003, 0.003))
  return localPts.map(([x, y], i) => {
    const isOuterCorner = i < outer.length && (i === 1 || i === 2)
    const lx = x + (isOuterCorner ? micro() : 0)
    const ly = y + (isOuterCorner ? micro() : 0)
    return { id: `w${i}`, lx, ly, height: heightAt(x) }
  })
}

/** 应用手改锁定: 锁定顶点保持不动, 其余按新参数重算 (只重算没动过的段) */
function applyLocks(poly: VertPoly, locks: Record<string, Pt> | undefined): number {
  if (!locks) return 0
  let count = 0
  for (const v of poly.verts) {
    const locked = locks[v.id]
    if (locked) {
      v.p = { ...locked }
      v.locked = true
      count++
    } else {
      v.locked = false
    }
  }
  return count
}

export interface GenContext {
  roads: VillageRoad[]
  courtyards: Courtyard[]
  params: Record<string, NodeParams>
  /** 手改锁定的挡墙顶点: nodeId -> vertexId -> 世界坐标 */
  locks: Record<string, Record<string, Pt>>
}

export function generateScheme(
  schemeId: string,
  name: string,
  kind: SchemeKind,
  seed: number,
  ctx: GenContext
): Scheme {
  const nodeDefs = buildNodes(ctx.roads, ctx.courtyards)
  const nodes: NodeGen[] = nodeDefs.map(({ id, road, upper, lower }) => {
    const p = ctx.params[id] ?? defaultParams()
    const rng = nodeRng(seed, id, kind)
    const rawDrop = round2(upper.platformElev - lower.platformElev)
    const roadGain = round2(roadElevAt(road, lower.chainage) - roadElevAt(road, upper.chainage))
    const layout = computeLayout(kind, p, rawDrop, roadGain, upper.wallDepth, rng)
    const frame = frameOf(road, upper, lower)

    // —— 台阶/斜坡平面轮廓 (矩形) ——
    const w = layout.width
    const b = layout.setback
    const featureLocal: [number, number][] = [
      [b, -w / 2],
      [b + layout.totalRun, -w / 2],
      [b + layout.totalRun, w / 2],
      [b, w / 2]
    ]
    const feature: VertPoly = {
      verts: featureLocal.map(([lx, ly], i) => ({ id: `f${i}`, p: toWorld(frame, lx, ly), locked: false }))
    }

    // —— 踏步边线 / 斜坡交界线 ——
    const ticks: Pt[][] = layout.tickXs.map((lx) => [
      toWorld(frame, b + lx, -w / 2),
      toWorld(frame, b + lx, w / 2)
    ])

    // —— U 形挡墙 ——
    const wl = wallLocal(layout, rng)
    const wall: VertPoly = {
      verts: wl.map((v) => ({ id: v.id, p: toWorld(frame, v.lx, v.ly), locked: false }))
    }
    const wallHeights = wl.map((v) => v.height)
    const lockedCount = applyLocks(wall, ctx.locks[id])

    const anchor = toWorld(frame, 0, 0)
    return {
      id,
      roadId: road.id,
      upperId: upper.id,
      lowerId: lower.id,
      upperNo: upper.no,
      lowerNo: lower.no,
      kind,
      rawDrop,
      roadGain,
      riser: layout.riser,
      flightRun: layout.flightRun,
      rampRun: layout.rampRun,
      rampRatio: layout.rampRatio,
      setback: layout.setback,
      warnings: layout.warnings,
      dimensions: layout.dimensions,
      feature,
      ticks,
      wall,
      wallHeights,
      anchor,
      lockedCount
    }
  })

  const warnings = nodes.flatMap((n) =>
    n.warnings.map((w) => ({ level: w.level, text: `院 ${n.upperNo}→${n.lowerNo}: ${w.text}` }))
  )
  return { id: schemeId, name, kind, seed, nodes, warnings }
}

/** 节点摘要 (供 UI 列表与高程剖面) */
export function nodeSummaries(roads: VillageRoad[], courtyards: Courtyard[]) {
  return buildNodes(roads, courtyards).map(({ id, road, upper, lower }) => {
    const rawDrop = round2(upper.platformElev - lower.platformElev)
    const roadGain = round2(roadElevAt(road, lower.chainage) - roadElevAt(road, upper.chainage))
    return {
      id,
      upperNo: upper.no,
      lowerNo: lower.no,
      chainage: upper.chainage,
      rawDrop,
      roadGain,
      effectiveDrop: Math.max(0.1, round2(rawDrop - roadGain)),
      wallDepth: upper.wallDepth
    }
  })
}
