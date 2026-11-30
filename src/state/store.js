import { create } from 'zustand'
import { SECTIONS, sceneBounds } from '../engine/sampleData'
import { ensureGrid, getGrid, strokeArea } from '../engine/mask'
import { analyzeUnderbreak } from '../engine/geometry'

const DEFAULT_LAYERS = {
  geo: { visible: true, opacity: 0.55, color: '#b08968', locked: true },
  measured: { visible: true, opacity: 0.6, color: '#e85d45' },
  design: { visible: true, opacity: 0.85, color: '#2f6fed' },
}

function makeView() {
  return {
    offset: { x: 0, y: 0 },
    layers: JSON.parse(JSON.stringify(DEFAULT_LAYERS)),
    overStrokes: [], // {id, area, labelX, labelY, time}
    underRegions: [], // {id, polygon, area, maxDepth, location}
    maskVersion: 0,
    scanVersion: 0,
  }
}

const HISTORY_LIMIT = 100
let uid = 0
const nextId = (p) => `${p}-${Date.now().toString(36)}-${uid++}`

const initialView = Object.fromEntries(SECTIONS.map((s) => [s.id, makeView()]))
// 预建各断面蒙版格网
const bounds = sceneBounds()
for (const s of SECTIONS) ensureGrid(s.id, bounds)

export const useStore = create((set, get) => ({
  role: 'technician', // designer | technician
  tool: 'brush', // pan | brush | polygon | move
  brushSize: 26, // 屏幕像素
  sections: SECTIONS,
  activeSectionId: SECTIONS[0].id,
  view: initialView,
  history: Object.fromEntries(SECTIONS.map((s) => [s.id, { past: [], future: [] }])),
  viewport: { scale: 90, stageX: 0, stageY: 0 }, // px/米,stage 平移
  overbreakColor: '#ff7a45',
  underbreakColor: '#7c5cff',

  setRole: (role) => set({ role }),
  setTool: (tool) => set({ tool }),
  setBrushSize: (brushSize) => set({ brushSize: Math.max(4, Math.min(120, brushSize)) }),
  setViewport: (patch) => set((st) => ({ viewport: { ...st.viewport, ...patch } })),

  activeSection: () => {
    const st = get()
    return st.sections.find((s) => s.id === st.activeSectionId)
  },

  setSection: (id) => {
    if (get().activeSectionId === id) return
    set({ activeSectionId: id, tool: get().tool === 'pan' ? 'pan' : get().tool })
  },

  /** 设计侧:图层样式/锁定 —— 不进撤销栈,不中断进行中的笔刷 */
  updateLayer: (layer, patch) =>
    set((st) => {
      const sid = st.activeSectionId
      const v = st.view[sid]
      return {
        view: {
          ...st.view,
          [sid]: { ...v, layers: { ...v.layers, [layer]: { ...v.layers[layer], ...patch } } },
        },
      }
    }),

  importOutlines: ({ designOutline, measuredOutline }) =>
    set((st) => {
      const sid = st.activeSectionId
      const sections = st.sections.map((s) =>
        s.id === sid
          ? {
              ...s,
              designOutline: designOutline ?? s.designOutline,
              measuredOutline: measuredOutline ?? s.measuredOutline,
            }
          : s
      )
      const v = st.view[sid]
      return {
        sections,
        view: {
          ...st.view,
          [sid]: { ...v, scanVersion: v.scanVersion + 1, maskVersion: v.maskVersion + 1 },
        },
      }
    }),

  /** 笔刷提交:touched 为 [[cellIdx, oldValue],...],label 为隧道局部工程坐标 */
  commitStroke: (touched, label) => {
    const st = get()
    const sid = st.activeSectionId
    if (!touched.length) return
    const area = strokeArea(touched)
    const stroke = {
      id: nextId('st'),
      area,
      labelX: label[0],
      labelY: label[1],
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
    }
    const v = st.view[sid]
    pushHistory(set, get, { type: 'stroke', sectionId: sid, touched, stroke })
    set((s) => ({
      view: {
        ...s.view,
        [sid]: {
          ...v,
          overStrokes: [...v.overStrokes, stroke],
          maskVersion: v.maskVersion + 1,
        },
      },
    }))
  },

  /** 欠挖圈选提交:即时分析最大欠挖深度与位置 */
  commitPolygon: (polygon) => {
    const st = get()
    const sid = st.activeSectionId
    const sec = st.sections.find((s) => s.id === sid)
    const analysis = analyzeUnderbreak(polygon, sec.designOutline, sec.measuredOutline)
    const region = {
      id: nextId('ub'),
      polygon,
      area: analysis.area,
      maxDepth: analysis.maxDepth,
      location: analysis.location,
    }
    pushHistory(set, get, { type: 'polygon', sectionId: sid, regionId: region.id })
    const v = st.view[sid]
    set((s) => ({
      view: { ...s.view, [sid]: { ...v, underRegions: [...v.underRegions, region] } },
    }))
  },

  removeRegion: (regionId) =>
    set((st) => {
      const sid = st.activeSectionId
      const v = st.view[sid]
      pushHistory(set, get, { type: 'polygon-remove', sectionId: sid, region: v.underRegions.find((r) => r.id === regionId) })
      return {
        view: {
          ...st.view,
          [sid]: { ...v, underRegions: v.underRegions.filter((r) => r.id !== regionId) },
        },
      }
    }),

  /** 移动图层:拖动结束提交一步,过程中组件直接改节点不走 React */
  commitMove: (from, to) => {
    const st = get()
    const sid = st.activeSectionId
    if (Math.abs(from.x - to.x) < 1e-6 && Math.abs(from.y - to.y) < 1e-6) return
    pushHistory(set, get, { type: 'move', sectionId: sid, from, to })
    const v = st.view[sid]
    set((s) => ({ view: { ...s.view, [sid]: { ...v, offset: { ...to } } } }))
  },

  undo: () => applyHistory(set, get, -1),
  redo: () => applyHistory(set, get, 1),
}))

