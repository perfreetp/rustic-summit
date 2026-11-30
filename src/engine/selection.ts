// 选区变换 / 植被重生成 / 合成导出，挂到 PlannerEngine 原型上
import { Rect } from 'fabric';
import { PlannerEngine } from './PlannerEngine';
import { scatterTrees, scatterVegetation } from './vegetation';
import { app, setApp } from './state';
import type { LayerId } from './types';
import { inflateBounds, type Bounds } from './geometry';

const PROTO = PlannerEngine.prototype as unknown as Record<string, unknown>;
const RENDER_IDS: LayerId[] = ['base', 'gravel', 'wet', 'veg', 'trees'];

/** 创建一个透明变换框（选区），蒙版内容随框一起缩放/旋转 */
PROTO.createSelection = function (this: PlannerEngine, bounds?: Bounds): void {
  this.discardSelection();
  const b =
    bounds ??
    inflateBounds(
      { x: this.width * 0.32, y: this.height * 0.34, w: this.width * 0.3, h: this.height * 0.26 },
      0,
      this.width,
      this.height,
    );
  const rect = new Rect({
    left: b.x,
    top: b.y,
    width: b.w,
    height: b.h,
    fill: 'rgba(80, 170, 255, 0.08)',
    stroke: '#4fc3ff',
    strokeWidth: 2 / this.fabric.getZoom(),
    strokeDashArray: [10, 6],
    cornerColor: '#4fc3ff',
    cornerStyle: 'circle',
    cornerSize: 12,
    transparentCorners: false,
    selectable: true,
    evented: true,
  });
  this.fabric.add(rect);
  this.fabric.setActiveObject(rect);
  this.selection = rect;

  rect.on('scaling', () => this.syncMaskToSelection());
  rect.on('rotating', () => this.syncMaskToSelection());
  rect.on('moving', () => this.syncMaskToSelection());
  rect.on('modified', () => this.commitSelectionTransform());
  this.fabric.requestRenderAll();
};

/**
 * 选区缩放/旋转/移动时，让蒙版像素跟随同一仿射矩阵。
 * 关键点：每帧都从手势开始时保存的原始像素恢复，再按
 * “当前矩阵 × 初始矩阵逆”重贴，杜绝多次插值累积造成的偏移。
 */
