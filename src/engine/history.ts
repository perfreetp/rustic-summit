// 撤销/重做：按笔划记录脏区 before 快照，避免整张大画布的全量拷贝
import type { DeltaPatch, HistoryEntry, HistoryKind } from './types';
import { inflateBounds, type Bounds } from './geometry';
export class HistoryStack {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  /** 当前笔划已累计的脏区并集，用于只对新增区域补拍快照 */
  private strokeUnion: Bounds | null = null;
  private strokePatches: DeltaPatch[] = [];
  private limit = 40;
  onChange?: (canUndo: boolean, canRedo: boolean) => void;

  private emit() {
    this.onChange?.(this.undoStack.length > 0, this.redoStack.length > 0);
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  /** 拍下某脏区在落笔前的像素；同一笔划内仅对并集的新增部分补拍 */
  captureRegion(
    mask: HTMLCanvasElement,
    bounds: Bounds,
    maxW: number,
    maxH: number,
    pad = 4,
  ): void {
    const box = inflateBounds(bounds, pad, maxW, maxH);
    if (!this.strokeUnion) {
      this.strokeUnion = { ...box };
      this.strokePatches.push(this.snapshot(mask, box));
      return;
    }
    // 与已有并集求“新增部分”：用包围盒差集近似（拆成最多 4 个矩形）
    const parts = rectDifference(box, this.strokeUnion);
    for (const part of parts) this.strokePatches.push(this.snapshot(mask, part));
    this.strokeUnion = {
      x: Math.min(this.strokeUnion.x, box.x),
      y: Math.min(this.strokeUnion.y, box.y),
      w: Math.max(this.strokeUnion.x + this.strokeUnion.w, box.x + box.w) -
        Math.min(this.strokeUnion.x, box.x),
      h: Math.max(this.strokeUnion.y + this.strokeUnion.h, box.y + box.h) -
        Math.min(this.strokeUnion.y, box.y),
    };
  }

  private snapshot(mask: HTMLCanvasElement, b: Bounds): DeltaPatch {
    const ctx = mask.getContext('2d', { willReadFrequently: true })!;
    const before = ctx.getImageData(b.x, b.y, b.w, b.h);
    return { x: b.x, y: b.y, w: b.w, h: b.h, before };
  }

  beginStroke(): void {
    this.strokeUnion = null;
    this.strokePatches = [];
  }

  /** 结束笔划/变换，落一条历史；同时拍下各脏区 after 供重做 */
  commit(kind: HistoryKind, label: string, mask?: HTMLCanvasElement): void {
    if (this.strokePatches.length === 0) return;
    if (mask) {
      const ctx = mask.getContext('2d', { willReadFrequently: true })!;
      for (const p of this.strokePatches) {
        p.after = ctx.getImageData(p.x, p.y, p.w, p.h);
      }
    }
    this.undoStack.push({ kind, label, patches: this.strokePatches });
    if (this.undoStack.length > this.limit) {
      const old = this.undoStack.shift()!;
      old.patches.length = 0;
    }
    this.redoStack = [];
    this.strokeUnion = null;
    this.strokePatches = [];
    this.emit();
  }

  /** 撤销：按补丁逆序把 before 贴回蒙版 */
  undo(mask: HTMLCanvasElement): HistoryEntry | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    const ctx = mask.getContext('2d')!;
    for (let i = entry.patches.length - 1; i >= 0; i--) {
      const p = entry.patches[i];
      ctx.putImageData(p.before, p.x, p.y);
    }
    this.redoStack.push(entry);
    this.emit();
    return entry;
  }

  /** 重做：把 after 贴回蒙版 */
  redo(mask: HTMLCanvasElement): HistoryEntry | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    const ctx = mask.getContext('2d')!;
    for (const p of entry.patches) {
      if (p.after) ctx.putImageData(p.after, p.x, p.y);
    }
    this.undoStack.push(entry);
    this.emit();
    return entry;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.strokeUnion = null;
    this.strokePatches = [];
    this.emit();
  }
}

/** 矩形 a 减去矩形 b 后，拆成至多 4 个不重叠矩形 */
function rectDifference(a: Bounds, b: Bounds): Bounds[] {
  if (
    a.x + a.w <= b.x ||
    b.x + b.w <= a.x ||
    a.y + a.h <= b.y ||
    b.y + b.h <= a.y
  ) {
    return [{ ...a }]; // 不相交
  }
  const ix = Math.max(a.x, b.x);
  const iy = Math.max(a.y, b.y);
  const ir = Math.min(a.x + a.w, b.x + b.w);
  const ib = Math.min(a.y + a.h, b.y + b.h);
  const out: Bounds[] = [];
  // 左条
  if (ix > a.x) out.push({ x: a.x, y: a.y, w: ix - a.x, h: a.h });
  // 右条
  if (ir < a.x + a.w) out.push({ x: ir, y: a.y, w: a.x + a.w - ir, h: a.h });
  // 中上
  if (iy > a.y) out.push({ x: ix, y: a.y, w: ir - ix, h: iy - a.y });
  // 中下
  if (ib < a.y + a.h) out.push({ x: ix, y: ib, w: ir - ix, h: a.y + a.h - ib });
  return out.filter((r) => r.w > 0 && r.h > 0);
}
