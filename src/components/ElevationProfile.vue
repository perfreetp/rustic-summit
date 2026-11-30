<script setup lang="ts">
import { computed } from 'vue'
import type { Courtyard, VillageRoad } from '../types.ts'
import { roadElevAt } from '../lib/geometry.ts'

const props = defineProps<{
  road: VillageRoad
  courtyards: Courtyard[]
  selectedNodeId: string | null
}>()

const W = 560
const H = 190
const PAD_L = 46
const PAD_R = 14
const PAD_T = 16
const PAD_B = 30

const data = computed(() => {
  const yards = [...props.courtyards].sort((a, b) => a.chainage - b.chainage)
  const maxCh = Math.max(...yards.map((c) => c.chainage)) + 6
  const elevs = yards.map((c) => c.platformElev)
  yards.forEach((c) => elevs.push(roadElevAt(props.road, c.chainage)))
  const minE = Math.min(...elevs) - 0.6
  const maxE = Math.max(...elevs) + 0.6
  const x = (ch: number) => PAD_L + (ch / maxCh) * (W - PAD_L - PAD_R)
  const y = (e: number) => PAD_T + (1 - (e - minE) / (maxE - minE)) * (H - PAD_T - PAD_B)
  const roadPts = yards.map((c) => ({ x: x(c.chainage), y: y(roadElevAt(props.road, c.chainage)) }))
  const yardPts = yards.map((c) => ({ x: x(c.chainage), y: y(c.platformElev), c }))
  const roadLine = roadPts.map((p) => `${p.x},${p.y}`).join(' ')
  const yardLine = yardPts.map((p) => `${p.x},${p.y}`).join(' ')
  const grid = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const e = minE + t * (maxE - minE)
    return { y: y(e), label: e.toFixed(1) }
  })
  return { yards, maxCh, minE, maxE, x, y, roadPts, yardPts, roadLine, yardLine, grid }
})
</script>

<template>
  <svg class="elev-svg" :viewBox="'0 0 ' + W + ' ' + H" role="img" aria-label="沿路高程剖面">
    <g v-for="(g, i) in data.grid" :key="i">
      <line :x1="PAD_L" :x2="W - PAD_R" :y1="g.y" :y2="g.y" stroke="#243047" stroke-width="1" />
      <text :x="PAD_L - 6" :y="g.y + 3" fill="#7c8db0" font-size="9" text-anchor="end">{{ g.label }}</text>
    </g>
    <polyline
      :points="data.roadLine"
      fill="none"
      stroke="#7c8db0"
      stroke-width="2"
      stroke-dasharray="5 3"
    />
    <text :x="data.roadPts[data.roadPts.length - 1].x - 70" :y="data.roadPts[0].y - 6" fill="#7c8db0" font-size="10">
      路面 (纵坡 {{ road.slopePct }}%)
    </text>
    <polyline
      :points="data.yardLine"
      fill="none"
      stroke="#5fa8d3"
      stroke-width="1.6"
    />
    <g v-for="p in data.yardPts" :key="p.c.id">
      <circle :cx="p.x" :cy="p.y" r="3.4" :fill="p.c.no === 37 ? '#ffe066' : '#5fa8d3'" />
      <text :x="p.x" :y="p.y - 8" fill="#d8e0f0" font-size="10" text-anchor="middle">{{ p.c.no }}</text>
      <text :x="p.x" :y="H - 10" fill="#7c8db0" font-size="9" text-anchor="middle">{{ p.c.chainage }}m</text>
    </g>
  </svg>
</template>
