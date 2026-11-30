import { computed, reactive, shallowRef } from 'vue'
import type {
  ConflictEntry,
  ProjectState,
  Snapshot,
  SupportComponent
} from './types'
import {
  applySegmentAdjust,
  generateArches,
  generateMesh,
  generateRods,
  nextId,
  refitAfterProfileChange,
  resolveNeighborAvoidance,
  validateAll,
  type GenerateOptions
} from './rules'
import { arcLength as calcArcLength } from './arcLength'
import { createDefaultProject } from './defaults'

const HISTORY_LIMIT = 100

interface Store {
  project: ProjectState
  past: Snapshot[]
  future: Snapshot[]
  conflicts: ConflictEntry[]
  selectedId: string | null
  /** 冲突高亮的构件编号集合 */
  conflictCodes: Set<string>
  /** 正在三维拖动的构件 id（拖动期间不重复压快照） */
  dragId: string | null
}

const store = reactive<Store>({
  project: createDefaultProject(),
  past: [],
  future: [],
  conflicts: [],
  selectedId: null,
  conflictCodes: new Set(),
  dragId: null
})

const conflictPoint = shallowRef<ConflictEntry | null>(null)

function deepClone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T
}

function clone(state: ProjectState): ProjectState {
  return deepClone(state)
}

function revalidate() {
  store.conflicts = validateAll(store.project)
  store.conflictCodes = new Set(store.conflicts.flatMap((c) => [c.a, c.b]))
}

// 初始先校验一次
revalidate()

/** 在变更前压入快照；fn 执行变更；变更后重新校验 */
function commit(label: string, fn: () => void) {
  const snap: Snapshot = {
    label,
    state: clone(store.project),
    time: Date.now()
  }
  store.past.push(snap)
  if (store.past.length > HISTORY_LIMIT) store.past.shift()
  store.future = []
  fn()
  revalidate()
}

function restore(snap: Snapshot) {
  store.project = clone(snap.state)
  if (!store.project.components.some((c) => c.id === store.selectedId)) {
    store.selectedId = null
  }
  revalidate()
}

