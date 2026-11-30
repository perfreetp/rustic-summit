// 制图引擎：Fabric 管视口/选区/矢量叠加，离屏 canvas 管栅格图层与湿度蒙版
import { Canvas, Rect, Circle, Point, type TPointerEventInfo } from 'fabric';
import { app, setApp } from './state';
import { HistoryStack } from './history';
import { stampLine, type BrushMode } from './brush';
import { sampleMoisture } from './textures';
import {
  createLayerCanvases,
  paintBase,
  paintGravel,
  paintWetSoil,
  paintInitialMask,
} from './textures';
import { scatterTrees, scatterVegetation } from './vegetation';
import { buildCenterline, buildSurveyPoints, PROJECT_W, PROJECT_H } from './projectData';
import { buildSurveyOverlay, type SurveyObjects } from './survey';
import type { EngineCallbacks, LayerId, SurveyPoint, ToolId } from './types';
import { inflateBounds, type Bounds, type Pt } from './geometry';

interface LayerCanvases {
  base: HTMLCanvasElement;
  gravel: HTMLCanvasElement;
  wet: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  veg: HTMLCanvasElement;
  trees: HTMLCanvasElement;
}

const RENDER_ORDER: LayerId[] = ['base', 'gravel', 'wet', 'veg', 'trees'];

export class PlannerEngine {
  readonly width = PROJECT_W;
  readonly height = PROJECT_H;
  layers!: LayerCanvases;
  centerline: Pt[] = [];
  survey: SurveyPoint[] = [];
  fabric!: Canvas;
  surveyObjects!: SurveyObjects;
  history = new HistoryStack();

  private host!: HTMLElement;
  private composite!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  maskTint!: HTMLCanvasElement;
  cursor: Circle | null = null;
  selection: Rect | null = null;

  private raf = 0;
  private dirty = true;
  private disposed = false;
  private cb: EngineCallbacks = {};

  // 笔划状态
  private drawing = false;
  private lastPt: Pt | { x: number; y: number } | null = null;
  private panning = false;
  private panStart = { x: 0, y: 0 };
  private viewStart = { x: 0, y: 0 };
  // 选区变换前的蒙版快照（整框一次）
  transformSnapshot: {
    x: number;
    y: number;
    w: number;
    h: number;
    data: ImageData;
    /** 抠出的原始对象像素，用于按矩阵重贴 */
    tmp: HTMLCanvasElement;
  } | null = null;
  /** 变换手势开始时对象的场景矩阵 */
  initialMatrix: number[] | null = null;

  init(host: HTMLElement, cb: EngineCallbacks = {}): void {
    this.cb = cb;
    this.host = host;
    this.composite = host.querySelector('#composite') as HTMLCanvasElement;
    this.ctx = this.composite.getContext('2d')!;
    this.maskTint = document.createElement('canvas');
    this.maskTint.width = this.width;
    this.maskTint.height = this.height;

    this.fabric = new Canvas(host.querySelector('#fabric') as HTMLCanvasElement, {
      enableRetinaScaling: true,
      selection: false,
      renderOnAddRemove: false,
      allowTouchScrolling: true,
    });
    this.resize();

    this.layers = createLayerCanvases(this.width, this.height);
    this.history.onChange = (u, r) => {
      setApp({ canUndo: u, canRedo: r });
      this.cb.onHistoryChange?.(u, r);
    };

    this.bindViewport();
    this.loop();
  }

  // ------------- 初始化素材（打开工程后的自动铺层流程） -------------
  async buildProject(): Promise<void> {
    const step = (s: string, r: number) => {
      setApp({ readyStep: s, readyRatio: r });
      this.cb.onReady?.(s, r);
    };
    this.centerline = buildCenterline(this.width, this.height);
    this.survey = buildSurveyPoints(this.centerline);
    setApp({ survey: this.survey });

    step('铺无人机倾斜摄影底图…', 0.08);
    paintBase(this.layers.base, this.centerline);
    await nextFrame();

    step('按沟底走向铺砾石底纹…', 0.3);
    paintGravel(this.layers.gravel, this.centerline);
    await nextFrame();

    step('叠湿土材质层…', 0.5);
    paintWetSoil(this.layers.wet, this.centerline);
    await nextFrame();

    step('沿溪流中心线生成湿度遮罩…', 0.66);
    paintInitialMask(this.layers.mask, this.centerline, this.survey);
    this.refreshMaskTint();
    await nextFrame();

    step('按遮罩湿度配置草与灌丛…', 0.82);
    const vegCount = scatterVegetation(this.layers.veg, this.layers.mask, this.centerline);
    const treeCount = scatterTrees(this.layers.trees, this.layers.mask, this.centerline);
    setApp({ vegCount, treeCount });
    await nextFrame();

    step('载入溪流调查表标注（常水位/流量/跌水）…', 0.95);
    this.surveyObjects = buildSurveyOverlay(this.fabric, this.centerline, this.survey);
    this.fitView();

    this.history.clear();
    this.invalidate();
    setApp({ ready: true, readyRatio: 1 });
    step('就绪', 1);
  }

