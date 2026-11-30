/**
 * 示例工程数据: 一条弯曲村道 R1, 沿路 6 个院落 (含第 37 号院)。
 * 高程为现场实测台基高程; 37 号院与下游 36 号院台基高差 1.80 m。
 */
import type { Courtyard, VillageRoad } from '../types'
import { pointAtChainage, leftNormal } from './geometry.ts'

export const ROAD_R1: VillageRoad = {
  id: 'R1',
  name: '一号村道',
  centerline: [
    { x: 0, y: 0 },
    { x: 30, y: 6 },
    { x: 62, y: 4 },
    { x: 96, y: 14 },
    { x: 130, y: 10 }
  ],
  width: 4.5,
  slopePct: 2.0,
  startElev: 312.4
}

/**
 * 院落基础信息 (不含 footprint, footprint 由道路几何自动生成)。
 * wallDepth = 院墙进深 (路缘向院内可用进深)
 */
interface YardSpec {
  no: number
  chainage: number
  side: 1 | -1
  platformElev: number
  wallDepth: number
  gateWidth: number
  /** 院门沿切线方向的半宽范围外的院落占地尺寸 */
  yardAlong: number
  yardDepth: number
}

const YARD_SPECS: YardSpec[] = [
  { no: 39, chainage: 14, side: 1, platformElev: 315.9, wallDepth: 4.6, gateWidth: 2.4, yardAlong: 11, yardDepth: 9 },
  { no: 38, chainage: 38, side: -1, platformElev: 315.1, wallDepth: 5.0, gateWidth: 2.4, yardAlong: 12, yardDepth: 10 },
  { no: 37, chainage: 62, side: 1, platformElev: 316.2, wallDepth: 2.4, gateWidth: 2.6, yardAlong: 12, yardDepth: 8 },
  { no: 36, chainage: 86, side: -1, platformElev: 314.4, wallDepth: 5.4, gateWidth: 2.4, yardAlong: 11, yardDepth: 9 },
  { no: 35, chainage: 108, side: 1, platformElev: 315.3, wallDepth: 4.8, gateWidth: 2.2, yardAlong: 10, yardDepth: 8 },
  { no: 34, chainage: 126, side: -1, platformElev: 314.0, wallDepth: 5.2, gateWidth: 2.4, yardAlong: 11, yardDepth: 9 }
]

/** 按道路几何生成院落矩形平面轮廓 */
function buildFootprint(road: VillageRoad, spec: YardSpec) {
  const { point, tangent } = pointAtChainage(road.centerline, spec.chainage)
  const n = leftNormal(tangent)
  const halfAlong = spec.yardAlong / 2
  const depth = spec.yardDepth
  const s = spec.side
  // 四角: 路缘处内缩 0.3 m 起算
  const base = {
    x: point.x + n.x * s * (road.width / 2 + 0.3),
    y: point.y + n.y * s * (road.width / 2 + 0.3)
  }
  const corner = (along: number, d: number) => ({
    x: base.x + tangent.x * along + n.x * s * d,
    y: base.y + tangent.y * along + n.y * s * d
  })
  return [corner(-halfAlong, 0), corner(halfAlong, 0), corner(halfAlong, depth), corner(-halfAlong, depth)]
}

export function buildSampleData(): { roads: VillageRoad[]; courtyards: Courtyard[] } {
  const road = ROAD_R1
  const courtyards: Courtyard[] = YARD_SPECS.map((spec) => ({
    id: `Y${spec.no}`,
    no: spec.no,
    roadId: road.id,
    side: spec.side,
    chainage: spec.chainage,
    platformElev: spec.platformElev,
    wallDepth: spec.wallDepth,
    gateWidth: spec.gateWidth,
    footprint: buildFootprint(road, spec)
  }))
  return { roads: [road], courtyards }
}

/** 默认节点设计参数 */
export function defaultNodeParams(): { steps: number; treadDepth: number; stairWidth: number; rampRatio: number } {
  return { steps: 9, treadDepth: 0.3, stairWidth: 2.4, rampRatio: 8 }
}
