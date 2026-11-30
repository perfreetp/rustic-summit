<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SceneManager } from '../babylon/SceneManager'
import { useProjectStore } from '../domain/store'

const canvasRef = ref<HTMLCanvasElement | null>(null)
const store = useProjectStore()
let manager: SceneManager | null = null

onMounted(() => {
  if (!canvasRef.value) return
  manager = new SceneManager(canvasRef.value)
  manager.rebuild(store.project.value)
})

// 工程状态变化（含撤销/重做/拖动）→ 重建场景
watch(
  () => store.project.value,
  (state) => manager?.rebuild(state),
  { deep: true }
)

// 冲突定位
watch(
  () => store.conflictPoint.value,
  (c) => {
    if (c) manager?.focusOn(c.point)
  }
)

onBeforeUnmount(() => manager?.dispose())
</script>

<template>
  <canvas ref="canvasRef" class="babylon"></canvas>
</template>