  // ------------- 画布尺寸 / DPR -------------
  resize(): void {
    const rect = this.host.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // 复合画布自行处理 DPR；Fabric 画布交给 setDimensions（内部处理 retina）
    this.composite.width = Math.floor(rect.width * dpr);
    this.composite.height = Math.floor(rect.height * dpr);
    this.composite.style.width = `${rect.width}px`;
    this.composite.style.height = `${rect.height}px`;
    this.fabric.setDimensions({ width: rect.width, height: rect.height }, { cssOnly: false });
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.invalidate();
  }

  // ------------- 视口 -------------
  private bindViewport(): void {
    const f = this.fabric;
    f.on('mouse:wheel', (opt) => {
      const e = opt.e as WheelEvent;
      e.preventDefault();
      e.stopPropagation();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const zoom = f.getZoom() * factor;
      f.zoomToPoint(new Point(e.offsetX, e.offsetY), Math.min(12, Math.max(0.08, zoom)));
      this.afterViewport();
    });

    f.on('mouse:down', (opt) => this.onDown(opt as TPointerEventInfo));
    f.on('mouse:move', (opt) => this.onMove(opt as TPointerEventInfo));
    f.on('mouse:up', () => this.onUp());
    f.on('mouse:out', () => {
      setApp({ cursor: null });
      if (this.cursor) this.cursor.visible = false;
      this.fabric.requestRenderAll();
    });
  }

  private afterViewport(): void {
    setApp({ zoom: this.fabric.getZoom() });
    this.invalidate();
    this.fabric.requestRenderAll();
  }

  fitView(): void {
    const vw = this.fabric.getWidth();
    const vh = this.fabric.getHeight();
    const z = Math.min(vw / this.width, vh / this.height) * 0.96;
    // 居中放置视口变换
    const tx = (vw - this.width * z) / 2;
    const ty = (vh - this.height * z) / 2;
    this.fabric.setViewportTransform([z, 0, 0, z, tx, ty]);
    this.afterViewport();
  }

  zoomBy(factor: number): void {
    const f = this.fabric;
    f.zoomToPoint(
      new Point(f.getWidth() / 2, f.getHeight() / 2),
      Math.min(12, Math.max(0.08, f.getZoom() * factor)),
    );
    this.afterViewport();
  }

  /** 屏幕(CSS px) -> 项目坐标 */
  toProject(clientX: number, clientY: number): Pt {
    const vpt = this.fabric.viewportTransform!;
    const rect = (this.fabric.getElement() as HTMLCanvasElement).getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return {
      x: (x - vpt[4]) / vpt[0],
      y: (y - vpt[5]) / vpt[3],
    };
  }