function pushHistory(set, get, entry) {
  const sid = entry.sectionId
  const h = get().history[sid]
  const past = [...h.past, entry]
  if (past.length > HISTORY_LIMIT) past.shift()
  set((st) => ({
    history: { ...st.history, [sid]: { past, future: [] } },
  }))
}

function applyHistory(set, get, dir) {
  const st = get()
  const sid = st.activeSectionId
  const h = st.history[sid]
  const stack = dir < 0 ? h.past : h.future
  if (!stack.length) return
  const entry = stack[stack.length - 1]
  const v = st.view[sid]
  let viewPatch = null

  if (entry.type === 'stroke') {
    const grid = getGrid(sid)
    if (dir < 0) grid.restore(entry.touched)
    else for (const [idx] of entry.touched) grid.cells[idx] = 1
    viewPatch = {
      maskVersion: v.maskVersion + 1,
      overStrokes:
        dir < 0
          ? v.overStrokes.filter((o) => o.id !== entry.stroke.id)
          : [...v.overStrokes, entry.stroke],
    }
  } else if (entry.type === 'polygon' || entry.type === 'polygon-remove') {
    const removed = entry.type === 'polygon'
    const exists = v.underRegions.some((r) => r.id === entry.regionId)
    if (dir < 0) {
      viewPatch = {
        underRegions: removed
          ? v.underRegions.filter((r) => r.id !== entry.regionId)
          : [...v.underRegions, entry.region],
      }
    } else {
      viewPatch = {
        underRegions: removed
          ? exists
            ? v.underRegions
            : [...v.underRegions, entry.region]
          : v.underRegions.filter((r) => r.id !== entry.regionId),
      }
    }
  } else if (entry.type === 'move') {
    const target = dir < 0 ? entry.from : entry.to
    viewPatch = { offset: { ...target } }
  }

  const nextPast = dir < 0 ? h.past.slice(0, -1) : [...h.past, entry]
  const nextFuture = dir < 0 ? [...h.future, entry] : h.future.slice(0, -1)
  set((s) => ({
    history: { ...s.history, [sid]: { past: nextPast, future: nextFuture } },
    view: viewPatch ? { ...s.view, [sid]: { ...s.view[sid], ...viewPatch } } : s.view,
  }))
}

