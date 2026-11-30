<script setup lang="ts">
/**
 * 应用主界面: 选路 → 沿路读高差 → 参数化生成 → 手改挡墙 →
 * 双方案比对 → 种子复现 → 纵坡联动重算 → 导出放线成果
 */
import { computed, reactive, ref } from 'vue'
import PlanCanvas from './components/PlanCanvas.vue'
import ElevationProfile from './components/ElevationProfile.vue'
import type { NodeParams, Pt, Scheme } from './types.ts'
import type { StageView as StageViewLike } from './lib/PlanStage.ts'
import { buildSampleData } from './lib/sampleData.ts'
import { defaultParams, generateScheme, nodeSummaries } from './lib/generator.ts'
import { hashString } from './lib/rng.ts'
import { baseDxfEntities, buildDimensionsCsv, buildDxf, buildProjectJson, downloadText } from './lib/exporter.ts'
import { roadEdges } from './lib/geometry.ts'

const sample = buildSampleData()
const roads = reactive(structuredClone(sample.roads))
const courtyards = reactive(structuredClone(sample.courtyards))

const seed = ref(20260601)
const activeRoadId = ref(roads[0].id)
const selectedNodeId = ref<string | null>(null)
const viewMode = ref<'single' | 'compare'>('single')

const summaries = computed(() => nodeSummaries(roads, courtyards))

// 节点参数 (两种方案共享踏步参数; 斜坡比仅 ramp 方案使用)
const paramsMap = reactive<Record<string, NodeParams>>({})
for (const s of summaries.value) paramsMap[s.id] = defaultParams()

// 手改锁定按方案分别保存
const locksA = ref<Record<string, Record<string, Pt>>>({})
const locksB = ref<Record<string, Record<string, Pt>>>({})
// 纵坡调整后, 手改过被保留的节点 (用于"标出来不覆盖")
const preservedAfterSlope = ref<Record<string, string[]>>({ A: [], B: [] })

const schemeA = computed<Scheme>(() =>
  generateScheme('A', '方案甲 · 全台阶', 'stair', seed.value, {
    roads,
    courtyards,
    params: paramsMap,
    locks: locksA.value
  })
)
const schemeB = computed<Scheme>(() =>
  generateScheme('B', '方案乙 · 斜坡+两级踏步', 'ramp', seed.value, {
    roads,
    courtyards,
    params: paramsMap,
    locks: locksB.value
  })
)

const activeRoad = computed(() => roads.find((r) => r.id === activeRoadId.value)!)
const selectedSummary = computed(() => summaries.value.find((s) => s.id === selectedNodeId.value) ?? null)
const selectedGenA = computed(() => schemeA.value.nodes.find((n) => n.id === selectedNodeId.value) ?? null)
const selectedGenB = computed(() => schemeB.value.nodes.find((n) => n.id === selectedNodeId.value) ?? null)

// ---------- 挡墙转角手改 ----------
function onVertexDrag(which: 'A' | 'B', nodeId: string, vertexId: string, p: Pt) {
  const store = which === 'A' ? locksA : locksB
  store.value = {
    ...store.value,
    [nodeId]: { ...(store.value[nodeId] ?? {}), [vertexId]: { x: round3(p.x), y: round3(p.y) } }
  }
}
function onUnlock(which: 'A' | 'B', nodeId: string, vertexId: string) {
  const store = which === 'A' ? locksA : locksB
  const nodeLocks = { ...(store.value[nodeId] ?? {}) }
  delete nodeLocks[vertexId]
  store.value = { ...store.value, [nodeId]: nodeLocks }
}
function clearNodeLocks(which: 'A' | 'B', nodeId: string) {
  const store = which === 'A' ? locksA : locksB
  const next = { ...store.value }
  delete next[nodeId]
  store.value = next
}
function lockCount(which: 'A' | 'B', nodeId: string) {
  return Object.keys((which === 'A' ? locksA.value : locksB.value)[nodeId] ?? {}).length
}

// ---------- 视角联动 ----------
const syncedView = ref<StageViewLike | null>(null)
function onViewChange(v: StageViewLike) {
  syncedView.value = v
}