  // ------------- 湿度蒙版的蓝色预览底（缓存，蒙版变更后刷新） -------------
  refreshMaskTint(): void {
    const c = this.maskTint;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.save();
    // 用蒙版 alpha 作为遮罩，铺一层蓝灰“湿色”
    ctx.drawImage(this.layers.mask, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = 'rgba(46, 96, 150, 1)';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.restore();
    this.invalidate();
  }

  // ------------- 主合成 -------------
  invalidate(): void {
    this.dirty = true;
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (!this.dirty || !this.layers) return;
    this.compositeFrame();
    this.dirty = false;
  };

  private compositeFrame(): void {
    const ctx = this.ctx;
    const vpt = this.fabric.viewportTransform!;
    const cssW = this.fabric.getWidth();
    const cssH = this.fabric.getHeight();
    ctx.save();
    ctx.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.transform(vpt[0], vpt[1], vpt[2], vpt[3], vpt[4], vpt[5]);

    for (const id of RENDER_ORDER) {
      const ls = app.layers.find((l) => l.id === id)!;
      if (!ls.visible) continue;
      if (id === 'wet') {
        // 湿土层：先按湿度蒙版裁切，再以层透明度叠加；高湿处颜色自然更深
        ctx.save();
        ctx.globalAlpha = ls.opacity;
        ctx.drawImage(this.layers.mask, 0, 0);
        ctx.globalCompositeOperation = 'source-in';
        ctx.drawImage(this.layers.wet, 0, 0);
        ctx.restore();
      } else {
        ctx.globalAlpha = ls.opacity;
        ctx.drawImage(this.layers[id], 0, 0);
      }
      ctx.globalAlpha = 1;
    }

    // 湿度遮罩预览（蓝色半透明），与湿土层叠加后可直观看到深浅变化
    if (app.maskPreview) {
      ctx.globalAlpha = 0.4;
      ctx.drawImage(this.maskTint, 0, 0);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ------------- 图层控制 -------------
  setLayerVisible(id: LayerId, visible: boolean): void {
    setApp('layers', (ls) => ls.map((l) => (l.id === id ? { ...l, visible } : l)));
    this.invalidate();
  }

  setLayerOpacity(id: LayerId, opacity: number): void {
    setApp('layers', (ls) => ls.map((l) => (l.id === id ? { ...l, opacity } : l)));
    this.invalidate();
  }

  /** 上移/下移图层顺序（底图锁定最下） */
  moveLayer(id: LayerId, dir: -1 | 1): void {
    const order = app.layers.map((l) => l.id);
    const i = order.indexOf(id);
    const j = i + dir;
    if (j <= 0 || j >= order.length) return; // 0 是锁定的底图
    const next = order.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setApp('layers', next.map((nid) => app.layers.find((l) => l.id === nid)!));
    this.invalidate();
  }

  setSurveyVisible(v: boolean): void {
    setApp({ surveyVisible: v });
    this.surveyObjects.group.visible = v;
    this.fabric.requestRenderAll();
  }

  setMaskPreview(v: boolean): void {
    setApp({ maskPreview: v });
    this.invalidate();
  }

  setTool(tool: ToolId): void {
    setApp({ tool });
    this.fabric.defaultCursor = tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
    this.fabric.isDrawingMode = false;
    if (tool !== 'select') this.discardSelection();
    if (this.cursor) this.cursor.visible = tool === 'brushAdd' || tool === 'brushSub';
    this.fabric.requestRenderAll();
  }

  setBrush(patch: Partial<{ size: number; hardness: number; flow: number }>): void {
    setApp('brush', (b) => ({ ...b, ...patch }));
    this.updateCursor();
  }

  /** 当前植被株丛数（来自 store，随蒙版联动） */
  get vegCount(): number {
    return app.vegCount;
  }

  // ------------- 指针交互 -------------
  private onDown(opt: TPointerEventInfo): void {
    const e = opt.e as MouseEvent;
    const tool = app.tool;
    const p = this.toProject(e.clientX, e.clientY);
    if (tool === 'pan' || e.button === 1 || e.shiftKey) {
      this.panning = true;
      this.fabric.defaultCursor = 'grabbing';
      this.panStart = { x: e.clientX, y: e.clientY };
      const v = this.fabric.viewportTransform!;
      this.viewStart = { x: v[4], y: v[5] };
      return;
    }
    if (tool === 'select') return; // 选区交互交给 Fabric
    // 笔刷
    this.drawing = true;
    this.lastPt = p;
    this.history.beginStroke();
    this.applyBrush(p.x, p.y, p.x, p.y);
  }

  private onMove(opt: TPointerEventInfo): void {
    const e = opt.e as MouseEvent;
    const p = this.toProject(e.clientX, e.clientY);
    if (this.panning) {
      const dx = e.clientX - this.panStart.x;
      const dy = e.clientY - this.panStart.y;
      const v = this.fabric.viewportTransform!;
      this.fabric.setViewportTransform([
        v[0], 0, 0, v[3], this.viewStart.x + dx, this.viewStart.y + dy,
      ]);
      this.afterViewport();
      return;
    }
    this.updateCursorAt(p);
    if (this.drawing && this.lastPt) {
      this.applyBrush(this.lastPt.x, this.lastPt.y, p.x, p.y);
      this.lastPt = p;
    } else {
      // 悬停湿度采样
      const m = sampleMoisture(this.layers.mask, p.x, p.y);
      setApp({ cursor: { x: p.x, y: p.y, moisture: m } });
      this.cb.onSample?.({ x: p.x, y: p.y, moisture: m });
    }
  }

  private onUp(): void {
    if (this.panning) {
      this.panning = false;
      this.fabric.defaultCursor = app.tool === 'pan' ? 'grab' : 'crosshair';
      return;
    }
    if (this.drawing) {
      this.drawing = false;
      this.lastPt = null;
      this.history.commit('stroke', app.tool === 'brushAdd' ? '加湿笔刷' : '减湿笔刷', this.layers.mask);
      this.afterMaskEdit();
    }
  }

  private applyBrush(x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.layers.mask.getContext('2d')!;
    const mode: BrushMode = app.tool === 'brushSub' ? 'sub' : 'add';
    // 落笔前先拍脏区快照（在改变像素之前）
    const r = app.brush.size / 2;
    const box = inflateBounds(
      { x: Math.min(x0, x1) - r, y: Math.min(y0, y1) - r, w: Math.abs(x1 - x0) + r * 2, h: Math.abs(y1 - y0) + r * 2 },
      2,
      this.width,
      this.height,
    );
    this.history.captureRegion(this.layers.mask, box, this.width, this.height);

    stampLine(ctx, x0, y0, x1, y1, app.brush, mode);
    this.refreshMaskTint();
  }

  /** 蒙版编辑后的统一收尾：刷新预览 + 重算植被 + 复合 */
  afterMaskEdit(): void {
    this.refreshMaskTint();
    const vegCount = scatterVegetation(this.layers.veg, this.layers.mask, this.centerline);
    const treeCount = scatterTrees(this.layers.trees, this.layers.mask, this.centerline);
    setApp({ vegCount, treeCount });
    this.invalidate();
  }

  // ------------- 笔刷光标 -------------
  private ensureCursor(): void {
    if (this.cursor) return;
    this.cursor = new Circle({
      radius: app.brush.size / 2,
      left: 0,
      top: 0,
      originX: 'center',
      originY: 'center',
      fill: 'rgba(255,255,255,0.08)',
      stroke: 'rgba(255,255,255,0.9)',
      strokeWidth: 1.5,
      strokeDashArray: [6, 4],
      selectable: false,
      evented: false,
    });
    this.fabric.add(this.cursor);
  }

  private updateCursor(): void {
    if (!this.cursor) return;
    this.cursor.set({ radius: app.brush.size / 2 });
    this.fabric.requestRenderAll();
  }

  private updateCursorAt(p: Pt): void {
    if (app.tool !== 'brushAdd' && app.tool !== 'brushSub') {
      if (this.cursor) this.cursor.visible = false;
      return;
    }
    this.ensureCursor();
    this.cursor!.visible = true;
    this.cursor!.set({
      left: p.x,
      top: p.y,
      radius: app.brush.size / 2,
      stroke: app.tool === 'brushAdd' ? 'rgba(120,200,255,0.95)' : 'rgba(255,170,90,0.95)',
    });
    this.fabric.requestRenderAll();
  }

  // ------------- 撤销 / 重做 -------------
  undo(): void {
    const entry = this.history.undo(this.layers.mask);
    if (entry) {
      this.refreshMaskTint();
      if (entry.kind !== 'transform') this.afterMaskEdit();
      else this.invalidate();
    }
  }

  redo(): void {
    const entry = this.history.redo(this.layers.mask);
    if (entry) {
      this.refreshMaskTint();
      if (entry.kind !== 'transform') this.afterMaskEdit();
      else this.invalidate();
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.fabric.dispose();
  }
}

function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

// 选区变换相关在 selection.ts 以原型方式挂载（见同目录）
export interface PlannerEngine {
  createSelection(bounds?: Bounds): void;
  syncMaskToSelection(): void;
  commitSelectionTransform(): void;
  discardSelection(): void;
  deleteSelection(): void;
  regenerateVegetation(): void;
  exportComposite(): void;
  importBaseImage(file: File): Promise<void>;
}
