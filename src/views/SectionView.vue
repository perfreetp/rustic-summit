<template>
  <div class="view-wrap">
    <aside class="panel" style="width: 240px">
      <div class="group">
        <div class="group-title">竣工测绘报告</div>
        <div class="kv">
          <div>项目:<b>{{ SURVEY.project }}</b></div>
          <div>报告编号:<b>{{ SURVEY.reportNo }}</b></div>
          <div>外轮廓:<b>{{ SURVEY.width }}m × {{ SURVEY.depth }}m</b></div>
          <div>层高:<b>{{ SURVEY.floorHeight }}m</b></div>
          <div>层数:<b>地上 {{ SURVEY.floors }} 层</b></div>
          <div>分户墙厚:<b>{{ SURVEY.wallThickness }}m</b></div>
        </div>
      </div>
      <div class="group">
        <div class="group-title">剖切面位置(当前层)</div>
        <div class="floor-btns">
          <button
            v-for="f in SURVEY.floors"
            :key="f"
            :class="{ on: store.cutFloor === f }"
            @click="store.cutFloor = f"
          >{{ f }}F</button>
        </div>
        <div class="hint">也可直接在图上拖动红色剖切面,松手后吸附到最近层界。剖切面以上体块转为线框,当前层户体块实色显示。</div>
      </div>
      <div class="group">
        <button class="primary" style="width: 100%" @click="gotoOverlay">
          进入叠合核对({{ store.cutFloor }}F vs {{ Math.min(store.cutFloor + 1, SURVEY.floors) }}F)→
        </button>
      </div>
    </aside>
    <div class="canvas-host">
      <canvas ref="cvs"></canvas>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue'
import { Canvas, Polygon, FabricText } from 'fabric'
import { SURVEY, getFloorPlan, polygonCentroid } from '../data/building'
import { store } from '../store'

const cvs = ref(null)
let canvas = null

// 等轴测投影参数
const S = 15                 // px / m
const OX = 500, OY = 330     // 投影原点(屏幕坐标)
const COS30 = 0.866, SIN30 = 0.5
const FH = SURVEY.floorHeight
const W = SURVEY.width, D = SURVEY.depth

const iso = (x, y, z) => [OX + (x - y) * COS30 * S, OY + (x + y) * SIN30 * S - z * S]
const toPts = (arr) => arr.map(([x, y]) => ({ x, y }))

let cutPlane = null

