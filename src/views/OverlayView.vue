<template>
  <div class="view-wrap">
    <aside class="panel" style="width: 210px">
      <div class="group">
        <div class="group-title">工具</div>
        <div class="btn-col">
          <button :class="{ on: tool === 'select' }" @click="setTool('select')">选择 / 拖动标记</button>
          <button :class="{ on: tool === 'brush' }" @click="setTool('brush')">错位笔刷</button>
          <button :class="{ on: tool === 'pan' }" @click="setTool('pan')">平移画布</button>
        </div>
        <div class="hint">滚轮缩放;选择模式下拖动笔划,蒙版与标注随选区一起移动。</div>
      </div>
      <div class="group">
        <div class="group-title">楼层</div>
        <select :value="floor" @change="switchFloor(Number($event.target.value))">
          <option v-for="f in SURVEY.floors - 1" :key="f" :value="f">{{ f }}F(叠合 {{ f + 1 }}F 户界)</option>
        </select>
        <div class="hint">翻层比对时,各层笔划标记分别保留。</div>
        <button style="width: 100%; margin-top: 6px" @click="resetView">复位视图</button>
      </div>
      <div class="group">
        <div class="group-title">笔刷</div>
        <div style="display: flex; gap: 8px; align-items: center">
          <input type="color" v-model="brushColor" style="width: 42px; height: 30px; padding: 0; border: 1px solid #c0ccda" />
          <input type="range" min="2" max="14" step="1" v-model.number="brushWidth" style="flex: 1" />
          <span style="font-size: 12px; width: 22px">{{ brushWidth }}</span>
        </div>
        <div class="btn-col" style="margin-top: 8px">
          <button @click="undo" :disabled="undoEmpty">撤销一笔 (Ctrl+Z)</button>
          <button @click="redo" :disabled="redoEmpty">重做 (Ctrl+Y)</button>
        </div>
      </div>
      <div class="group" v-if="selectedMark">
        <div class="group-title">标注选中笔划</div>
        <input type="text" v-model="labelDraft" placeholder="如:东墙东偏 0.6m(半墙)" @keyup.enter="applyLabel" />
        <button style="width: 100%; margin-top: 6px" @click="applyLabel">写入标注</button>
      </div>
      <div class="group">
        <div class="group-title">成果提交</div>
        <div class="btn-col">
          <button class="primary" @click="exportPNG">导出叠合图 PNG</button>
          <button class="primary" @click="exportJSON">导出标记 JSON</button>
        </div>
        <div class="hint">提交规划与征收部门,用于面积核定与补偿测算。</div>
      </div>
    </aside>

    <div class="canvas-host">
      <canvas ref="cvs"></canvas>
    </div>

    <aside class="panel right" style="width: 330px">
      <div class="group">
        <div class="group-title">逐户核对({{ floor }}F 户体块 vs {{ floor + 1 }}F 户界)</div>
        <table class="check">
          <thead>
            <tr><th>户室编码</th><th>户</th><th>偏移情况</th><th>结论</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in checkRows" :key="r.code" :class="{ bad: r.misaligned }" @click="focusUnit(r)">
              <td>{{ r.code }}</td>
              <td>{{ r.name }}</td>
              <td>{{ r.desc }}</td>
              <td><span class="tag" :class="r.misaligned ? 'bad' : 'ok'">{{ r.misaligned ? '错位' : '对齐' }}</span></td>
            </tr>
          </tbody>
        </table>
        <div class="hint">点击行定位到该户。</div>
      </div>
      <div class="group">
        <div class="group-title">错位标记({{ markList.length }})</div>
        <ul class="mark-list">
          <li v-for="m in markList" :key="m.id" @click="selectMark(m)">
            {{ m.label || '未标注' }}<span class="u">{{ m.unit }}</span>
          </li>
          <li v-if="!markList.length" style="color: #97a8b8; border: none">暂无,用笔刷圈出错位处</li>
        </ul>
      </div>
    </aside>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Canvas, PencilBrush, Polygon, Path, Group, FabricText, Point } from 'fabric'
import { SURVEY, getFloorPlan, compareFloors, polygonCentroid } from '../data/building'
import { store } from '../store'

const cvs = ref(null)
const floor = ref(store.currentFloor)
const tool = ref('brush')
const brushColor = ref('#d63031')
const brushWidth = ref(4)
const labelDraft = ref('')
const selectedMark = ref(null)
const markList = ref([])
const undoEmpty = ref(true)
const redoEmpty = ref(true)

