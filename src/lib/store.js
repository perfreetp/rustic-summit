// 全局状态:切面位置、吸附开关、撤销/重做历史、对照剖面、提示
import { writable, derived, get } from 'svelte/store';
import { sampleSection } from './section.js';
import { X_MIN, X_MAX } from './terrain.js';

export const S_MIN = X_MIN + 4;
export const S_MAX = X_MAX - 4;

export const cutS = writable(-20);
export const snapEnabled = writable(true);
export const pinnedA = writable(null); // { s, section, label }
export const pinnedB = writable(null);
export const cameraResetToken = writable(0);

export const toast = writable(null);
let toastTimer = null;
export function showToast(msg) {
  toast.set({ msg, id: Date.now() });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.set(null), 2400);
}

export const clampS = (s) => Math.min(S_MAX, Math.max(S_MIN, s));

// ---- 撤销/重做:按切面位置整步回退 ----
// past 为已提交位置序列(末尾即当前),future 为可重做序列
export const history = writable({ past: [-20], future: [] });

export function commitPosition(s) {
  s = clampS(s);
  history.update((h) => {
    const cur = h.past[h.past.length - 1];
    if (Math.abs(cur - s) < 0.5) return h;
    return { past: [...h.past, s].slice(-80), future: [] };
  });
}

export function undo() {
  const h = get(history);
  if (h.past.length < 2) { showToast('已是最早的切面位置'); return; }
  const past = h.past.slice();
  const cur = past.pop();
  const prev = past[past.length - 1];
  history.set({ past, future: [cur, ...h.future] });
  cutS.set(prev);
  showToast(`撤销 → 切面 x = ${prev.toFixed(0)} m`);
}

export function redo() {
  const h = get(history);
  if (!h.future.length) { showToast('没有可重做的位置'); return; }
  const [next, ...future] = h.future;
  history.set({ past: [...h.past, next], future });
  cutS.set(next);
  showToast(`重做 → 切面 x = ${next.toFixed(0)} m`);
}

export const canUndo = derived(history, (h) => h.past.length > 1);
export const canRedo = derived(history, (h) => h.future.length > 0);

// 当前剖面数据(拖动时实时重算)
export const section = derived(cutS, (s) => sampleSection(s));

// 钉住当前剖面到对照窗
export function pin(which) {
  const s = get(cutS);
  const snap = { s, section: sampleSection(s), label: `${which} · x=${s.toFixed(0)}m` };
  if (which === 'A') pinnedA.set(snap); else pinnedB.set(snap);
  showToast(`已钉为对照剖面 ${which}(x = ${s.toFixed(0)} m)`);
}
