<script setup lang="ts">
import { computed, ref } from 'vue'
import { useProjectStore } from '../domain/store'
import { COMPONENT_LABEL, type BoltLayout, type ComponentKind } from '../domain/types'
import { nextId } from '../domain/rules'

const store = useProjectStore()
const project = store.project

const rodForm = ref({
  kind: 'bolt' as 'bolt' | 'cable',
  specId: 'spec-bolt-20',
  layout: 'rectangular' as BoltLayout,
  from: 0,
  to: 60,
  rowSpacing: 0.8,
  spacing: 0.8,
  angle: 0
})

const archForm = ref({ specId: 'spec-arch-u29', bay: 1.0, from: 0, to: 60 })
const meshForm = ref({ specId: 'spec-mesh-rebar', sheet: 2.0, from: 0, to: 60 })

const specsOf = (kind: ComponentKind) => project.value.specs.filter((s) => s.kind === kind)

function generateRods() {
  const f = rodForm.value
  store.addRods({
    kind: f.kind,
    specId: f.specId,
    batchId: nextId('batch'),
    stationFrom: Number(f.from),
    stationTo: Number(f.to),
    rowSpacing: Number(f.rowSpacing),
    spacing: Number(f.spacing),
    angleDeg: Number(f.angle),
    layout: f.layout
  })
}

function generateArches() {
  const f = archForm.value
  store.addArches(f.specId, Number(f.bay), Number(f.from), Number(f.to))
}

function generateMesh() {
  const f = meshForm.value
  store.addMesh(f.specId, Number(f.sheet), Number(f.from), Number(f.to))
}

const filter = ref<ComponentKind | 'all'>('all')
const filtered = computed(() =>
  filter.value === 'all'
    ? project.value.components
    : project.value.components.filter((c) => c.kind === filter.value)
)

function isSelected(id: string) {
  return store.store.selectedId === id
}
</script>

<template>
  <div class="card">
    <h3>锚杆 / 锚索布置</h3>
    <div class="row">
      <div>
        <label>构件</label>
        <select v-model="rodForm.kind" @change="rodForm.specId = specsOf(rodForm.kind)[0]?.id ?? ''">
          <option value="bolt">锚杆</option>
          <option value="cable">锚索</option>
        </select>
      </div>
      <div>
        <label>布置形式</label>
        <select v-model="rodForm.layout">
          <option value="rectangular">矩形布置</option>
          <option value="plum">梅花形布置</option>
        </select>
      </div>
    </div>
    <label>规格</label>
    <select v-model="rodForm.specId">
      <option v-for="s in specsOf(rodForm.kind)" :key="s.id" :value="s.id">{{ s.name }}</option>
    </select>
    <div class="row">
      <div><label>起始里程(m)</label><input type="number" step="0.5" v-model="rodForm.from" /></div>
      <div><label>终止里程(m)</label><input type="number" step="0.5" v-model="rodForm.to" /></div>
    </div>
    <div class="row">
      <div><label>排距(m)</label><input type="number" step="0.05" v-model="rodForm.rowSpacing" /></div>
      <div><label>间距(m)</label><input type="number" step="0.05" v-model="rodForm.spacing" /></div>
    </div>
    <label>安装角(°，相对轮廓法线)</label>
    <input type="number" step="0.5" v-model="rodForm.angle" />
    <button @click="generateRods">按规则批量布置{{ rodForm.kind === 'bolt' ? '锚杆' : '锚索' }}</button>
  </div>

  <div class="card">
    <h3>钢棚架设</h3>
    <label>支架规格</label>
    <select v-model="archForm.specId">
      <option v-for="s in specsOf('arch')" :key="s.id" :value="s.id">{{ s.name }}</option>
    </select>
    <div class="row">
      <div><label>棚距(m)</label><input type="number" step="0.1" v-model="archForm.bay" /></div>
      <div><label>起始里程</label><input type="number" v-model="archForm.from" /></div>
      <div><label>终止里程</label><input type="number" v-model="archForm.to" /></div>
    </div>
    <button @click="generateArches">按棚距排开钢棚</button>
  </div>

  <div class="card">
    <h3>金属网铺设</h3>
    <label>网片规格</label>
    <select v-model="meshForm.specId">
      <option v-for="s in specsOf('mesh')" :key="s.id" :value="s.id">{{ s.name }}</option>
    </select>
    <div class="row">
      <div><label>片长(m)</label><input type="number" step="0.1" v-model="meshForm.sheet" /></div>
      <div><label>起始里程</label><input type="number" v-model="meshForm.from" /></div>
      <div><label>终止里程</label><input type="number" v-model="meshForm.to" /></div>
    </div>
    <button @click="generateMesh">贴轮廓铺设金属网</button>
  </div>

  <div class="card">
    <h3>
      构件清单
      <select v-model="filter" style="width:110px">
        <option value="all">全部</option>
        <option value="bolt">锚杆</option>
        <option value="cable">锚索</option>
        <option value="arch">钢棚</option>
        <option value="mesh">金属网</option>
      </select>
    </h3>
    <div class="comp-list">
      <div
        v-for="c in filtered"
        :key="c.id"
        class="comp-item"
        :class="{ selected: isSelected(c.id), bad: c.issues.length > 0 }"
        @click="store.select(c.id)"
      >
        <span class="code">{{ c.code }}</span>
        <span class="hint">{{ COMPONENT_LABEL[c.kind] }} · {{ c.station.toFixed(1) }}m</span>
        <span v-if="c.manual" class="tag manual">手改</span>
        <span v-if="c.issues.length" class="tag bad">{{ c.issues.length }} 项</span>
      </div>
      <p v-if="!filtered.length" class="hint" style="padding:8px">暂无构件，请先批量布置。</p>
    </div>
  </div>
</template>
