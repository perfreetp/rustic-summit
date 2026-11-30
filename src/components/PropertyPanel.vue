<script setup lang="ts">
import { computed } from 'vue'
import { useProjectStore } from '../domain/store'
import { COMPONENT_LABEL } from '../domain/types'
import { kindLabel, specName } from '../domain/rules'

const store = useProjectStore()
const project = store.project

const selected = computed(() =>
  project.value.components.find((c) => c.id === store.store.selectedId) ?? null
)

function patch(p: Record<string, number | boolean | string>) {
  if (selected.value) store.updateComponent(selected.value.id, p)
}
</script>

<template>
  <div class="card">
    <h3>构件属性</h3>
    <div v-if="!selected" class="hint">在三维场景或构件清单中点选一根构件。</div>
    <template v-else>
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>{{ selected.code }}</strong>
        <span class="tag">{{ COMPONENT_LABEL[selected.kind] }}</span>
      </div>
      <div class="hint">{{ specName(project.specs, selected.specId) }}</div>

      <label>里程 station (m)</label>
      <input
        type="number" step="0.1" :value="selected.station"
        @change="patch({ station: Number(($event.target as HTMLInputElement).value) })"
      />
      <label>断面弧长参数 s（0–1）</label>
      <input
        type="range" min="0" max="1" step="0.01" :value="selected.s"
        @input="patch({ s: Number(($event.target as HTMLInputElement).value) })"
      />
      <label>长度 (m)</label>
      <input
        type="number" step="0.1" :value="selected.length"
        @change="patch({ length: Number(($event.target as HTMLInputElement).value) })"
      />
      <label>安装角 (°)</label>
      <input
        type="number" step="0.5" :value="selected.angleDeg"
        @change="patch({ angleDeg: Number(($event.target as HTMLInputElement).value) })"
      />
      <div class="row">
        <div>
          <label>间距(m)</label>
          <input
            type="number" step="0.05" :value="selected.spacing"
            @change="patch({ spacing: Number(($event.target as HTMLInputElement).value) })"
          />
        </div>
        <div>
          <label>排距(m)</label>
          <input
            type="number" step="0.05" :value="selected.rowSpacing"
            @change="patch({ rowSpacing: Number(($event.target as HTMLInputElement).value) })"
          />
        </div>
      </div>
      <div style="margin-top:8px;display:flex;gap:6px;align-items:center">
        <label style="margin:0">
          <input type="checkbox" style="width:auto" :checked="selected.manual" @change="patch({ manual: ($event.target as HTMLInputElement).checked })" />
          手改锁定（重排时保留）
        </label>
      </div>

      <div v-if="selected.issues.length" style="margin-top:8px">
        <div v-for="(i, idx) in selected.issues" :key="idx" class="tag bad" style="margin:2px 4px 2px 0">
          {{ i.message }}
        </div>
      </div>
      <div style="margin-top:10px">
        <button class="danger" @click="store.removeComponent(selected.id)">删除该构件</button>
      </div>
      <div class="hint" style="margin-top:6px">类型：{{ kindLabel(selected.kind) }} · 批次：{{ selected.batchId ?? '—' }}</div>
    </template>
  </div>
</template>