PROTO.syncMaskToSelection = function (this: PlannerEngine): void {
  const rect = this.selection;
  if (!rect) return;

  // 手势第一次触发：保存初始矩阵与原始像素
  if (!this.transformSnapshot) {
    const ob = sceneBoundsOf(rect, this.fabric.viewportTransform!);
    const box = inflateBounds(ob, 8, this.width, this.height);
    const mctx = this.layers.mask.getContext('2d', { willReadFrequently: true })!;
    const data = mctx.getImageData(box.x, box.y, box.w, box.h);
    const tmp = document.createElement('canvas');
    tmp.width = box.w;
    tmp.height = box.h;
    tmp.getContext('2d')!.putImageData(data, 0, 0);
    this.transformSnapshot = { x: box.x, y: box.y, w: box.w, h: box.h, data, tmp };
    this.initialMatrix = rect.calcOwnMatrix().slice() as number[];
    this.history.beginStroke();
    this.history.captureRegion(this.layers.mask, box, this.width, this.height);
  }

  const snap = this.transformSnapshot;
  const mask = this.layers.mask;
  const ctx = mask.getContext('2d')!;

  // 1) 每帧先把手势区域整体恢复到变换前（保证多次插值不累积误差）
  ctx.putImageData(snap.data, snap.x, snap.y);

  // 2) 计算 初始姿态 -> 当前姿态 的迁移矩阵（场景坐标）
  const init = this.initialMatrix as number[];
  const cur = rect.calcOwnMatrix();
  const move = multiplyMatrix(invertMatrix(init), cur);

  // 3) 工作区 = 源框 ∪ 目标框：移动时原位置也要清掉，否则会留残影
  const source: Bounds = { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
  const target = inflateBounds(sceneBoundsOf(rect, this.fabric.viewportTransform!), 12, this.width, this.height);
  const work = clampBounds(union(source, target), this.width, this.height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(work.x, work.y, work.w, work.h);
  ctx.clip();
  // 清空整个工作区（含源位置旧像素），再按迁移矩阵重贴原始像素
  ctx.clearRect(work.x, work.y, work.w, work.h);
  // tmp 局部 (0,0) 对应场景 (snap.x, snap.y)：先平移到场景，再乘迁移矩阵
  ctx.transform(move[0], move[1], move[2], move[3], move[4], move[5]);
  ctx.drawImage(snap.tmp, snap.x, snap.y);
  ctx.restore();

  this.refreshMaskTint();
};

PROTO.commitSelectionTransform = function (this: PlannerEngine): void {
  if (!this.transformSnapshot) return;
  this.history.commit('transform', '选区变换', this.layers.mask);
  this.transformSnapshot = null;
  this.initialMatrix = null;
  this.afterMaskEdit();
};

PROTO.discardSelection = function (this: PlannerEngine): void {
  if (this.selection) {
    if (this.transformSnapshot) {
      const s = this.transformSnapshot;
      this.layers.mask.getContext('2d')!.putImageData(s.data, s.x, s.y);
      this.transformSnapshot = null;
      this.initialMatrix = null;
      this.refreshMaskTint();
    }
    this.fabric.remove(this.selection);
    this.selection = null;
    this.fabric.discardActiveObject();
    this.fabric.requestRenderAll();
  }
};

/** 清除选区内湿度（露出裸土，供重新布置） */
PROTO.deleteSelection = function (this: PlannerEngine): void {
  const rect = this.selection;
  if (!rect) return;
  const b = inflateBounds(sceneBoundsOf(rect, this.fabric.viewportTransform!), 2, this.width, this.height);
  this.history.beginStroke();
  this.history.captureRegion(this.layers.mask, b, this.width, this.height);
  this.layers.mask.getContext('2d')!.clearRect(b.x, b.y, b.w, b.h);
  this.history.commit('transform', '清除选区湿度', this.layers.mask);
  this.discardSelection();
  this.afterMaskEdit();
};

/** 按当前蒙版重新撒播植被（换了种子，得到不同种植点位方案） */
PROTO.regenerateVegetation = function (this: PlannerEngine): void {
  const seed = (Date.now() & 0xffff) || 1;
  const vegCount = scatterVegetation(this.layers.veg, this.layers.mask, this.centerline, seed);
  const treeCount = scatterTrees(this.layers.trees, this.layers.mask, this.centerline, seed + 12);
  setApp({ vegCount, treeCount });
  this.invalidate();
};

/** 合成所有可见图层 + 调查标注，导出全分辨率布置底图给绿化队定种植点 */
PROTO.exportComposite = function (this: PlannerEngine): void {
  const out = document.createElement('canvas');
  out.width = this.width;
  out.height = this.height;
  const ctx = out.getContext('2d')!;

  for (const id of RENDER_IDS) {
    const ls = app.layers.find((l) => l.id === id)!;
    if (!ls.visible) continue;
    if (id === 'wet') {
      ctx.save();
      ctx.globalAlpha = ls.opacity;
      ctx.drawImage(this.layers.mask, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(this.layers.wet, 0, 0);
      ctx.restore();
    } else {
      ctx.globalAlpha = ls.opacity;
      ctx.drawImage(this.layers[id], 0, 0);
      ctx.globalAlpha = 1;
    }
  }
  if (app.maskPreview) {
    ctx.globalAlpha = 0.4;
    ctx.drawImage(this.maskTint, 0, 0);
    ctx.globalAlpha = 1;
  }

  const finish = () => {
    drawLegend(ctx, this.width, this.height);
    const a = document.createElement('a');
    a.download = `沟床绿化布置底图_${new Date().toISOString().slice(0, 10)}.png`;
    a.href = out.toDataURL('image/png');
    a.click();
  };

  if (app.surveyVisible) {
    // 临时把 Fabric 画布调成工程全尺寸并置单位视口，使矢量按项目坐标 1:1 完整栅格化，
    // 避免视口尺寸不足裁掉工程外的标注；导出后恢复原视口
    const fabric = this.fabric;
    const savedVpt = fabric.viewportTransform!.slice() as [number, number, number, number, number, number];
    const savedW = fabric.getWidth();
    const savedH = fabric.getHeight();
    const cursorWasVisible = this.cursor ? this.cursor.visible : false;
    const selectionWasVisible = this.selection ? this.selection.visible : false;
    if (this.cursor) this.cursor.visible = false;
    if (this.selection) this.selection.visible = false;

    fabric.setDimensions({ width: this.width, height: this.height });
    fabric.setViewportTransform([1, 0, 0, 1, 0, 0]);
    fabric.requestRenderAll();
    const url = fabric.toDataURL({ format: 'png', multiplier: 1 });

    // 恢复
    fabric.setDimensions({ width: savedW, height: savedH });
    fabric.setViewportTransform(savedVpt);
    if (this.cursor) this.cursor.visible = cursorWasVisible;
    if (this.selection) this.selection.visible = selectionWasVisible;
    fabric.requestRenderAll();

    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, this.width, this.height);
      finish();
    };
    img.onerror = finish;
    img.src = url;
  } else {
    finish();
  }
};

/** 上传无人机正射影像替换底图层（等比铺满工程） */
PROTO.importBaseImage = function (this: PlannerEngine, file: File): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const ctx = this.layers.base.getContext('2d')!;
      ctx.clearRect(0, 0, this.width, this.height);
      const scale = Math.max(this.width / img.width, this.height / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (this.width - w) / 2, (this.height - h) / 2, w, h);
      URL.revokeObjectURL(url);
      this.invalidate();
      resolve();
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
};