const checkRows = computed(() => compareFloors(floor.value))

// 平面坐标换算:米 → 画布像素
const S = 34, OX = 110, OY = 120
const toPx = ([x, y]) => ({ x: OX + x * S, y: OY + y * S })

let canvas = null
let markSeq = 0
const marksByFloor = {}          // 每层的笔划与重做栈,翻层不丢
const bucket = () => (marksByFloor[floor.value] ??= { marks: [], redo: [] })
let unitPolys = {}               // 当前层户体块对象,用于定位闪烁

// ---------- 静态图层(当前层实色体块 + 上一层半透明描边户界 + 户室编码) ----------
function buildStatic() {
  canvas.clear()
  canvas.backgroundColor = '#fafbfc'
  unitPolys = {}
  const staticOpts = { selectable: false, evented: false, objectCaching: true }

  // 底层:当前层户体块,实色
  for (const u of getFloorPlan(floor.value)) {
    const p = new Polygon(u.polygon.map(toPx), {
      ...staticOpts, fill: u.color, opacity: 0.88, stroke: '#2c3e50', strokeWidth: 1.5,
    })
    canvas.add(p)
    unitPolys[u.code] = p
    const [cx, cy] = polygonCentroid(u.polygon)
    const t = toPx([cx, cy])
    canvas.add(new FabricText(u.code, {
      ...staticOpts, left: t.x, top: t.y, originX: 'center', originY: 'center',
      fontSize: 15, fontWeight: 'bold', fill: '#ffffff',
      backgroundColor: 'rgba(0,0,0,.45)', padding: 4,
    }))
  }

  // 中层:上一层户界,半透明描边叠合
  for (const u of getFloorPlan(floor.value + 1)) {
    canvas.add(new Polygon(u.polygon.map(toPx), {
      ...staticOpts, fill: '', stroke: u.color, strokeWidth: 3,
      opacity: 0.55, strokeDashArray: [12, 7],
    }))
    const [cx, cy] = polygonCentroid(u.polygon)
    const t = toPx([cx, cy])
    canvas.add(new FabricText(`↑${u.code}`, {
      ...staticOpts, left: t.x, top: t.y + 18, originX: 'center',
      fontSize: 11, fill: u.color, opacity: 0.9,
      backgroundColor: 'rgba(255,255,255,.75)', padding: 2,
    }))
  }

  canvas.add(new FabricText(
    `实色体块 = ${floor.value}F(当前层)   半透明描边 = ${floor.value + 1}F(上一层户界)   单位:米`,
    { ...staticOpts, left: 16, top: 14, fontSize: 13, fill: '#6b7a8a' }
  ))

  // 本层已圈笔划重新上布
  for (const g of bucket().marks) {
    canvas.add(g)
    if (g.labelObj) canvas.add(g.labelObj)
  }
  applyToolState()
  canvas.requestRenderAll()
}

// ---------- 笔刷:落笔跟手 + 蒙版随选区 ----------
function onPathCreated({ path }) {
  // 自由绘制的笔划先落在 Fabric 上画布层,这里取下并包成 笔划+蒙版 的组
  canvas.remove(path)
  path.set({ strokeLineCap: 'round', strokeLineJoin: 'round', objectCaching: true })
  // 蒙版:同路径加宽低透明描边,与笔划编组 —— 拖动选区时蒙版严格跟随,不跑偏
  const mask = new Path(path.path, {
    left: path.left, top: path.top,
    stroke: path.stroke, strokeWidth: path.strokeWidth + 26,
    opacity: 0.16, fill: '',
    strokeLineCap: 'round', strokeLineJoin: 'round',
  })
  const grp = new Group([mask, path], {
    hasControls: false, hasBorders: true, borderColor: '#d63031',
    lockRotation: true, lockScalingX: true, lockScalingY: true, // 只允许拖动调整
  })
  grp.markId = ++markSeq
  grp.label = ''
  const b = grp.getBoundingRect()
  grp.unitCode = unitOfPoint(b.left + b.width / 2, b.top + b.height / 2)
  canvas.add(grp)

  const bk = bucket()
  bk.marks.push(grp)
  bk.redo.length = 0 // 新笔划清空重做栈
  syncFlags()
  refreshMarkList()
  canvas.requestRenderAll()
}

