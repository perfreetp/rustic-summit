import type { Pipeline, ProfileSpec, ProjectState, SupportComponent, Vec3 } from '../domain/types'
import { add, clamp, normalize, scale, segmentSegmentDistance } from './vector'
import { profileAt, profileOutline, CenterlinePath } from './profile'

/** 一根杆体（锚杆/锚索）的世界线段 */
export interface RodGeom {
  kind: 'rod'
  start: Vec3 // 轮廓端（托板位置）
  end: Vec3 // 杆体尖端（围岩内）
  radius: number
}

/** 钢棚/网片的世界折线 */
export interface PolyGeom {
  kind: 'poly'
  points: Vec3[]
  radius: number
}

export type ComponentGeom = RodGeom | PolyGeom

const DEG = Math.PI / 180

/** 锚杆/锚索：轮廓点出发，按安装角在断面平面内偏转后打入围岩 */
export function rodGeom(
  comp: SupportComponent,
  specDiameter: number,
  profile: ProfileSpec,
  path: CenterlinePath
): RodGeom {
  const frame = path.frameAt(comp.station)
  const at = profileAt(profile, comp.s)
  // 断面平面内的轮廓切线（与外法线正交），正角度向切线方向偏转
  const nLocal = at.normal
  const tLocal: Vec3 = [-nLocal[2], 0, nLocal[1]]
  const theta = comp.angleDeg * DEG
  const dirLocal: Vec3 = [
    0,
    nLocal[1] * Math.cos(theta) + tLocal[1] * Math.sin(theta),
    nLocal[2] * Math.cos(theta) + tLocal[2] * Math.sin(theta)
  ]
  const start: Vec3 = add(
    add(frame.origin, scale(frame.side, at.y)),
    scale(frame.up, at.z)
  )
  const worldDir = normalize([
    dirLocal[1] * frame.side[0] + dirLocal[2] * frame.up[0],
    dirLocal[1] * frame.side[1] + dirLocal[2] * frame.up[1],
    dirLocal[1] * frame.side[2] + dirLocal[2] * frame.up[2]
  ])
  return {
    kind: 'rod',
    start,
    end: add(start, scale(worldDir, comp.length)),
    radius: specDiameter / 2
  }
}

/** 局部断面点 → 世界坐标 */
function localToWorld(path: CenterlinePath, station: number, lp: Vec3): Vec3 {
  const frame = path.frameAt(station)
  return add(add(frame.origin, scale(frame.side, lp[1])), scale(frame.up, lp[2]))
}

/** 钢棚：某里程处整圈轮廓折线 */
export function archGeom(
  comp: SupportComponent,
  specDiameter: number,
  profile: ProfileSpec,
  path: CenterlinePath
): PolyGeom {
  const outline = profileOutline(profile)
  return {
    kind: 'poly',
    radius: specDiameter / 2,
    points: outline.map((lp) => localToWorld(path, comp.station, lp))
  }
}

/**
 * 金属网：贴轮廓的片（s∈[comp.s, s+meshArc]，里程∈[station, station+bay]）
 * 用四条边的折线表达网片，参与碰撞
 */
export function meshGeoms(
  comp: SupportComponent,
  profile: ProfileSpec,
  path: CenterlinePath
): PolyGeom[] {
  const s0 = clamp(comp.s, 0, 1)
  const arc = comp.meshWidth ?? 0.25
  const s1 = clamp(s0 + arc, 0, 1)
  const st0 = comp.station
  const st1 = comp.station + (comp.bay ?? 1)
  const steps = 24
  const arcPts: Vec3[] = []
  for (let i = 0; i <= steps; i++) {
    const p = profileAt(profile, s0 + ((s1 - s0) * i) / steps)
    arcPts.push([0, p.y, p.z])
  }
  const ring = (station: number): Vec3[] => arcPts.map((lp) => localToWorld(path, station, lp))
  const edgeAtS = (s: number): Vec3[] => {
    const p = profileAt(profile, s)
    return [localToWorld(path, st0, [0, p.y, p.z]), localToWorld(path, st1, [0, p.y, p.z])]
  }
  return [
    { kind: 'poly', radius: 0.004, points: ring(st0) },
    { kind: 'poly', radius: 0.004, points: ring(st1) },
    { kind: 'poly', radius: 0.004, points: edgeAtS(s0) },
    { kind: 'poly', radius: 0.004, points: edgeAtS(s1) }
  ]
}

/** 管线：断面内 (s, offset) 定位，沿轴向的一根管 */
export function pipeGeom(
  pipe: Pipeline,
  profile: ProfileSpec,
  path: CenterlinePath
): { points: Vec3[]; radius: number } {
  const at = profileAt(profile, pipe.s)
  const y = at.y + at.normal[1] * pipe.offset
  const z = at.z + at.normal[2] * pipe.offset
  const lp: Vec3 = [0, y, z]
  return {
    points: [localToWorld(path, pipe.stationFrom, lp), localToWorld(path, pipe.stationTo, lp)],
    radius: pipe.diameter / 2
  }
}

/** 构建全部构件世界几何（碰撞与渲染共用，保证结果一致） */
export function buildGeoms(state: ProjectState, path: CenterlinePath) {
  const specMap = new Map(state.specs.map((s) => [s.id, s]))
  const map = new Map<string, ComponentGeom[]>()
  for (const c of state.components) {
    const d = specMap.get(c.specId)?.diameter ?? 0.02
    if (c.kind === 'bolt' || c.kind === 'cable') {
      map.set(c.id, [rodGeom(c, d, state.profile, path)])
    } else if (c.kind === 'arch') {
      map.set(c.id, [archGeom(c, d, state.profile, path)])
    } else if (c.kind === 'mesh') {
      map.set(c.id, meshGeoms(c, state.profile, path))
    }
  }
  const pipes = state.pipelines.map((p) => ({ id: p.id, ...pipeGeom(p, state.profile, path) }))
  return { map, pipes }
}

/** 两折线间最近线段距离（逐段比较） */
export function polyPolyDistance(a: PolyGeom, b: PolyGeom): { distance: number; point: Vec3 } {
  let best = { distance: Infinity, point: a.points[0] }
  for (let i = 0; i < a.points.length - 1; i++) {
    for (let j = 0; j < b.points.length - 1; j++) {
      const r = segmentSegmentDistance(a.points[i], a.points[i + 1], b.points[j], b.points[j + 1])
      if (r.distance < best.distance) best = r
    }
  }
  return best
}

/** 杆体与折线最近距离 */
export function rodPolyDistance(rod: RodGeom, poly: PolyGeom): { distance: number; point: Vec3 } {
  let best = { distance: Infinity, point: rod.start }
  for (let j = 0; j < poly.points.length - 1; j++) {
    const r = segmentSegmentDistance(rod.start, rod.end, poly.points[j], poly.points[j + 1])
    if (r.distance < best.distance) best = r
  }
  return best
}

/** 两杆体最近距离 */
export function rodRodDistance(a: RodGeom, b: RodGeom): { distance: number; point: Vec3 } {
  return segmentSegmentDistance(a.start, a.end, b.start, b.end)
}
