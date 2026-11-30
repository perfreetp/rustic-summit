import type { ProjectState, Spec } from './types'

/** 内置规格库（可在工程中扩充） */
export function defaultSpecs(): Spec[] {
  return [
    { id: 'spec-bolt-20', kind: 'bolt', name: 'Φ20×2400 左旋无纵筋螺纹钢锚杆', diameter: 0.02, length: 2.4 },
    { id: 'spec-bolt-22', kind: 'bolt', name: 'Φ22×2600 高强锚杆', diameter: 0.022, length: 2.6 },
    { id: 'spec-cable-178', kind: 'cable', name: 'Φ17.8×7300 预应力锚索', diameter: 0.0178, length: 7.3 },
    { id: 'spec-cable-216', kind: 'cable', name: 'Φ21.6×8300 锚索', diameter: 0.0216, length: 8.3 },
    { id: 'spec-arch-u29', kind: 'arch', name: 'U29 型钢可缩性支架', diameter: 0.124, length: 1 },
    { id: 'spec-mesh-rebar', kind: 'mesh', name: 'Φ6 钢筋网 1000×2000', diameter: 0.006, length: 2 },
    { id: 'spec-mesh-metal', kind: 'mesh', name: '10# 铁丝菱形金属网', diameter: 0.0035, length: 2 }
  ]
}

/**
 * 默认演示工程：
 * 一段 60m 运输巷，直墙半圆拱断面（净宽 4.8m、直墙 1.6m），
 * 含煤层底板等高线、两趟管线、三个设计分段。
 */
export function createDefaultProject(): ProjectState {
  const centerline = {
    name: '1301 工作面运输巷',
    purpose: 'transport' as const,
    // 沿 X 轴 60m，带轻微起伏
    points: [
      [0, 0, -520],
      [20, 1.2, -519.4],
      [40, 0.6, -518.9],
      [60, 0, -518.2]
    ] as [number, number, number][]
  }

  const contours = [-522, -520, -518, -516].map((elev, idx) => ({
    id: `contour-${idx}`,
    elevation: elev,
    points: [
      [-10, -12 + idx * 1.5, elev],
      [15, -10 + idx * 1.2, elev],
      [35, -11 + idx * 1.4, elev],
      [70, -9 + idx, elev]
    ] as [number, number, number][]
  }))

  return {
    name: '1301 运输巷支护装配工程',
    centerline,
    profile: {
      kind: 'arch',
      width: 4.8,
      wallHeight: 1.6,
      archRadius: 2.4
    },
    contours,
    specs: defaultSpecs(),
    pipelines: [
      {
        id: 'pipe-cable',
        code: 'GX-001',
        name: '高压电缆管',
        diameter: 0.1,
        s: 0.12,
        offset: 0.25,
        stationFrom: 2,
        stationTo: 58
      },
      {
        id: 'pipe-water',
        code: 'GX-002',
        name: '压风管',
        diameter: 0.15,
        s: 0.86,
        offset: 0.3,
        stationFrom: 0,
        stationTo: 60
      }
    ],
    segments: [
      { id: 'seg-1', name: '开口段', from: 0, to: 20 },
      { id: 'seg-2', name: '正常段', from: 20, to: 40 },
      { id: 'seg-3', name: '贯通段', from: 40, to: 60 }
    ],
    components: [],
    angleLimit: [-15, 15],
    minSpacing: 0.5,
    collisionGap: 0.1,
    nextSeq: { bolt: 0, cable: 0, arch: 0, mesh: 0, pipe: 2 }
  }
}