// ---------- 种子复现校验 ----------
const reproSig = ref<{ seed: number; sig: string } | null>(null)
const reproResult = ref<string>('')
function signature(s: Scheme): string {
  const body = s.nodes
    .map((n) => {
      const f = n.feature.verts.map((v) => `${v.p.x.toFixed(3)},${v.p.y.toFixed(3)}`).join('|')
      const w = n.wall.verts.map((v) => `${v.p.x.toFixed(3)},${v.p.y.toFixed(3)}`).join('|')
      return `${n.id}:${f}:${w}`
    })
    .join(';;')
  return hashString(body + s.seed).toString(16)
}
function captureSignature() {
  reproSig.value = { seed: seed.value, sig: signature(schemeA.value) }
  reproResult.value = `已封存种子 ${seed.value} 的轮廓签名 ${reproSig.value.sig}`
}
function verifySignature() {
  if (!reproSig.value) return
  const now = signature(schemeA.value)
  reproResult.value =
    now === reproSig.value.sig && seed.value === reproSig.value.seed
      ? `✓ 复现一致 (签名 ${now})，同种子同参数生成结果逐点相同，可交施工方复现`
      : `✗ 与封存签名不一致 (封存 ${reproSig.value.sig} / 当前 ${now})，参数或种子已变化`
}

// ---------- 纵坡联动 ----------
const slopeDraft = ref(activeRoad.value.slopePct)
function applySlope() {
  const before = activeRoad.value.slopePct
  activeRoad.value.slopePct = slopeDraft.value
  preservedAfterSlope.value = {
    A: schemeA.value.nodes.filter((n) => n.lockedCount > 0).map((n) => n.id),
    B: schemeB.value.nodes.filter((n) => n.lockedCount > 0).map((n) => n.id)
  }
  reproResult.value = `纵坡 ${before.toFixed(1)}% → ${slopeDraft.value.toFixed(1)}%，沿路节点已重算；手改转角保留并标出`
}
function isPreserved(which: 'A' | 'B', nodeId: string) {
  return preservedAfterSlope.value[which].includes(nodeId)
}

// ---------- 导出 ----------
function exportDxf() {
  const base = baseDxfEntities(
    roads.map((r) => ({
      name: r.name,
      centerline: r.centerline,
      edges: [roadEdges(r, 2).left, roadEdges(r, 2).right]
    })),
    courtyards.map((c) => ({ no: c.no, footprint: c.footprint }))
  )
  downloadText('村道整治_台阶挡墙放线.dxf', buildDxf([schemeA.value, schemeB.value], base), 'application/dxf')
}
function exportJson() {
  const project = buildProjectJson(
    seed.value,
    roads,
    courtyards,
    paramsMap,
    [
      { id: 'A', name: schemeA.value.name, kind: 'stair', seed: seed.value, locks: locksA.value },
      { id: 'B', name: schemeB.value.name, kind: 'ramp', seed: seed.value, locks: locksB.value }
    ]
  )
  downloadText('台基整治工程_复现工程.json', JSON.stringify(project, null, 2), 'application/json')
}
function exportCsv() {
  downloadText('台阶挡墙尺寸表.csv', buildDimensionsCsv([schemeA.value, schemeB.value]), 'text/csv')
}
function onImportJson(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    try {
      const proj = JSON.parse(String(reader.result))
      seed.value = proj.seed
      Object.assign(roads[0], proj.roads[0])
      slopeDraft.value = roads[0].slopePct
      if (proj.params) Object.assign(paramsMap, proj.params)
      const findLocks = (id: string) => proj.schemes?.find((s: { id: string }) => s.id === id)?.locks ?? {}
      locksA.value = findLocks('A')
      locksB.value = findLocks('B')
      reproResult.value = '工程文件已导入，按种子与参数重新生成并还原手改锁定点'
    } catch {
      reproResult.value = '✗ 工程文件解析失败'
    }
  }
  reader.readAsText(file)
  input.value = ''
}

function round3(v: number) {
  return Math.round(v * 1000) / 1000
}