// 笔划中心落到哪一户(用于标记归属与导出)
function unitOfPoint(px, py) {
  const mx = (px - OX) / S, my = (py - OY) / S
  let best = null, bestD = Infinity
  for (const u of getFloorPlan(floor.value)) {
    const [cx, cy] = polygonCentroid(u.polygon)
    const d = (cx - mx) ** 2 + (cy - my) ** 2
    if (d < bestD) { bestD = d; best = u.code }
  }
  return best
}

// ---------- 撤销 / 重做(按笔划,只回退最近一笔) ----------
function undo() {
  const bk = bucket()
  const g = bk.marks.pop()
  if (!g) return
  bk.redo.push(g)
  canvas.remove(g)
  if (g.labelObj) canvas.remove(g.labelObj)
  if (selectedMark.value === g) selectedMark.value = null
  syncFlags(); refreshMarkList()
  canvas.requestRenderAll()
}

function redo() {
  const bk = bucket()
  const g = bk.redo.pop()
  if (!g) return
  bk.marks.push(g)
  canvas.add(g)
  if (g.labelObj) canvas.add(g.labelObj)
  syncFlags(); refreshMarkList()
  canvas.requestRenderAll()
}

function syncFlags() {
  undoEmpty.value = bucket().marks.length === 0
  redoEmpty.value = bucket().redo.length === 0
}

function refreshMarkList() {
  markList.value = bucket().marks.map((g) => ({ id: g.markId, label: g.label, unit: g.unitCode, ref: g }))
}

// ---------- 工具切换 ----------
function setTool(t) {
  tool.value = t
  applyToolState()
}

function applyToolState() {
  const t = tool.value
  canvas.isDrawingMode = t === 'brush'
  // 笔刷/平移时跳过对象命中检测,多图层大画布下移动不卡
  canvas.skipTargetFind = t !== 'select'
  canvas.defaultCursor = t === 'pan' ? 'grab' : 'default'
  canvas.selection = false
  for (const g of bucket().marks) {
    g.selectable = g.evented = t === 'select'
  }
  if (t !== 'select') {
    canvas.discardActiveObject()
    selectedMark.value = null
  }
  canvas.requestRenderAll()
}

// ---------- 标注 ----------
function applyLabel() {
  const g = selectedMark.value
  if (!g) return
  g.label = labelDraft.value.trim()
  if (!g.labelObj) {
    g.ldx = 0
    g.ldy = -26
    g.labelObj = new FabricText(g.label || ' ', {
      fontSize: 13, fill: '#ffffff', backgroundColor: 'rgba(214,48,49,.92)',
      padding: 4, selectable: false, evented: false,
    })
    canvas.add(g.labelObj)
  } else {
    g.labelObj.set('text', g.label || ' ')
  }
  g.labelObj.set({ left: g.left + g.ldx, top: g.top + g.ldy })
  refreshMarkList()
  canvas.requestRenderAll()
}

// 拖动笔划时,标注文本跟随选区(蒙版在组内,天然跟随)
function onObjectMoving(e) {
  const g = e.target
  if (g && g.labelObj) {
    g.labelObj.set({ left: g.left + g.ldx, top: g.top + g.ldy })
  }
}

// ---------- 逐户核对定位 ----------
function focusUnit(row) {
  const p = unitPolys[row.code]
  if (!p) return
  const b = p.getBoundingRect()
  const z = Math.min(
    Math.max(Math.min(canvas.width / b.width, canvas.height / b.height) * 0.5, 1),
    3
  )
  canvas.zoomToPoint(new Point(b.left + b.width / 2, b.top + b.height / 2), z)
  // 闪烁提示
  let n = 0
  const timer = setInterval(() => {
    p.set('opacity', p.opacity > 0.5 ? 0.3 : 0.88)
    canvas.requestRenderAll()
    if (++n > 5) {
      clearInterval(timer)
      p.set('opacity', 0.88)
      canvas.requestRenderAll()
    }
  }, 160)
}

function selectMark(m) {
  setTool('select')
  canvas.setActiveObject(m.ref)
  selectedMark.value = m.ref
  labelDraft.value = m.ref.label || ''
  canvas.requestRenderAll()
}

