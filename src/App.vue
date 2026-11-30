<template>
  <div class="app">
    <header class="topbar">
      <h1>产权空间剖切叠合核对系统</h1>
      <nav>
        <button :class="{ on: store.view === 'section' }" @click="store.view = 'section'">① 剖切页</button>
        <button :class="{ on: store.view === 'overlay' }" @click="gotoOverlay">② 叠合核对页</button>
      </nav>
      <div class="meta">{{ SURVEY.project }} · {{ SURVEY.reportNo }}</div>
    </header>
    <main>
      <!-- 两个视图常驻挂载(v-show),画布与标记状态在切换时不丢失 -->
      <SectionView v-show="store.view === 'section'" />
      <OverlayView v-show="store.view === 'overlay'" />
    </main>
  </div>
</template>

<script setup>
import { store } from './store'
import { SURVEY } from './data/building'
import SectionView from './views/SectionView.vue'
import OverlayView from './views/OverlayView.vue'

function gotoOverlay() {
  // 剖切页选定的剖切层即为叠合核对当前层(最高只能核到 floors-1,需要上一层做叠合)
  store.currentFloor = Math.min(store.cutFloor, SURVEY.floors - 1)
  store.view = 'overlay'
}
</script>
