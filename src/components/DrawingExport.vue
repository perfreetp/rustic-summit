<script setup lang="ts">
import { ref } from 'vue'
import { useProjectStore } from '../domain/store'
import { COMPONENT_LABEL, type SupportComponent } from '../domain/types'
import { profileAt, sampleProfile } from '../geometry/profile'
import { specName } from '../domain/rules'

const store = useProjectStore()
const project = store.project
const canvasRef = ref<HTMLCanvasElement | null>(null)

interface Row {
  code: string
  kind: string
  spec: string
  length: number
  spacing: string
  count: number
  note: string
}

function draw() {
  const canvas = canvasRef.value
  if (!canvas) return
  const W = 1100
  const H = 760
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = '#222'
  ctx.fillStyle = '#222'
  ctx.lineWidth = 1.5

  const p = project.value.profile
  const samples = sampleProfile(p, 120)
  const scale = 110 // px/m
  const cx = 330
  const baseY = 560

  const tx = (y: number) => cx + y * scale
  const ty = (z: number) => baseY - z * scale

  // 标题栏
  ctx.font = 'bold 20px sans-serif'
  ctx.fillText(`${project.value.name} — 支护装配大样（按断面）`, 30, 38)
  ctx.font = '12px sans-serif'
  ctx.fillText(`断面形式：${p.kind}  净宽 ${p.width}m  直墙高 ${p.wallHeight}m`, 30, 58)

  // 断面轮廓
  ctx.beginPath()
  samples.forEach((s, i) => {
    const x = tx(s.y)
    const y = ty(s.z)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.strokeStyle = '#111'
  ctx.lineWidth = 2.5
  ctx.stroke()
  // 底板线
  const left = samples[0]
  const right = samples[samples.length - 1]
  ctx.beginPath()
  ctx.moveTo(tx(left.y), ty(0))
  ctx.lineTo(tx(right.y), ty(0))
  ctx.stroke()

  // 在首排上标注代表性构件（取里程最小的每种位置）
  const rods = project.value.components.filter((c) => c.kind === 'bolt' || c.kind === 'cable')
  const firstStation = rods.length ? Math.min(...rods.map((r) => r.station)) : 0
  const shown = new Set<string>()
  for (const c of rods.filter((r) => Math.abs(r.station - firstStation) < 0.01)) {
    drawRod(ctx, c, tx, ty)
    shown.add(c.code)
  }
  // 钢棚/网示意（首件）
  const arch = project.value.components.find((c) => c.kind === 'arch')
  if (arch) {
    ctx.font = '11px sans-serif'
    ctx.fillStyle = '#b45309'
    ctx.fillText(`⊢ ${arch.code} 钢棚（棚距 ${arch.bay}m）沿轴向排开`, tx(-2.3), ty(p.wallHeight + 0.6))
  }
  const mesh = project.value.components.find((c) => c.kind === 'mesh')
  if (mesh) {
    ctx.fillStyle = '#15803d'
    ctx.fillText(`▦ ${mesh.code} 金属网贴轮廓满铺，片长 ${mesh.bay}m`, tx(0.4), ty(0.35))
  }

  // 尺寸标注：净宽
  ctx.strokeStyle = '#444'
  ctx.lineWidth = 1
  dimLine(ctx, tx(left.y), ty(0) + 34, tx(right.y), ty(0) + 34, `净宽 ${p.width.toFixed(1)} m`)
  // 直墙高
  dimLineV(ctx, tx(right.y) + 30, ty(0), tx(right.y) + 30, ty(p.wallHeight), `墙高 ${p.wallHeight.toFixed(1)} m`)

  // ---- 明细表 ----
  const rows = buildRows()
  const tableX = 640
  let tableY = 110
  ctx.font = 'bold 14px sans-serif'
  ctx.fillStyle = '#111'
  ctx.fillText('构件明细表', tableX, tableY - 12)
  const cols = [70, 60, 250, 70, 90, 50]
  const headers = ['编号', '类型', '规格', '长度(m)', '间排距(m)', '数量']
  drawTableHead(ctx, tableX, tableY, cols, headers)
  tableY += 26
  ctx.font = '11px sans-serif'
  for (const r of rows) {
    const vals = [r.code, r.kind, r.spec, r.length.toFixed(2), r.spacing, String(r.count)]
    drawTableRow(ctx, tableX, tableY, cols, vals, r.note === '违规')
    tableY += 24
  }

  // 图签
  ctx.strokeStyle = '#111'
  ctx.lineWidth = 1.2
  ctx.strokeRect(30, H - 90, W - 60, 60)
  ctx.font = '12px sans-serif'
  ctx.fillStyle = '#333'
  ctx.fillText(`工程：${project.value.name}`, 42, H - 68)
  ctx.fillText(`构件总数：${project.value.components.length}  违规：${project.value.components.filter((c) => c.issues.length).length}  冲突：${store.store.conflicts.length}`, 42, H - 48)
  ctx.fillText(`说明：1. 施工队按图中编号与明细表逐根装配；2. 手改构件以现场标定为准；3. 红色编号表示存在超限/碰撞，须先处理。`, 42, H - 36)
}

function drawRod(
  ctx: CanvasRenderingContext2D,
  c: SupportComponent,
  tx: (y: number) => number,
  ty: (z: number) => number
) {
  const at = profileAt(project.value.profile, c.s)
  const x0 = tx(at.y)
  const y0 = ty(at.z)
  const theta = (c.angleDeg * Math.PI) / 180
  // 法线在屏幕上的方向（y 向右，z 向上），杆体向围岩外画
  const nx = at.normal[1]
  const nz = at.normal[2]
  const txv = -nz
  const tzv = nx
  const dx = nx * Math.cos(theta) + txv * Math.sin(theta)
  const dz = nz * Math.cos(theta) + tzv * Math.sin(theta)
  const L = c.length * 110
  const x1 = x0 + dx * L
  const y1 = y0 - dz * L
  const bad = c.issues.length > 0
  ctx.strokeStyle = bad ? '#dc2626' : c.kind === 'cable' ? '#ca8a04' : '#2563eb'
  ctx.lineWidth = c.kind === 'cable' ? 1.6 : 2.2
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()
  // 托板
  ctx.fillStyle = ctx.strokeStyle
  ctx.beginPath()
  ctx.arc(x0, y0, 3, 0, Math.PI * 2)
  ctx.fill()
  // 编号
  ctx.font = '10px sans-serif'
  ctx.fillStyle = bad ? '#dc2626' : '#111'
  ctx.fillText(c.code, x1 + 3, y1)
}

function dimLine(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, text: string) {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.moveTo(x1, y1 - 5)
  ctx.lineTo(x1, y1 + 5)
  ctx.moveTo(x2, y2 - 5)
  ctx.lineTo(x2, y2 + 5)
  ctx.stroke()
  ctx.fillStyle = '#333'
  ctx.font = '11px sans-serif'
  ctx.fillText(text, (x1 + x2) / 2 - 36, y1 - 6)
}

function dimLineV(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, text: string) {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.moveTo(x1 - 5, y1)
  ctx.lineTo(x1 + 5, y1)
  ctx.moveTo(x2 - 5, y2)
  ctx.lineTo(x2 + 5, y2)
  ctx.stroke()
  ctx.save()
  ctx.translate(x1 + 10, (y1 + y2) / 2)
  ctx.rotate(-Math.PI / 2)
  ctx.fillStyle = '#333'
  ctx.font = '11px sans-serif'
  ctx.fillText(text, -30, 0)
  ctx.restore()
}

function drawTableHead(ctx: CanvasRenderingContext2D, x: number, y: number, cols: number[], headers: string[]) {
  ctx.fillStyle = '#e5e7eb'
  ctx.fillRect(x, y, cols.reduce((a, b) => a + b, 0), 26)
  ctx.strokeStyle = '#333'
  ctx.strokeRect(x, y, cols.reduce((a, b) => a + b, 0), 26)
  let cx2 = x
  ctx.fillStyle = '#111'
  ctx.font = 'bold 11px sans-serif'
  headers.forEach((h, i) => {
    ctx.strokeRect(cx2, y, cols[i], 26)
    ctx.fillText(h, cx2 + 5, y + 17)
    cx2 += cols[i]
  })
}

function drawTableRow(ctx: CanvasRenderingContext2D, x: number, y: number, cols: number[], vals: string[], bad: boolean) {
  ctx.strokeStyle = '#555'
  const totalW = cols.reduce((a, b) => a + b, 0)
  ctx.strokeRect(x, y, totalW, 24)
  let cx2 = x
  ctx.fillStyle = bad ? '#dc2626' : '#222'
  ctx.font = '10.5px sans-serif'
  vals.forEach((v, i) => {
    ctx.strokeRect(cx2, y, cols[i], 24)
    ctx.fillText(v.length > 26 ? v.slice(0, 25) + '…' : v, cx2 + 4, y + 16)
    cx2 += cols[i]
  })
}

function buildRows(): Row[] {
  // 同规格构件合并统计，编号取首件
  const groups = new Map<string, { c: SupportComponent; count: number }>()
  for (const c of project.value.components) {
    const key = `${c.kind}|${c.specId}|${c.spacing}|${c.rowSpacing}`
    const g = groups.get(key)
    if (g) g.count++
    else groups.set(key, { c, count: 1 })
  }
  return [...groups.values()].map(({ c, count }) => ({
    code: c.code,
    kind: COMPONENT_LABEL[c.kind],
    spec: specName(project.value.specs, c.specId),
    length: c.length,
    spacing: `${c.spacing.toFixed(2)}/${c.rowSpacing.toFixed(2)}`,
    count,
    note: c.issues.length ? '违规' : ''
  }))
}

function download() {
  draw()
  const canvas = canvasRef.value!
  const a = document.createElement('a')
  a.download = `${project.value.name}-支护装配大样.png`
  a.href = canvas.toDataURL('image/png')
  a.click()
}
</script>

<template>
  <div class="card">
    <h3>支护装配大样</h3>
    <p class="hint">按当前断面生成带构件编号、规格、数量的施工大样，可下载 PNG 交施工队按图装配。</p>
    <button @click="draw">生成大样预览</button>
    <button class="ghost" @click="download">下载 PNG</button>
    <div style="overflow:auto;margin-top:10px;max-height:60vh;border:1px solid var(--border)">
      <canvas ref="canvasRef" style="width:100%;background:#fff"></canvas>
    </div>
  </div>
</template>
