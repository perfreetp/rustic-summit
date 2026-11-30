<script setup lang="ts">
import { computed, ref } from 'vue'
import { useProjectStore } from '../domain/store'
import { PURPOSE_LABEL, type ProfileKind, type Vec3 } from '../domain/types'
import { nextId, pipeCode } from '../domain/rules'

const store = useProjectStore()
const project = store.project

const profile = computed(() => project.value.profile)
const centerline = computed(() => project.value.centerline)

const kinds: { id: ProfileKind; label: string }[] = [
  { id: 'arch', label: '直墙半圆拱' },
  { id: 'rectangle', label: '矩形' },
  { id: 'trapezoid', label: '梯形' }
]

// 中心线点编辑（文本）
const pointsText = ref(JSON.stringify(centerline.value.points, null, 0))
const editPoints = ref(false)

function applyPoints() {
  try {
    const pts = JSON.parse(pointsText.value) as Vec3[]
    if (!Array.isArray(pts) || pts.length < 2) throw new Error('至少需要 2 个点')
    store.updateCenterline(pts)
    editPoints.value = false
  } catch (e) {
    alert('中心线点格式错误：' + (e as Error).message)
  }
}

// 新管线表单
const newPipe = ref({ name: '电缆管', diameter: 0.1, s: 0.15, offset: 0.25, from: 0, to: 60 })

function addPipe() {
  const seq = project.value.nextSeq.pipe + 1
  project.value.nextSeq.pipe = seq
  store.addPipeline({
    id: nextId('pipe'),
    code: pipeCode(seq),
    name: newPipe.value.name,
    diameter: Number(newPipe.value.diameter),
    s: Number(newPipe.value.s),
    offset: Number(newPipe.value.offset),
    stationFrom: Number(newPipe.value.from),
    stationTo: Number(newPipe.value.to)
  })
}
</script>

<template>
  <div class="card">
    <h3>巷道中心线</h3>
    <label>巷道名称</label>
    <input v-model="centerline.name" @change="store.updateCenterline(centerline.points)" />
    <label>巷道用途（采区设计）</label>
    <select v-model="centerline.purpose">
      <option v-for="(label, key) in PURPOSE_LABEL" :key="key" :value="key">{{ label }}</option>
    </select>
    <label>折线控制点 [x, y, z]（共 {{ centerline.points.length }} 点）</label>
    <button class="ghost" @click="editPoints = !editPoints">
      {{ editPoints ? '取消编辑' : '编辑中心线点' }}
    </button>
    <textarea v-if="editPoints" v-model="pointsText" rows="5" style="margin-top:6px;font-family:monospace"></textarea>
    <button v-if="editPoints" @click="applyPoints">应用中心线</button>
  </div>

  <div class="card">
    <h3>设计断面轮廓</h3>
    <label>断面形式</label>
    <select
      :value="profile.kind"
      @change="store.updateProfile({ kind: ($event.target as HTMLSelectElement).value as ProfileKind })"
    >
      <option v-for="k in kinds" :key="k.id" :value="k.id">{{ k.label }}</option>
    </select>
    <label>净宽 width（m）：{{ profile.width.toFixed(2) }}</label>
    <input
      type="range" min="2.4" max="7" step="0.1" :value="profile.width"
      @input="store.updateProfile({ width: Number(($event.target as HTMLInputElement).value) })"
    />
    <label>直墙高 wallHeight（m）：{{ profile.wallHeight.toFixed(2) }}</label>
    <input
      type="range" min="0.8" max="3.5" step="0.1" :value="profile.wallHeight"
      @input="store.updateProfile({ wallHeight: Number(($event.target as HTMLInputElement).value) })"
    />
    <label v-if="profile.kind === 'arch'">拱半径（m）：{{ (profile.archRadius ?? profile.width / 2).toFixed(2) }}</label>
    <input
      v-if="profile.kind === 'arch'"
      type="range" min="1.2" max="3.5" step="0.1" :value="profile.archRadius ?? profile.width / 2"
      @input="store.updateProfile({ archRadius: Number(($event.target as HTMLInputElement).value) })"
    />
    <label v-if="profile.kind === 'trapezoid'">底宽（m）：{{ (profile.bottomWidth ?? profile.width).toFixed(2) }}</label>
    <input
      v-if="profile.kind === 'trapezoid'"
      type="range" min="2.4" max="8" step="0.1" :value="profile.bottomWidth ?? profile.width"
      @input="store.updateProfile({ bottomWidth: Number(($event.target as HTMLInputElement).value) })"
    />
    <p class="hint">轮廓变化后，已装配构件按里程与弧长参数自动重新贴合。</p>
  </div>

  <div class="card">
    <h3>煤层底板等高线 <span class="tag">{{ project.contours.length }} 条</span></h3>
    <p class="hint">来自地质资料，作为巷道定位参考显示在场景中。</p>
    <div v-for="c in project.contours" :key="c.id" style="display:flex;justify-content:space-between">
      <span>标高 {{ c.elevation }} m</span>
      <span class="hint">{{ c.points.length }} 个折点</span>
    </div>
  </div>

  <div class="card">
    <h3>管线（碰撞检查对象）</h3>
    <div v-for="p in project.pipelines" :key="p.id" style="border-bottom:1px solid var(--border);padding:5px 0">
      <div style="display:flex;justify-content:space-between">
        <strong>{{ p.code }} {{ p.name }}</strong>
        <button class="danger" style="padding:1px 8px;margin:0" @click="store.removePipeline(p.id)">删</button>
      </div>
      <div class="hint">Φ{{ (p.diameter * 1000).toFixed(0) }} · 断面位置 s={{ p.s }} · 偏移 {{ p.offset }}m ·
        里程 {{ p.stationFrom }}–{{ p.stationTo }}m</div>
    </div>
    <h3 style="margin-top:8px">新增管线</h3>
    <div class="row">
      <div><label>名称</label><input v-model="newPipe.name" /></div>
      <div><label>直径(m)</label><input type="number" step="0.01" v-model="newPipe.diameter" /></div>
    </div>
    <div class="row">
      <div><label>断面 s</label><input type="number" step="0.01" min="0" max="1" v-model="newPipe.s" /></div>
      <div><label>法向偏移(m)</label><input type="number" step="0.05" v-model="newPipe.offset" /></div>
    </div>
    <div class="row">
      <div><label>起始里程</label><input type="number" v-model="newPipe.from" /></div>
      <div><label>终止里程</label><input type="number" v-model="newPipe.to" /></div>
    </div>
    <button @click="addPipe">添加管线</button>
  </div>
</template>