// ---------------- helpers ----------------
function union(a: Bounds, b: Bounds): Bounds {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const r = Math.max(a.x + a.w, b.x + b.w);
  const bt = Math.max(a.y + a.h, b.y + b.h);
  return { x, y, w: r - x, h: bt - y };
}

function clampBounds(b: Bounds, maxW: number, maxH: number): Bounds {
  const x = Math.max(0, Math.floor(b.x));
  const y = Math.max(0, Math.floor(b.y));
  const r = Math.min(maxW, Math.ceil(b.x + b.w));
  const bt = Math.min(maxH, Math.ceil(b.y + b.h));
  return { x, y, w: r - x, h: bt - y };
}

/** Fabric getCoords 返回视口(CSS)坐标，用视口逆变换转回项目/场景坐标 */
function sceneBoundsOf(rect: Rect, vpt: number[]): Bounds {
  const inv = invertMatrix(vpt);
  const pts = rect.getCoords().map((p) => ({
    x: p.x * inv[0] + p.y * inv[2] + inv[4],
    y: p.x * inv[1] + p.y * inv[3] + inv[5],
  }));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

type Mat6 = [number, number, number, number, number, number];
function invertMatrix(m: number[]): Mat6 {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c || 1e-9;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
function multiplyMatrix(a: Mat6, b: number[]): Mat6 {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function drawLegend(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const pad = 24;
  const lw = 320;
  const lh = 168;
  const x = w - lw - pad;
  const y = h - lh - pad;
  ctx.save();
  ctx.fillStyle = 'rgba(12, 24, 36, 0.82)';
  ctx.strokeStyle = 'rgba(120, 190, 235, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, lw, lh, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#eaf6ff';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('沟床绿化布置底图', x + 16, y + 34);
  ctx.font = '16px system-ui, sans-serif';
  const rows: [string, string][] = [
    ['rgba(154,145,132,1)', '砾石底纹'],
    ['rgba(90,66,46,1)', '湿土（湿度蒙版裁切）'],
    ['rgba(86,116,60,1)', '草/灌丛（随湿度加密）'],
    ['rgba(58,92,48,1)', '树种（沟岸干区）'],
    ['rgba(46,96,150,0.6)', '湿度遮罩'],
  ];
  rows.forEach(([color, label], i) => {
    const ry = y + 62 + i * 21;
    ctx.fillStyle = color;
    ctx.fillRect(x + 16, ry - 13, 18, 14);
    ctx.fillStyle = '#eaf6ff';
    ctx.fillText(label, x + 44, ry);
  });
  ctx.restore();
}
