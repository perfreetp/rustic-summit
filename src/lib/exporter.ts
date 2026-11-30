/**
 * 成果导出:
 *  - DXF: 台阶/挡墙轮廓 + 尺寸文字, 规划师可直接在 CAD 中做村道整治放线
 *  - JSON: 完整工程 (道路/院落/参数/种子/手改锁定), 重新导入即可逐点复现
 *  - CSV:  各方案节点尺寸表
 */
import type { ProjectFile, Pt, Scheme } from '../types.ts'

interface DxfLine {
  layer: string
  x1: number
  y1: number
  x2: number
  y2: number
}
interface DxfText {
  layer: string
  x: number
  y: number
  h: number
  text: string
}

const LAYERS: Record<string, number> = {
  ROAD: 8,
  COURTYARD: 7,
  STAIR: 3,
  RAMP: 4,
  WALL: 1,
  TICK: 6,
  DIM: 2
}

function dxfHeader(): string {
  const layers = Object.keys(LAYERS)
    .map(
      (name) => `0
LAYER
2
${name}
70
0
62
${LAYERS[name]}
6
CONTINUOUS`
    )
    .join('\n')
  return `0
SECTION
2
HEADER
9
$ACADVER
1
AC1015
0
ENDSEC
0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
${Object.keys(LAYERS).length}
${layers}
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES`
}

function lineCode(l: DxfLine): string {
  return `0
LINE
8
${l.layer}
10
${l.x1.toFixed(3)}
20
${l.y1.toFixed(3)}
30
0
11
${l.x2.toFixed(3)}
21
${l.y2.toFixed(3)}
31
0`
}

function textCode(t: DxfText): string {
  return `0
TEXT
8
${t.layer}
10
${t.x.toFixed(3)}
20
${t.y.toFixed(3)}
30
0
40
${t.h.toFixed(3)}
1
${t.text}`
}

export function buildDxf(schemes: Scheme[], roadLayer: { lines: DxfLine[]; yardLines: DxfLine[]; labels: DxfText[] }): string {
  const out: string[] = [dxfHeader()]
  for (const l of roadLayer.lines) out.push(lineCode(l))
  for (const l of roadLayer.yardLines) out.push(lineCode(l))
  for (const t of roadLayer.labels) out.push(textCode(t))

  schemes.forEach((scheme, si) => {
    const prefix = `${si + 1}_${scheme.kind.toUpperCase()}`
    for (const node of scheme.nodes) {
      const featLayer = `${prefix}_${node.kind === 'stair' ? 'STAIR' : 'RAMP'}`
      const fp = node.feature.verts.map((v) => v.p)
      for (let i = 0; i < fp.length; i++) {
        const a = fp[i]
        const b = fp[(i + 1) % fp.length]
        out.push(lineCode({ layer: featLayer, x1: a.x, y1: a.y, x2: b.x, y2: b.y }))
      }
      for (const [a, b] of node.ticks) {
        out.push(lineCode({ layer: `${prefix}_TICK`, x1: a.x, y1: a.y, x2: b.x, y2: b.y }))
      }
      const wp = node.wall.verts.map((v) => v.p)
      for (let i = 0; i < wp.length; i++) {
        const a = wp[i]
        const b = wp[(i + 1) % wp.length]
        out.push(lineCode({ layer: `${prefix}_WALL`, x1: a.x, y1: a.y, x2: b.x, y2: b.y }))
      }
      // 墙高标注 (挡墙每个顶点), 手改锁定点带 [锁]
      node.wall.verts.forEach((v, i) => {
        out.push(
          textCode({
            layer: `${prefix}_DIM`,
            x: v.p.x + 0.15,
            y: v.p.y + 0.15,
            h: 0.35,
            text: `H${node.wallHeights[i].toFixed(2)}${v.locked ? '[锁]' : ''}`
          })
        )
      })
      const c = node.feature.verts[0].p
      out.push(
        textCode({
          layer: `${prefix}_DIM`,
          x: c.x,
          y: c.y - 0.5,
          h: 0.4,
          text: `${node.upperNo}-${node.lowerNo} ${node.kind === 'stair' ? '台阶' : '斜坡+踏步'} R${node.riser.toFixed(2)} Δ${(node.rawDrop - node.roadGain).toFixed(2)}`
        })
      )
    }
  })
  out.push('0\nENDSEC\n0\nEOF')
  return out.join('\n')
}

/** 道路/院落底图 DXF 图元 (由 UI 层传入几何, 保持导出模块与 Pixi 解耦) */
export function baseDxfEntities(
  roads: { centerline: { x: number; y: number }[]; edges: { x: number; y: number }[][]; name: string }[],
  yards: { no: number; footprint: { x: number; y: number }[] }[]
) {
  const lines: DxfLine[] = []
  const yardLines: DxfLine[] = []
  const labels: DxfText[] = []
  for (const r of roads) {
    for (const pts of [r.centerline, ...r.edges]) {
      for (let i = 1; i < pts.length; i++) {
        lines.push({ layer: 'ROAD', x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y })
      }
    }
    labels.push({ layer: 'ROAD', x: r.centerline[0].x, y: r.centerline[0].y + 1, h: 0.8, text: r.name })
  }
  for (const yd of yards) {
    for (let i = 0; i < yd.footprint.length; i++) {
      const a = yd.footprint[i]
      const b = yd.footprint[(i + 1) % yd.footprint.length]
      yardLines.push({ layer: 'COURTYARD', x1: a.x, y1: a.y, x2: b.x, y2: b.y })
    }
    const c = yd.footprint[2]
    labels.push({ layer: 'COURTYARD', x: c.x, y: c.y, h: 0.7, text: `${yd.no}号院` })
  }
  return { lines, yardLines, labels }
}

export function buildProjectJson(
  seed: number,
  roads: ProjectFile['roads'],
  courtyards: ProjectFile['courtyards'],
  params: ProjectFile['params'],
  schemes: { id: string; name: string; kind: Scheme['kind']; seed: number; locks: Record<string, Record<string, Pt>> }[]
): ProjectFile {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    seed,
    roads,
    courtyards,
    params,
    schemes: schemes.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      seed: s.seed,
      locks: s.locks
    }))
  }
}

export function buildDimensionsCsv(schemes: Scheme[]): string {
  const rows: string[] = ['方案,节点,类型,台基高差m,路面升高m,处理高差m,踢面高m,水平投影m,内收m,锁定转角数']
  for (const s of schemes) {
    for (const n of s.nodes) {
      rows.push(
        [
          s.name,
          `${n.upperNo}-${n.lowerNo}`,
          n.kind === 'stair' ? '台阶' : '斜坡+踏步',
          n.rawDrop.toFixed(2),
          n.roadGain.toFixed(2),
          (n.rawDrop - n.roadGain).toFixed(2),
          n.riser.toFixed(3),
          (n.setback + n.flightRun + n.rampRun).toFixed(2),
          n.setback.toFixed(2),
          n.lockedCount
        ].join(',')
      )
    }
  }
  return '﻿' + rows.join('\n')
}

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
