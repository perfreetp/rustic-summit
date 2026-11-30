<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { PlanStage, type StageView } from '../lib/PlanStage.ts'
import type { Courtyard, Pt, Scheme, VillageRoad } from '../types.ts'

const props = defineProps<{
  roads: VillageRoad[]
  courtyards: Courtyard[]
  scheme: Scheme
  selectedNodeId: string | null
  externalView: StageView | null
}>()

const emit = defineEmits<{
  select: [id: string | null]
  vertexDrag: [nodeId: string, vertexId: string, p: Pt]
  vertexReleased: []
  unlock: [nodeId: string, vertexId: string]
  viewChange: [v: StageView]
}>()

const host = ref<HTMLDivElement | null>(null)
let stage: PlanStage | null = null
let lastExternal: StageView | null = null

onMounted(() => {
  stage = new PlanStage(
    host.value!,
    {
      roads: props.roads,
      courtyards: props.courtyards,
      scheme: props.scheme,
      selectedNodeId: props.selectedNodeId
    },
    {
      onSelectNode: (id) => emit('select', id),
      onVertexDrag: (nodeId, vertexId, p) => emit('vertexDrag', nodeId, vertexId, p),
      onVertexReleased: () => emit('vertexReleased'),
      onUnlock: (nodeId, vertexId) => emit('unlock', nodeId, vertexId),
      onViewChange: (v) => emit('viewChange', v)
    }
  )
  // 自动化测试钩子: 注册到全局舞台表
  const w = window as unknown as { __planStages__?: PlanStage[] }
  ;(w.__planStages__ ??= []).push(stage)
})

watch(
  () => [props.roads, props.courtyards, props.scheme, props.selectedNodeId],
  () => {
    stage?.setState({
      roads: props.roads,
      courtyards: props.courtyards,
      scheme: props.scheme,
      selectedNodeId: props.selectedNodeId
    })
  },
  { deep: true }
)

watch(
  () => props.externalView,
  (v) => {
    if (!v || !stage) return
    if (lastExternal && v.scale === lastExternal.scale && v.offsetX === lastExternal.offsetX && v.offsetY === lastExternal.offsetY) return
    lastExternal = { ...v }
    stage.setView(v)
  }
)

function fit() {
  stage?.fitView()
}
defineExpose({ fit })

onBeforeUnmount(() => {
  const w = window as unknown as { __planStages__?: PlanStage[] }
  if (stage && w.__planStages__) w.__planStages__ = w.__planStages__.filter((s) => s !== stage)
  stage?.destroy()
})
</script>

<template>
  <div ref="host" class="canvas-host"></div>
</template>
