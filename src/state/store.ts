import { createSignal } from "solid-js";
import type { MateConstraint, PartGroup, PartState, ToolKind, ViewKind } from "../types";
import { uid } from "../lib/math";

/** 纯几何数据:世界空间烘焙,网格始终单位变换 */
export interface PartGeometry {
  positions: Float32Array;
  indices: Int32Array;
}

/** 缝点链接:两个分件上重合的顶点对,挤出/移动时一起走,保证不留缝 */
export interface SeamLink {
  id: string;
  partA: string;
  partB: string;
  vertA: number;
  vertB: number;
}

export interface EditorState {
  parts: Record<string, PartState>;
  geometry: Record<string, PartGeometry>;
  /** 分件父子顺序(切割产生的新件挂在源件下) */
  children: Record<string, string[]>;
  rootIds: string[];
  constraints: MateConstraint[];
  seams: SeamLink[];
  /** 全局单调序号,回退不回收 */
  nextSeq: number;
  /** 参数化尺寸(当前总长 / 轴距),用于按比例重排 */
  totalLength: number;
  wheelbase: number;
  baseLength: number;
  baseWheelbase: number;
}

export interface History {
  past: EditorState[];
  future: EditorState[];
}

function cloneState(s: EditorState): EditorState {
  const geometry: Record<string, PartGeometry> = {};
  for (const [id, g] of Object.entries(s.geometry)) {
    geometry[id] = { positions: new Float32Array(g.positions), indices: new Int32Array(g.indices) };
  }
  return {
    parts: structuredClone(s.parts),
    geometry,
    children: structuredClone(s.children),
    rootIds: [...s.rootIds],
    constraints: structuredClone(s.constraints),
    seams: structuredClone(s.seams),
    nextSeq: s.nextSeq,
    totalLength: s.totalLength,
    wheelbase: s.wheelbase,
    baseLength: s.baseLength,
    baseWheelbase: s.baseWheelbase,
  };
}

export function createInitialState(): EditorState {
  return {
    parts: {},
    geometry: {},
    children: {},
    rootIds: [],
    constraints: [],
    seams: [],
    nextSeq: 1,
    totalLength: 0,
    wheelbase: 0,
    baseLength: 0,
    baseWheelbase: 0,
  };
}

export function createEditorStore() {
  const [state, setState] = createSignal<EditorState>(createInitialState());
  const [history, setHistory] = createSignal<History>({ past: [], future: [] });
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [hoverGroup, setHoverGroup] = createSignal<PartGroup | null>(null);
  const [activeGroupFilter, setActiveGroupFilter] = createSignal<PartGroup | null>(null);
  const [tool, setTool] = createSignal<ToolKind>("select");
  const [view, setView] = createSignal<ViewKind>("perspective");
  const [statusMessage, setStatusMessage] = createSignal("");

  /** 提交新状态:当前状态压入 past,清空 future */
  function commit(next: EditorState, message = "") {
    setHistory((h) => ({ past: [...h.past, cloneState(state())], future: [] }));
    setState(next);
    if (message) setStatusMessage(message);
  }

  function undo(): boolean {
    const h = history();
    if (h.past.length === 0) return false;
    const prev = h.past[h.past.length - 1];
    setHistory({ past: h.past.slice(0, -1), future: [cloneState(state()), ...h.future] });
    setState(prev);
    // 选中件若已不存在则清掉,但约束/编号随快照整体恢复
    if (selectedId() && !prev.parts[selectedId()!]) setSelectedId(null);
    return true;
  }

  function redo(): boolean {
    const h = history();
    if (h.future.length === 0) return false;
    const [next, ...rest] = h.future;
    setHistory({ past: [...h.past, cloneState(state())], future: rest });
    setState(next);
    if (selectedId() && !next.parts[selectedId()!]) setSelectedId(null);
    return true;
  }

  function mutate(fn: (draft: EditorState) => void, message = "") {
    const draft = cloneState(state());
    fn(draft);
    commit(draft, message);
  }

  return {
    state,
    history,
    selectedId,
    setSelectedId,
    hoverGroup,
    setHoverGroup,
    activeGroupFilter,
    setActiveGroupFilter,
    tool,
    setTool,
    view,
    setView,
    statusMessage,
    setStatusMessage,
    commit,
    undo,
    redo,
    mutate,
    /** 分配一个新序号(单调,回退不回收) */
    allocSeq: () => state().nextSeq,
    newId: () => uid("part"),
  };
}

export type EditorStore = ReturnType<typeof createEditorStore>;

/** 在切割后自动生成缝点链接:两侧封盖顶点重合即链接 */
export function buildSeamLinks(
  partA: string,
  partB: string,
  posA: Float32Array,
  posB: Float32Array,
  tolerance = 1e-3,
): SeamLink[] {
  const links: SeamLink[] = [];
  const tol2 = tolerance * tolerance;
  const nA = posA.length / 3;
  const nB = posB.length / 3;
  // 空间哈希 B 侧
  const cell = Math.max(tolerance, 1e-4);
  const hash = new Map<string, number[]>();
  for (let i = 0; i < nB; i++) {
    const k = `${Math.floor(posB[i * 3] / cell)},${Math.floor(posB[i * 3 + 1] / cell)},${Math.floor(
      posB[i * 3 + 2] / cell,
    )}`;
    const bucket = hash.get(k);
    if (bucket) bucket.push(i);
    else hash.set(k, [i]);
  }
  for (let i = 0; i < nA; i++) {
    const cx = Math.floor(posA[i * 3] / cell);
    const cy = Math.floor(posA[i * 3 + 1] / cell);
    const cz = Math.floor(posA[i * 3 + 2] / cell);
    outer: for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = hash.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!bucket) continue;
          for (const j of bucket) {
            const ex = posA[i * 3] - posB[j * 3];
            const ey = posA[i * 3 + 1] - posB[j * 3 + 1];
            const ez = posA[i * 3 + 2] - posB[j * 3 + 2];
            if (ex * ex + ey * ey + ez * ez <= tol2) {
              links.push({ id: uid("seam"), partA, partB, vertA: i, vertB: j });
              break outer;
            }
          }
        }
  }
  return links;
}
