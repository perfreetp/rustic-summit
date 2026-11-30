<script setup lang="ts">
import { useProjectStore } from '../domain/store'

const store = useProjectStore()

function fmt(t: number) {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
    d.getSeconds()
  ).padStart(2, '0')}`
}
</script>

<template>
  <div class="card">
    <h3>
      操作历史（可回退到任意一步）
      <span>
        <button class="ghost" style="padding:2px 8px" :disabled="!store.canUndo.value" @click="store.undo()">撤销</button>
        <button class="ghost" style="padding:2px 8px" :disabled="!store.canRedo.value" @click="store.redo()">重做</button>
      </span>
    </h3>
    <p class="hint">回退后碰撞结果与构件状态保持一致；回退点之后的操作进入重做栈。</p>
    <div style="max-height:240px;overflow-y:auto">
      <div class="history-item" style="color:var(--ok);font-weight:600">
        <span>● 当前状态</span>
      </div>
      <div
        v-for="h in [...store.history()].reverse()"
        :key="h.index"
        class="history-item"
        @click="store.jumpToHistory(h.index)"
        :title="'点击回退到：' + h.label"
      >
        <span>↶ {{ h.label }}</span>
        <span class="t">{{ fmt(h.time) }}</span>
      </div>
      <div v-if="!store.history().length" class="hint">暂无历史操作</div>
    </div>
    <div v-if="store.futureHistory().length" style="margin-top:6px;border-top:1px solid var(--border);padding-top:6px">
      <div class="hint">重做栈：{{ store.futureHistory().length }} 步</div>
    </div>
  </div>
</template>
