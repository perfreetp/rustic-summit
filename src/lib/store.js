// 全局状态:项目、当前层、选择、视图、撤销、持久化
import { writable, get } from 'svelte/store';

export const project = writable(null);
export const currentFloorId = writable(null);
export const selectedPointId = writable(null);
export const selectedUnitId = writable(null);
export const overlayMode = writable('none'); // none | above | below
export const snapOn = writable(true);
export const addPointMode = writable(false);
export const view = writable({ scale: 30, cx: 300, cy: 300 });
export const statusMsg = writable('就绪');
export const undoCount = writable(0);

const undoStack = [];

export function pushUndo() {
  const p = get(project);
  if (!p) return;
  undoStack.push(JSON.stringify(p));
  if (undoStack.length > 60) undoStack.shift();
  undoCount.set(undoStack.length);
}

export function undo() {
  if (!undoStack.length) return;
  project.set(JSON.parse(undoStack.pop()));
  undoCount.set(undoStack.length);
  statusMsg.set('已撤销');
}

/** 就地修改项目并触发响应式刷新 */
export function updateProject(fn) {
  project.update((p) => { fn(p); return p; });
}

// —— 持久化:自动保存到 localStorage,成果可导出/导入续编 ——
const LS_KEY = 'sbs.project.v1';
let saveTimer = null;
project.subscribe((p) => {
  clearTimeout(saveTimer);
  if (!p) return;
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch (e) { /* 忽略配额错误 */ }
  }, 400);
});

export function loadSaved() {
  try {
    const s = localStorage.getItem(LS_KEY);
    return s ? JSON.parse(s) : null;
  } catch (e) { return null; }
}

export function clearSaved() {
  try { localStorage.removeItem(LS_KEY); } catch (e) { /* ignore */ }
}

export function toast(msg) {
  statusMsg.set(msg);
}
