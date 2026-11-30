<script setup lang="ts">
import { ref } from 'vue'
import { useProjectStore } from '../domain/store'

const store = useProjectStore()
const project = store.project

const segId = ref(project.value.segments[0]?.id ?? '')
const kind = ref<'bolt' | 'cable'>('bolt')
const form = ref({ rowSpacing: 0.9, spacing: 0.9, angleDeg: 5 })

function apply() {
  const patch: { rowSpacing?: number; spacing?: number; angleDeg?: number } = {}
  if (form.value.rowSpacing) patch.rowSpacing = Number(form.value.rowSpacing)
  if (form.value.spacing) patch.spacing = Number(form.value.spacing)
  if (form.value.angleDeg !== 0 || true) patch.angleDeg = Number(form.value.angleDeg)
  store.adjustSegment(segId.value, patch, kind.value)
}

function countInSeg(segId2: string, k: 'bolt' | 'cable') {
  const seg = project.value.segments.find((s) => s.id === segId2)
  if (!seg) return 0
  return project.value.components.filter(
    (c) => c.kind === k && c.station >= seg.from && c.station <= seg.to
  ).length
}
</script>

<template>
  <div class="card">
    <h3>按分段批量调整</h3>
    <p class="hint">对选定分段内的自动构件整体重排；标记“手改”的单根构件保留不动。</p>
    <label>选择分段</label>
    <select v-model="segId">
      <option v-for="s in project.segments" :key="s.id" :value="s.id">
        {{ s.name }}（{{ s.from }}–{{ s.to }}m）
      </option>
    </select>
    <label>构件类型</label>
    <select v-model="kind">
      <option value="bolt">锚杆</option>
      <option value="cable">锚索</option>
    </select>
    <div class="row">
      <div><label>新排距(m)</label><input type="number" step="0.05" v-model="form.rowSpacing" /></div>
      <div><label>新间距(m)</label><input type="number" step="0.05" v-model="form.spacing" /></div>
    </div>
    <label>统一安装角(°)</label>
    <input type="number" step="0.5" v-model="form.angleDeg" />
    <button @click="apply">整段重新排布</button>
  </div>

  <div class="card">
    <h3>各分段构件统计</h3>
    <table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead>
        <tr style="color:var(--text-dim)">
          <th style="text-align:left">分段</th>
          <th>里程</th>
          <th>锚杆</th>
          <th>锚索</th>
          <th>手改</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="s in project.segments" :key="s.id" style="border-top:1px solid var(--border)">
          <td style="padding:4px 0">{{ s.name }}</td>
          <td style="text-align:center">{{ s.from }}–{{ s.to }}</td>
          <td style="text-align:center">{{ countInSeg(s.id, 'bolt') }}</td>
          <td style="text-align:center">{{ countInSeg(s.id, 'cable') }}</td>
          <td style="text-align:center">
            {{ project.components.filter((c) => c.manual && c.station >= s.from && c.station <= s.to).length }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
