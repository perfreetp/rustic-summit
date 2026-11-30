<script setup lang="ts">
import { computed, ref } from 'vue'
import { useProjectStore } from './domain/store'
import Viewport3D from './components/Viewport3D.vue'
import DesignPanel from './components/DesignPanel.vue'
import ComponentPanel from './components/ComponentPanel.vue'
import SegmentPanel from './components/SegmentPanel.vue'
import RulesPanel from './components/RulesPanel.vue'
import HistoryPanel from './components/HistoryPanel.vue'
import ConflictPanel from './components/ConflictPanel.vue'
import PropertyPanel from './components/PropertyPanel.vue'
import DrawingExport from './components/DrawingExport.vue'
import { COMPONENT_LABEL } from './domain/types'

const store = useProjectStore()
const project = store.project

const stats = computed(() => {
  const counts: Record<string, number> = {}
  let bad = 0
  for (const c of project.value.components) {
    counts[c.kind] = (counts[c.kind] ?? 0) + 1
    if (c.issues.length) bad++
  }
  return { counts, bad, total: project.value.components.length }
})

const tabs = [
  { id: 'design', label: '资料与设计' },
  { id: 'component', label: '构件装配' },
  { id: 'segment', label: '分段调整' },
  { id: 'rules', label: '规则校验' },
  { id: 'drawing', label: '装配大样' }
] as const

type TabId = (typeof tabs)[number]['id']
const activeTab = ref<TabId>('design')

function exportFile() {
  const blob = new Blob([store.exportJson()], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${project.value.name}.json`
  a.click()
  URL.revokeObjectURL(url)
}

function onImport(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  file.text().then((txt) => {
    try {
      store.importJson(txt)
    } catch (err) {
      alert('工程文件解析失败：' + (err as Error).message)
    }
  })
  input.value = ''
}
</script>

<template>
  <header class="app-header">
    <h1>巷道断面支护构件三维装配工具</h1>
    <span class="sub">{{ project.name }}</span>
    <span style="flex: 1"></span>
    <div class="stat-row" style="min-width: 380px">
      <div class="stat"><div class="n">{{ stats.total }}</div><div class="l">构件总数</div></div>
      <div class="stat">
        <div class="n" :style="{ color: stats.bad ? '#fca5a5' : '#4ade80' }">{{ stats.bad }}</div>
        <div class="l">违规构件</div>
      </div>
      <div class="stat">
        <div class="n" :style="{ color: store.store.conflicts.length ? '#fca5a5' : '#4ade80' }">
          {{ store.store.conflicts.length }}
        </div>
        <div class="l">冲突点</div>
      </div>
    </div>
    <button class="ghost" :disabled="!store.canUndo.value" @click="store.undo()">↶ 撤销</button>
    <button class="ghost" :disabled="!store.canRedo.value" @click="store.redo()">↷ 重做</button>
    <button class="ghost" @click="exportFile">导出工程</button>
    <label class="ghost" style="margin: 0; padding: 6px 12px; border-radius: 5px; cursor: pointer">
      导入工程
      <input type="file" accept=".json" style="display: none" @change="onImport" />
    </label>
  </header>

  <div class="app-body">
    <aside class="sidebar">
      <div class="tabbar">
        <button
          v-for="t in tabs"
          :key="t.id"
          :class="{ active: activeTab === t.id }"
          @click="activeTab = t.id"
        >
          {{ t.label }}
        </button>
      </div>
      <DesignPanel v-if="activeTab === 'design'" />
      <ComponentPanel v-else-if="activeTab === 'component'" />
      <SegmentPanel v-else-if="activeTab === 'segment'" />
      <RulesPanel v-else-if="activeTab === 'rules'" />
      <DrawingExport v-else />
    </aside>

    <main class="stage">
      <Viewport3D />
      <div class="legend">
        <div><span class="dot" style="background:#338cf2"></span>锚杆
          <span class="dot" style="background:#f2bf26;margin-left:10px"></span>锚索
          <span class="dot" style="background:#d96633;margin-left:10px"></span>钢棚</div>
        <div><span class="dot" style="background:#73b373"></span>金属网
          <span class="dot" style="background:#9999b3;margin-left:10px"></span>管线
          <span class="dot" style="background:#f22626;margin-left:10px"></span>超限/碰撞</div>
        <div style="margin-top:4px;color:#8a97aa">左键拖动锚杆可调整安装角，滚轮缩放，右键平移</div>
        <div v-if="stats.counts.bolt" style="margin-top:2px">
          {{ COMPONENT_LABEL.bolt }} {{ stats.counts.bolt ?? 0 }} ·
          {{ COMPONENT_LABEL.cable }} {{ stats.counts.cable ?? 0 }} ·
          {{ COMPONENT_LABEL.arch }} {{ stats.counts.arch ?? 0 }} ·
          {{ COMPONENT_LABEL.mesh }} {{ stats.counts.mesh ?? 0 }}
        </div>
      </div>
    </main>

    <aside class="rightbar">
      <ConflictPanel />
      <PropertyPanel />
      <HistoryPanel />
    </aside>
  </div>
</template>