function draw() {
  canvas.clear()
  canvas.backgroundColor = '#f4f6f8'
  const cut = store.cutFloor

  for (let f = 1; f <= SURVEY.floors; f++) {
    const z0 = (f - 1) * FH, z1 = f * FH
    const top = toPts([iso(0, 0, z1), iso(W, 0, z1), iso(W, D, z1), iso(0, D, z1)])
    const faceX = toPts([iso(W, 0, z0), iso(W, D, z0), iso(W, D, z1), iso(W, 0, z1)])
    const faceY = toPts([iso(0, D, z0), iso(W, D, z0), iso(W, D, z1), iso(0, D, z1)])
    const base = { selectable: false, evented: false, strokeLineJoin: 'round' }

    if (f < cut) {
      // 剖切面以下:实心灰体块
      canvas.add(new Polygon(faceY, { ...base, fill: '#aeb9c4', stroke: '#8d99a6', strokeWidth: 1 }))
      canvas.add(new Polygon(faceX, { ...base, fill: '#9aa7b4', stroke: '#8d99a6', strokeWidth: 1 }))
      canvas.add(new Polygon(top, { ...base, fill: '#c3ccd5', stroke: '#8d99a6', strokeWidth: 1 }))
    } else if (f === cut) {
      // 当前层:户体块实色,按户分色
      canvas.add(new Polygon(faceY, { ...base, fill: '#e8dfd2', stroke: '#b9ac96', strokeWidth: 1 }))
      canvas.add(new Polygon(faceX, { ...base, fill: '#ddd2c0', stroke: '#b9ac96', strokeWidth: 1 }))
      for (const u of getFloorPlan(f)) {
        const pts = toPts(u.polygon.map(([x, y]) => iso(x, y, z1)))
        canvas.add(new Polygon(pts, { ...base, fill: u.color, opacity: 0.95, stroke: '#2c3e50', strokeWidth: 1.2 }))
        const [cx, cy] = polygonCentroid(u.polygon)
        const [tx, ty] = iso(cx, cy, z1)
        canvas.add(new FabricText(u.code, {
          left: tx, top: ty, originX: 'center', originY: 'center',
          fontSize: 12, fontWeight: 'bold', fill: '#ffffff',
          backgroundColor: 'rgba(0,0,0,.45)', padding: 3,
          selectable: false, evented: false,
        }))
      }
    } else {
      // 剖切面以上:线框
      const wire = { ...base, fill: 'rgba(140,150,160,0.04)', stroke: 'rgba(110,120,130,0.55)', strokeWidth: 1, strokeDashArray: [6, 4] }
      canvas.add(new Polygon(faceY, wire))
      canvas.add(new Polygon(faceX, wire))
      canvas.add(new Polygon(top, wire))
    }

    // 层号标注(可点击定位剖切面)
    const [lx, ly] = iso(-2.2, D, (z0 + z1) / 2)
    const lab = new FabricText(`${f}F`, {
      left: lx, top: ly, originX: 'center', originY: 'center',
      fontSize: 13, fill: f === cut ? '#d63031' : '#7f8c9b',
      fontWeight: f === cut ? 'bold' : 'normal',
      selectable: false, hoverCursor: 'pointer',
    })
    lab.on('mousedown', () => { store.cutFloor = f })
    canvas.add(lab)
  }

  // 层高标注
  const [hx, hy] = iso(W + 1.6, 0, (cut - 1) * FH)
  const [hx2, hy2] = iso(W + 1.6, 0, cut * FH)
  canvas.add(new FabricText(`层高 ${FH}m`, {
    left: (hx + hx2) / 2 + 6, top: (hy + hy2) / 2, originY: 'center',
    fontSize: 12, fill: '#7f8c9b', selectable: false, evented: false,
  }))

  // 红色剖切面(可上下拖动,松手吸附到层界)
  const z = cut * FH
  const m = 2 // 平面外扩
  cutPlane = new Polygon(
    toPts([iso(-m, -m, z), iso(W + m, -m, z), iso(W + m, D + m, z), iso(-m, D + m, z)]),
    {
      fill: 'rgba(231,76,60,0.16)', stroke: '#e74c3c', strokeWidth: 1.5, strokeDashArray: [10, 6],
      hasControls: false, hasBorders: false, lockMovementX: true,
      hoverCursor: 'ns-resize', perPixelTargetFind: false,
    }
  )
  canvas.add(cutPlane)
  canvas.requestRenderAll()
}

// 剖切面多边形 top 与切割高度的换算:top(z) = OY - m*SIN30*S - z*S
const planeTopForZ = (z) => OY - 2 * SIN30 * S - z * S
const zForPlaneTop = (top) => (OY - 2 * SIN30 * S - top) / S

function onPlaneMoving(e) {
  const t = e.target
  if (t !== cutPlane) return
  const min = planeTopForZ(SURVEY.floors * FH)
  const max = planeTopForZ(FH)
  t.set('top', Math.min(Math.max(t.top, min), max))
}

function onPlaneModified(e) {
  const t = e.target
  if (t !== cutPlane) return
  const z = zForPlaneTop(t.top)
  const f = Math.min(Math.max(Math.round(z / FH), 1), SURVEY.floors)
  store.cutFloor = f // watch 触发重绘,平面吸附到层界
}

function gotoOverlay() {
  store.currentFloor = Math.min(store.cutFloor, SURVEY.floors - 1)
  store.view = 'overlay'
}

onMounted(() => {
  canvas = new Canvas(cvs.value, {
    width: 1020,
    height: 660,
    renderOnAddRemove: false, // 批量添加后手动渲染,避免逐对象重绘
    selection: false,
    enableRetinaScaling: false,
  })
  canvas.on('object:moving', onPlaneMoving)
  canvas.on('object:modified', onPlaneModified)
  draw()
})

watch(() => store.cutFloor, () => { if (canvas) draw() })
watch(() => store.view, (v) => { if (v === 'section' && canvas) draw() })
</script>