export function useProjectStore() {
  const project = computed(() => store.project)

  const canUndo = computed(() => store.past.length > 0)
  const canRedo = computed(() => store.future.length > 0)

  function undo() {
    const snap = store.past.pop()
    if (!snap) return
    store.future.push({ label: '当前状态', state: clone(store.project), time: Date.now() })
    restore(snap)
  }

  function redo() {
    const snap = store.future.pop()
    if (!snap) return
    store.past.push({ label: '重做点', state: clone(store.project), time: Date.now() })
    restore(snap)
  }

  /** 回退到历史列表中第 index 步（0 = 最早），其后的状态进入 redo 栈 */
  function jumpToHistory(index: number) {
    if (index < 0 || index >= store.past.length) return
    // 当前状态先进 future
    store.future.push({ label: '回退前状态', state: clone(store.project), time: Date.now() })
    // 目标之后的快照依次压入 future（逆序弹出、逆序还原）
    const moved: Snapshot[] = []
    while (store.past.length - 1 > index) {
      moved.push(store.past.pop()!)
    }
    for (const m of moved.reverse()) store.future.push(m)
    const target = store.past.pop()!
    restore(target)
  }

  function history() {
    return store.past.map((s, i) => ({ index: i, label: s.label, time: s.time }))
  }

  function futureHistory() {
    return store.future.map((s, i) => ({ index: i, label: s.label, time: s.time }))
  }

  // ---------- 构件生成 ----------
  function addRods(opt: GenerateOptions) {
    commit(`批量布置${opt.kind === 'bolt' ? '锚杆' : '锚索'}`, () => {
      const created = generateRods(store.project, opt)
      store.project.components.push(...created)
    })
  }

  function addArches(specId: string, bay: number, from: number, to: number) {
    commit('架设钢棚', () => {
      const created = generateArches(store.project, specId, bay, from, to, nextId('batch'))
      store.project.components.push(...created)
    })
  }

  function addMesh(specId: string, sheetLength: number, from: number, to: number) {
    commit('铺设金属网', () => {
      const created = generateMesh(store.project, specId, sheetLength, from, to, nextId('batch'))
      store.project.components.push(...created)
    })
  }

  // ---------- 单根编辑 ----------
  function select(id: string | null) {
    store.selectedId = id
  }

  /** 三维拖动开始：压入拖动前快照（一次拖动只占一条历史） */
  function beginDrag(id: string) {
    const c = store.project.components.find((x) => x.id === id)
    if (!c) return
    store.future = []
    const snap: Snapshot = { label: `拖动 ${c.code}`, state: clone(store.project), time: Date.now() }
    store.past.push(snap)
    if (store.past.length > HISTORY_LIMIT) store.past.shift()
    store.dragId = id
  }

  /** 拖动过程中实时应用，不产生历史 */
  function applyDragLive(patch: Partial<Pick<SupportComponent, 'angleDeg' | 'station' | 's'>>) {
    const c = store.project.components.find((x) => x.id === store.dragId)
    if (!c) return
    Object.assign(c, patch)
    c.manual = true
    resolveNeighborAvoidance(store.project, c.id)
    revalidate()
  }

  /** 拖动结束：清理拖动态（快照已在 beginDrag 压入） */
  function endDrag() {
    store.dragId = null
  }

  function updateComponent(id: string, patch: Partial<SupportComponent>) {
    const c = store.project.components.find((x) => x.id === id)
    if (!c) return
    commit(`手动修改 ${c.code}`, () => {
      Object.assign(c, patch)
      c.manual = true
    })
  }

  function removeComponent(id: string) {
    const c = store.project.components.find((x) => x.id === id)
    if (!c) return
    commit(`删除 ${c.code}`, () => {
      store.project.components = store.project.components.filter((x) => x.id !== id)
      if (store.selectedId === id) store.selectedId = null
    })
  }

  // ---------- 分段批量调整 ----------
  function adjustSegment(
    segId: string,
    patch: { rowSpacing?: number; spacing?: number; angleDeg?: number },
    kind: 'bolt' | 'cable'
  ) {
    const seg = store.project.segments.find((s) => s.id === segId)
    if (!seg) return
    commit(`分段重排（${seg.name}）`, () => {
      applySegmentAdjust(store.project, seg, patch, kind)
    })
  }

  // ---------- 轮廓 / 中心线 ----------
  function updateProfile(patch: Partial<ProjectState['profile']>) {
    commit('修改断面轮廓', () => {
      const oldArc = calcArcLength(store.project.profile)
      Object.assign(store.project.profile, patch)
      refitAfterProfileChange(store.project, oldArc)
    })  }

  function updateCenterline(points: ProjectState['centerline']['points']) {
    commit('调整巷道中心线', () => {
      store.project.centerline.points = points
    })
  }

  // ---------- 管线 ----------
  function addPipeline(pipe: ProjectState['pipelines'][number]) {
    commit('添加管线', () => {
      store.project.pipelines.push(pipe)
    })
  }

  function removePipeline(id: string) {
    commit('删除管线', () => {
      store.project.pipelines = store.project.pipelines.filter((p) => p.id !== id)
    })
  }

  // ---------- 规则参数 ----------
  function updateRules(patch: Partial<Pick<ProjectState, 'angleLimit' | 'minSpacing' | 'collisionGap'>>) {
    commit('修改校验规则', () => {
      Object.assign(store.project, patch)
    })
  }

  // ---------- 工程存取 ----------
  function exportJson(): string {
    return JSON.stringify(store.project, null, 2)
  }

  function importJson(json: string) {
    const loaded = JSON.parse(json) as ProjectState
    commit('导入工程', () => {
      store.project = loaded
    })
  }

  function focusConflict(c: ConflictEntry) {
    conflictPoint.value = c
  }

  return {
    store,
    project,
    canUndo,
    canRedo,
    conflictPoint,
    undo,
    redo,
    jumpToHistory,
    history,
    futureHistory,
    addRods,
    addArches,
    addMesh,
    select,
    updateComponent,
    beginDrag,
    applyDragLive,
    endDrag,
    removeComponent,
    adjustSegment,
    updateProfile,
    updateCenterline,
    addPipeline,
    removePipeline,
    updateRules,
    exportJson,
    importJson,
    focusConflict
  }
}
