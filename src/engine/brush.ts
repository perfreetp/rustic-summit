// 软笔刷：在灰度湿度蒙版上加减湿度，硬度控制边缘衰减
import type { BrushSettings } from './types';

export type BrushMode = 'add' | 'sub';

/** 画一个笔刷印：add 抬升 alpha（增湿），sub 降低 alpha（变干） */
export function stamp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  b: BrushSettings,
  mode: BrushMode,
): void {
  const radius = b.size / 2;
  const inner = radius * (0.08 + 0.92 * b.hardness); // 硬度决定实心核半径
  const g = ctx.createRadialGradient(x, y, Math.max(0.1, inner * 0.4), x, y, radius);
  if (mode === 'add') {
    // 目标 alpha 强度随 flow
    const core = Math.round(255 * b.flow);
    const mid = Math.round(core * (0.35 + 0.6 * b.hardness));
    g.addColorStop(0, `rgba(0,0,0,${core / 255})`);
    g.addColorStop(Math.min(0.92, inner / radius), `rgba(0,0,0,${mid / 255})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'source-over';
  } else {
    // 减湿用 destination-out 擦除 alpha，flow 决定一次擦除强度
    const core = b.flow;
    const mid = core * (0.35 + 0.6 * b.hardness);
    g.addColorStop(0, `rgba(0,0,0,${core})`);
    g.addColorStop(Math.min(0.92, inner / radius), `rgba(0,0,0,${mid})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'destination-out';
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

/** 两点之间插值补印，保证快速运笔不留空档 */
export function stampLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  b: BrushSettings,
  mode: BrushMode,
  onStamp?: (x: number, y: number) => void,
): void {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const spacing = Math.max(2, b.size * 0.12);
  const steps = Math.max(1, Math.ceil(d / spacing));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    stamp(ctx, x, y, b, mode);
    onStamp?.(x, y);
  }
}