const step = ref(1)
const steps = [
  { n: 1, t: '选村道' },
  { n: 2, t: '读高差' },
  { n: 3, t: '参数生成' },
  { n: 4, t: '挡墙手改' },
  { n: 5, t: '方案比对' },
  { n: 6, t: '复现/纵坡/导出' }
]
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">院落台基地貌整治 · 台阶挡墙程序化设计</div>
      <nav class="stepper">
        <button
          v-for="s in steps"
          :key="s.n"
          class="step-chip"
          :class="{ on: step === s.n, done: step > s.n }"
          @click="step = s.n"
        >
          <span class="step-no">{{ s.n }}</span>{{ s.t }}
        </button>
      </nav>
      <div class="seed-box">
        种子
        <input v-model.number="seed" type="number" class="seed-input" />
      </div>
    </header>

    <div class="layout">
      <!-- 左: 工作流面板 -->
      <aside class="sidebar">
        <section v-show="step === 1" class="panel">
          <h3>① 选择村道</h3>
          <p class="hint">打开工程后先指定要整治的村道，工具沿该路组织院落与节点。</p>
          <div
            v-for="r in roads"
            :key="r.id"
            class="road-card"
            :class="{ on: r.id === activeRoadId }"
            @click="activeRoadId = r.id; slopeDraft = r.slopePct"
          >
            <b>{{ r.name }}</b>
            <span>长约 132 m · 路宽 {{ r.width }} m · 纵坡 {{ r.slopePct }}%</span>
          </div>
        </section>

        <section v-show="step === 2" class="panel">
          <h3>② 沿路台基高差</h3>
          <p class="hint">现场实测台基高程与院墙进深已挂接到各院门桩号；虚线为路面纵坡线。</p>
          <ElevationProfile :road="activeRoad" :courtyards="courtyards" :selected-node-id="selectedNodeId" />
          <table class="data-table">
            <thead>
              <tr><th>节点</th><th>台基高差</th><th>纵坡升高</th><th>处理高差</th><th>进深</th></tr>
            </thead>
            <tbody>
              <tr
                v-for="s in summaries"
                :key="s.id"
                :class="{ on: s.id === selectedNodeId }"
                @click="selectedNodeId = s.id; step = 3"
              >
                <td>{{ s.upperNo }}→{{ s.lowerNo }}号院</td>
                <td>{{ s.rawDrop.toFixed(2) }}</td>
                <td>{{ s.roadGain.toFixed(2) }}</td>
                <td><b :class="{ alert: s.effectiveDrop >= 1.2 }">{{ s.effectiveDrop.toFixed(2) }}</b></td>
                <td>{{ s.wallDepth.toFixed(1) }} m</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section v-show="step === 3" class="panel">
          <h3>③ 踏步参数</h3>
          <p class="hint">先在图上点选节点（或下表选择），再调级数与踏面深度；踢面高由处理高差自动计算。</p>
          <select v-model="selectedNodeId" class="node-select">
            <option v-for="s in summaries" :key="s.id" :value="s.id">
              {{ s.upperNo }}→{{ s.lowerNo }}号院 (处理高差 {{ s.effectiveDrop.toFixed(2) }} m)
            </option>
          </select>
          <div v-if="selectedSummary" class="param-grid">
            <label>踏步级数
              <input v-model.number="paramsMap[selectedSummary.id].steps" type="range" min="3" max="18" step="1" />
              <b>{{ paramsMap[selectedSummary.id].steps }} 级</b>
            </label>
            <label>踏面深度
              <input v-model.number="paramsMap[selectedSummary.id].treadDepth" type="range" min="0.22" max="0.45" step="0.01" />
              <b>{{ paramsMap[selectedSummary.id].treadDepth.toFixed(2) }} m</b>
            </label>
            <label>踏步宽度
              <input v-model.number="paramsMap[selectedSummary.id].stairWidth" type="range" min="1.2" max="3.5" step="0.1" />
              <b>{{ paramsMap[selectedSummary.id].stairWidth.toFixed(1) }} m</b>
            </label>
            <label>斜坡坡比 1:n (方案乙)
              <input v-model.number="paramsMap[selectedSummary.id].rampRatio" type="range" min="4" max="12" step="0.5" />
              <b>1:{{ paramsMap[selectedSummary.id].rampRatio }}</b>
            </label>
            <div class="computed">
              踢面高 = {{ (selectedSummary.effectiveDrop / paramsMap[selectedSummary.id].steps).toFixed(3) }} m/级 ·
              水平投影 = {{ (paramsMap[selectedSummary.id].steps * paramsMap[selectedSummary.id].treadDepth).toFixed(2) }} m
            </div>
          </div>
          <div v-if="selectedGenA" class="warning-list">
            <div v-for="(w, i) in selectedGenA.warnings" :key="i" class="warn-item" :class="w.level">
              {{ w.level === 'warn' ? '⚠' : 'ℹ' }} {{ w.text }}
            </div>
          </div>
        </section>

        <section v-show="step === 4" class="panel">
          <h3>④ 挡墙手改与锁定</h3>
          <p class="hint">
            在图上直接<b>拖拽挡墙转角</b>即手改并锁定（金色）；<b>右键转角</b>解锁。
            改踏步级数时锁定转角保持不动，只重算未动过的段。
          </p>
          <div v-for="n in schemeA.nodes" :key="n.id" class="lock-row" :class="{ on: n.id === selectedNodeId }" @click="selectedNodeId = n.id">
            <span>{{ n.upperNo }}→{{ n.lowerNo }}号院</span>
            <span class="lock-count" :class="{ has: n.lockedCount > 0 }">锁定 {{ n.lockedCount }} 个转角</span>
            <button class="mini-btn" :disabled="!n.lockedCount" @click.stop="clearNodeLocks('A', n.id)">清除</button>
          </div>
        </section>

        <section v-show="step === 5" class="panel">
          <h3>⑤ 方案并排比对</h3>
          <p class="hint">同高差、同种子下，全台阶方案与斜坡+两级踏步方案轮廓/挡墙重排对比，视角联动。</p>
          <div class="view-switch">
            <button :class="{ on: viewMode === 'single' }" @click="viewMode = 'single'">单视图</button>
            <button :class="{ on: viewMode === 'compare' }" @click="viewMode = 'compare'">双方案比对</button>
          </div>
          <table class="data-table compare-table" v-if="selectedNodeId && selectedGenA && selectedGenB">
            <thead><tr><th></th><th>甲 · 全台阶</th><th>乙 · 斜坡+踏步</th></tr></thead>
            <tbody>
              <tr><td>处理高差</td><td>{{ selectedGenA?.rawDrop.toFixed(2) }} m</td><td>{{ selectedGenB?.rawDrop.toFixed(2) }} m</td></tr>
              <tr><td>端部/踢面</td><td>{{ selectedGenA?.riser.toFixed(3) }} m × {{ paramsMap[selectedNodeId].steps }}</td><td>2 × {{ selectedGenB?.riser.toFixed(2) }} m</td></tr>
              <tr><td>水平投影</td><td>{{ (selectedGenA?.flightRun ?? 0).toFixed(2) }} m</td><td>{{ ((selectedGenB?.flightRun ?? 0) + (selectedGenB?.rampRun ?? 0)).toFixed(2) }} m</td></tr>
              <tr><td>院内收进</td><td>{{ selectedGenA?.setback.toFixed(2) }} m</td><td>{{ selectedGenB?.setback.toFixed(2) }} m</td></tr>
              <tr><td>最大墙高</td><td>{{ Math.max(...selectedGenA.wallHeights).toFixed(2) }} m</td><td>{{ Math.max(...selectedGenB.wallHeights).toFixed(2) }} m</td></tr>
              <tr><td>锁定转角</td><td>{{ lockCount('A', selectedNodeId) }}</td><td>{{ lockCount('B', selectedNodeId) }}</td></tr>
            </tbody>
          </table>
        </section>

        <section v-show="step === 6" class="panel">
          <h3>⑥ 复现 · 纵坡联动 · 放线成果</h3>
          <div class="block">
            <b>种子复现</b>
            <p class="hint">同种子 + 同高差参数 → 同一套台阶挡墙（含毫米级放样扰动）。</p>
            <div class="btn-row">
              <button class="mini-btn" @click="captureSignature">封存当前签名</button>
              <button class="mini-btn" @click="verifySignature">重新生成并校验</button>
            </div>
            <div class="repro-msg">{{ reproResult || '尚未封存签名' }}</div>
          </div>
          <div class="block">
            <b>村道纵坡联动</b>
            <label class="slope-label">纵坡
              <input v-model.number="slopeDraft" type="range" min="-4" max="8" step="0.1" />
              {{ slopeDraft.toFixed(1) }}%
            </label>
            <button class="mini-btn primary" @click="applySlope">应用纵坡并沿路重算</button>
            <p class="hint">重算后含手改转角的节点显示“已保留”标记，锁定点不被覆盖。</p>
          </div>
          <div class="block">
            <b>交规划师放线</b>
            <div class="btn-row wrap">
              <button class="mini-btn primary" @click="exportDxf">导出 DXF 轮廓+墙高</button>
              <button class="mini-btn primary" @click="exportCsv">导出尺寸表 CSV</button>
              <button class="mini-btn" @click="exportJson">导出复现工程 JSON</button>
              <label class="mini-btn file-btn">导入工程 JSON<input type="file" accept=".json" hidden @change="onImportJson" /></label>
            </div>
          </div>
        </section>
      </aside>

      <!-- 中: 画布 -->
      <main class="canvas-area">
        <div v-if="viewMode === 'single'" class="canvas-single">
          <div class="canvas-title">{{ schemeA.name }}（种子 {{ seed }}）— 滚轮缩放 · 拖拽平移 · 点选节点</div>
          <PlanCanvas
            :roads="roads"
            :courtyards="courtyards"
            :scheme="schemeA"
            :selected-node-id="selectedNodeId"
            :external-view="null"
            @select="selectedNodeId = $event"
            @vertex-drag="(id, vid, p) => onVertexDrag('A', id, vid, p)"
            @vertex-released="() => {}"
            @unlock="(id, vid) => onUnlock('A', id, vid)"
            @view-change="onViewChange"
          />
        </div>
        <div v-else class="canvas-duo">
          <div class="canvas-half">
            <div class="canvas-title">甲 · 全台阶 <span v-if="selectedNodeId && isPreserved('A', selectedNodeId)" class="preserved-flag">手改已保留</span></div>
            <PlanCanvas
              :roads="roads"
              :courtyards="courtyards"
              :scheme="schemeA"
              :selected-node-id="selectedNodeId"
              :external-view="syncedView"
              @select="selectedNodeId = $event"
              @vertex-drag="(id, vid, p) => onVertexDrag('A', id, vid, p)"
              @vertex-released="() => {}"
              @unlock="(id, vid) => onUnlock('A', id, vid)"
              @view-change="onViewChange"
            />
          </div>
          <div class="canvas-half">
            <div class="canvas-title">乙 · 斜坡+两级踏步 <span v-if="selectedNodeId && isPreserved('B', selectedNodeId)" class="preserved-flag">手改已保留</span></div>
            <PlanCanvas
              :roads="roads"
              :courtyards="courtyards"
              :scheme="schemeB"
              :selected-node-id="selectedNodeId"
              :external-view="syncedView"
              @select="selectedNodeId = $event"
              @vertex-drag="(id, vid, p) => onVertexDrag('B', id, vid, p)"
              @vertex-released="() => {}"
              @unlock="(id, vid) => onUnlock('B', id, vid)"
              @view-change="onViewChange"
            />
          </div>
        </div>

        <!-- 方案警告汇总条 -->
        <div class="warning-strip">
          <template v-for="(w, i) in schemeA.warnings.slice(0, 4)" :key="i">
            <span class="warn-chip" :class="w.level">{{ w.text }}</span>
          </template>
        </div>
      </main>

      <!-- 右: 节点详情 -->
      <aside class="detail-bar" v-if="selectedGenA">
        <h3>节点 {{ selectedGenA.upperNo }}→{{ selectedGenA.lowerNo }}号院</h3>
        <div class="dim-block">
          <b>方案甲尺寸</b>
          <div v-for="(d, i) in selectedGenA.dimensions" :key="i" class="dim-line">
            <span>{{ d.label }}</span><b>{{ d.value }}</b>
          </div>
        </div>
        <div class="dim-block" v-if="selectedGenB">
          <b>方案乙尺寸</b>
          <div v-for="(d, i) in selectedGenB.dimensions" :key="i" class="dim-line">
            <span>{{ d.label }}</span><b>{{ d.value }}</b>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
