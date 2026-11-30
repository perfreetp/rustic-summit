<script setup lang="ts">
import { useProjectStore } from '../domain/store'
import { COMPONENT_LABEL } from '../domain/types'

const store = useProjectStore()
</script>

<template>
  <div class="card">
    <h3>
      碰撞检查
      <span class="tag" :class="{ bad: store.store.conflicts.length > 0 }">
        {{ store.store.conflicts.length }} 处冲突
      </span>
    </h3>
    <p class="hint">构件之间、构件与管线之间实时检查；冲突点在三维场景红色高亮。</p>
    <div v-if="!store.store.conflicts.length" style="color:#4ade80;font-size:12px">✓ 未发现碰撞</div>
    <div
      v-for="(c, idx) in store.store.conflicts"
      :key="idx"
      class="conflict-item"
      @click="store.focusConflict(c)"
    >
      <strong>{{ c.a }} ⚔ {{ c.b }}</strong>
      <div class="hint" style="color:#fca5a5">
        {{ COMPONENT_LABEL[c.kindA] }} × {{ c.kindB === 'pipe' ? '管线' : COMPONENT_LABEL[c.kindB] }}
        · 中心距 {{ c.distance.toFixed(3) }}m
      </div>
      <div class="hint">点击在三维视图定位高亮</div>
    </div>
  </div>
</template>
