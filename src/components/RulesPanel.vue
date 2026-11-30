<script setup lang="ts">
import { useProjectStore } from '../domain/store'

const store = useProjectStore()
const project = store.project

function setAngleMin(e: Event) {
  const v = Number((e.target as HTMLInputElement).value)
  store.updateRules({ angleLimit: [v, project.value.angleLimit[1]] })
}
function setAngleMax(e: Event) {
  const v = Number((e.target as HTMLInputElement).value)
  store.updateRules({ angleLimit: [project.value.angleLimit[0], v] })
}
</script>

<template>
  <div class="card">
    <h3>校验规则参数</h3>
    <p class="hint">规则修改后全量重新校验，三维场景与清单同步变红/恢复。</p>
    <label>安装角允许下限 (°)：{{ project.angleLimit[0] }}</label>
    <input type="range" min="-45" max="0" step="1" :value="project.angleLimit[0]" @input="setAngleMin" />
    <label>安装角允许上限 (°)：{{ project.angleLimit[1] }}</label>
    <input type="range" min="0" max="45" step="1" :value="project.angleLimit[1]" @input="setAngleMax" />
    <label>最小允许间排距 (m)：{{ project.minSpacing.toFixed(2) }}</label>
    <input
      type="range" min="0.2" max="1.5" step="0.05" :value="project.minSpacing"
      @input="store.updateRules({ minSpacing: Number(($event.target as HTMLInputElement).value) })"
    />
    <label>碰撞安全间隙 (m)：{{ project.collisionGap.toFixed(2) }}</label>
    <input
      type="range" min="0" max="0.5" step="0.02" :value="project.collisionGap"
      @input="store.updateRules({ collisionGap: Number(($event.target as HTMLInputElement).value) })"
    />
  </div>

  <div class="card">
    <h3>违规构件（角度/间距）</h3>
    <div v-if="!project.components.some((c) => c.issues.some((i) => i.type !== 'collision'))" class="hint">
      暂无角度或间距违规。
    </div>
    <div
      v-for="c in project.components.filter((x) => x.issues.some((i) => i.type !== 'collision'))"
      :key="c.id"
      class="conflict-item"
      @click="store.select(c.id)"
    >
      <strong>{{ c.code }}</strong>
      <div v-for="(i, idx) in c.issues.filter((x) => x.type !== 'collision')" :key="idx" class="hint" style="color:#fcd34d">
        {{ i.type === 'angle' ? '角度超限' : '间距不足' }}：{{ i.message }}
      </div>
    </div>
  </div>
</template>