// ---------- 楼层切换(翻层比对,各层标记独立保留) ----------
function switchFloor(f) {
  floor.value = f
  store.currentFloor = f
  selectedMark.value = null
  labelDraft.value = ''
  buildStatic()
  syncFlags()
  refreshMarkList()
  resetView()
}

function resetView() {
  canvas.setViewportTransform([1, 0, 0, 1, 0, 0])
  canvas.requestRenderAll()
}

// ---------- 导出 ----------
function download(href, name) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.click()
}

function exportPNG() {
  download(
    canvas.toDataURL({ format: 'png', multiplier: 2 }),
    `叠合核对_${SURVEY.project}_${floor.value}F_vs_${floor.value + 1}F.png`
  )
}

function exportJSON() {
  const floorsOut = Object.entries(marksByFloor).map(([f, bk]) => ({
    floor: Number(f),
    compareWith: Number(f) + 1,
    checks: compareFloors(Number(f)).map(({ code, unitName, name, misaligned, desc }) => ({ code, unitName, name, misaligned, desc })),
    marks: bk.marks.map((g) => {
      const b = g.getBoundingRect()
      return {
        id: g.markId,
        label: g.label,
        unit: g.unitCode,
        bounds: { x: +b.left.toFixed(1), y: +b.top.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) },
      }
    }),
  }))
  const payload = {
    project: SURVEY.project,
    reportNo: SURVEY.reportNo,
    purpose: '规划与征收部门面积核定与补偿测算',
    exportedAt: new Date().toISOString(),
    floors: floorsOut,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  download(URL.createObjectURL(blob), `错位标记_${SURVEY.project}.json`)
}

// ---------- 缩放 / 平移 ----------
function onWheel(opt) {
  const e = opt.e
  e.preventDefault()
  e.stopPropagation()
  const z = Math.min(Math.max(canvas.getZoom() * 0.999 ** e.deltaY, 0.4), 4)
  canvas.zoomToPoint(new Point(e.offsetX, e.offsetY), z)
}

let panning = false
function onMouseDown() {
  if (tool.value === 'pan') {
    panning = true
    canvas.defaultCursor = 'grabbing'
  }
}
function onMouseMove(e) {
  if (!panning) return
  const v = canvas.viewportTransform
  v[4] += e.e.movementX
  v[5] += e.e.movementY
  canvas.requestRenderAll()
}
function onMouseUp() {
  if (panning) {
    panning = false
    canvas.defaultCursor = tool.value === 'pan' ? 'grab' : 'default'
  }
}

function onKeydown(e) {
  if (store.view !== 'overlay') return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
  if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo() }
}

onMounted(() => {
  canvas = new Canvas(cvs.value, {
    width: 1060,
    height: 640,
    renderOnAddRemove: false,   // 批量加对象不逐次重绘
    selection: false,
    enableRetinaScaling: false, // 大画布多图层下保证帧率
    preserveObjectStacking: true,
    stopContextMenu: true,
  })
  // 笔刷:decimate 抽稀采样点,长笔划也流畅跟手
  canvas.freeDrawingBrush = new PencilBrush(canvas)
  canvas.freeDrawingBrush.decimate = 1.2
  canvas.freeDrawingBrush.color = brushColor.value
  canvas.freeDrawingBrush.width = brushWidth.value

  canvas.on('path:created', onPathCreated)
  canvas.on('object:moving', onObjectMoving)
  canvas.on('mouse:wheel', onWheel)
  canvas.on('mouse:down', onMouseDown)
  canvas.on('mouse:move', onMouseMove)
  canvas.on('mouse:up', onMouseUp)
  canvas.on('selection:created', (e) => {
    selectedMark.value = e.selected?.[0] ?? null
    labelDraft.value = selectedMark.value?.label || ''
  })
  canvas.on('selection:updated', (e) => {
    selectedMark.value = e.selected?.[0] ?? null
    labelDraft.value = selectedMark.value?.label || ''
  })
  canvas.on('selection:cleared', () => { selectedMark.value = null })

  window.addEventListener('keydown', onKeydown)
  buildStatic()
  syncFlags()
})

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

watch(brushColor, (c) => { if (canvas) canvas.freeDrawingBrush.color = c })
watch(brushWidth, (w) => { if (canvas) canvas.freeDrawingBrush.width = w })
// 从剖切页带层进入
watch(() => store.view, (v) => {
  if (v === 'overlay' && floor.value !== store.currentFloor) switchFloor(store.currentFloor)
})
</script>
