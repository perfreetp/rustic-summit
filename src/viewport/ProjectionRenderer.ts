import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { GROUP_COLOR, type PartGroup, type ViewKind } from "../types";
import type { EditorStore } from "../state/store";

/**
 * 三视图实时投影:把每个分件的三角边投影到正交平面,用 Canvas2D 画轮廓线。
 * 选中件高亮加粗,分组着色;侧视图按 z 坐标画前后层次(舱门 vs 悬挂)。
 */
export class ProjectionRenderer {
  private ctxs = new Map<ViewKind, CanvasRenderingContext2D>();
  private raf = 0;
  private dirty = true;

  constructor(
    private store: EditorStore,
    canvases: Partial<Record<ViewKind, HTMLCanvasElement>>,
  ) {
    for (const [kind, canvas] of Object.entries(canvases) as [ViewKind, HTMLCanvasElement][]) {
      const ctx = canvas.getContext("2d");
      if (ctx) this.ctxs.set(kind, ctx);
    }
  }

  markDirty() {
    this.dirty = true;
  }

  start() {
    const loop = () => {
      if (this.dirty) {
        this.renderAll();
        this.dirty = false;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  private renderAll() {
    for (const kind of ["side", "top", "front"] as ViewKind[]) {
      const ctx = this.ctxs.get(kind);
      if (ctx) this.renderOne(ctx, kind);
    }
  }

  private project(kind: ViewKind, p: Vector3): [number, number] {
    switch (kind) {
      case "side":
        return [p.z, p.y]; // 横轴=长度(z),纵轴=高度(y)
      case "top":
        return [p.z, p.x]; // 横轴=长度(z),纵轴=宽度(x)
      case "front":
        return [p.x, p.y]; // 横轴=宽度(x),纵轴=高度(y)
      default:
        return [p.z, p.y];
    }
  }

  private renderOne(ctx: CanvasRenderingContext2D, kind: ViewKind) {
    const canvas = ctx.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#12151c";
    ctx.fillRect(0, 0, w, h);

    const s = this.store.state();
    const parts = Object.values(s.parts);
    if (!parts.length) {
      ctx.fillStyle = "#5a6270";
      ctx.font = "12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("导入白模后显示投影", w / 2, h / 2);
      return;
    }

    // 求投影包围盒,统一缩放
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const part of parts) {
      const bb = part.bbox;
      const corners = [
        new Vector3(bb.min[0], bb.min[1], bb.min[2]),
        new Vector3(bb.max[0], bb.max[1], bb.max[2]),
      ];
      for (const c of corners) {
        const [x, y] = this.project(kind, c);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    const pad = 14;
    const scale = Math.min((w - pad * 2) / Math.max(maxX - minX, 1e-6), (h - pad * 2) / Math.max(maxY - minY, 1e-6));
    const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
    const oy = (h - (maxY - minY) * scale) / 2 + maxY * scale; // y 翻转
    const toScreen = (p: Vector3): [number, number] => {
      const [x, y] = this.project(kind, p);
      return [ox + x * scale, oy - y * scale];
    };

    const selectedId = this.store.selectedId();
    const filter = this.store.activeGroupFilter();

    // 侧视图:按 z(前后)画淡色参考轴,标注前后
    if (kind === "side") {
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.beginPath();
      ctx.moveTo(pad, h - pad);
      ctx.lineTo(w - pad, h - pad);
      ctx.stroke();
      ctx.fillStyle = "#6b7484";
      ctx.font = "10px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("前 →", w - 34, h - pad - 4);
    }

    for (const part of parts) {
      const geo = s.geometry[part.id];
      if (!geo || !part.visible) continue;
      const dimmed = filter !== null && part.group !== filter;
      const [r, g, b] = GROUP_COLOR[part.group];
      const color = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
      const isSel = part.id === selectedId;

      ctx.strokeStyle = color;
      ctx.globalAlpha = dimmed ? 0.12 : isSel ? 1 : 0.75;
      ctx.lineWidth = isSel ? 1.6 : 0.7;
      ctx.beginPath();
      const pos = geo.positions;
      const idx = geo.indices;
      const v = Vector3.Zero();
      for (let i = 0; i < idx.length; i += 3) {
        for (let e = 0; e < 3; e++) {
          const a = idx[i + e];
          const bIdx = idx[i + ((e + 1) % 3)];
          v.copyFromFloats(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]);
          const [ax, ay] = toScreen(v);
          v.copyFromFloats(pos[bIdx * 3], pos[bIdx * 3 + 1], pos[bIdx * 3 + 2]);
          const [bx, by] = toScreen(v);
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
        }
      }
      ctx.stroke();

      // 选中件:填充半透明 + 编号
      if (isSel) {
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = color;
        const bb = part.bbox;
        const c1 = toScreen(new Vector3(bb.min[0], bb.min[1], bb.min[2]));
        const c2 = toScreen(new Vector3(bb.max[0], bb.max[1], bb.max[2]));
        ctx.fillRect(Math.min(c1[0], c2[0]), Math.min(c1[1], c2[1]), Math.abs(c2[0] - c1[0]), Math.abs(c2[1] - c1[1]));
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#fff";
        ctx.font = "bold 10px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`#${part.seq}`, (c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2);
      }
    }
    ctx.globalAlpha = 1;
  }
}
