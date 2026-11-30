// 植被层：按湿度蒙版自动配置草/灌丛密度；树种单独成层可开关
import { makeRng, resamplePolyline, segmentFrame, type Pt } from './geometry';
import { readMaskAlpha } from './textures';

/** 由湿度决定单格落植物概率：高湿密、过渡带渐稀、裸土(m≈0)留空 */
function occupancy(m: number, rng: () => number): 'none' | 'grass' | 'shrub' {
  if (m <= 0.04) return 'none';
  // 归一化落格概率
  const p = Math.pow(m, 0.85);
  if (rng() > p * 0.92) return 'none';
  // 水边高湿以灌丛为主，过渡带草本为主
  if (m > 0.55) return rng() < 0.62 ? 'shrub' : 'grass';
  return rng() < 0.78 ? 'grass' : 'shrub';
}

function drawGrass(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rng: () => number) {
  const blades = 4 + Math.floor(rng() * 4);
  for (let i = 0; i < blades; i++) {
    const ang = -Math.PI / 2 + (rng() - 0.5) * 1.7;
    const len = r * (0.7 + rng() * 0.9);
    const bx = x + (rng() - 0.5) * r;
    const by = y + (rng() - 0.5) * r * 0.5;
    const hue = rng() > 0.5 ? '86, 112, 58' : '104, 128, 66';
    ctx.strokeStyle = `rgba(${hue}, 0.9)`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(
      bx + Math.cos(ang) * len * 0.5,
      by + Math.sin(ang) * len * 0.5 - 1,
      bx + Math.cos(ang) * len,
      by + Math.sin(ang) * len,
    );
    ctx.stroke();
  }
}

function drawShrub(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rng: () => number) {
  const blobs = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < blobs; i++) {
    const ox = (rng() - 0.5) * r;
    const oy = (rng() - 0.5) * r * 0.7;
    const br = r * (0.45 + rng() * 0.4);
    const green = rng() > 0.5 ? '74, 104, 52' : '92, 118, 60';
    ctx.fillStyle = `rgba(${green}, 0.92)`;
    ctx.beginPath();
    ctx.arc(x + ox, y + oy, br, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(140, 164, 92, 0.35)';
  ctx.beginPath();
  ctx.arc(x - r * 0.2, y - r * 0.25, r * 0.5, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * 沿沟床网格撒播草与灌丛。
 * 密度由湿度蒙版逐格驱动；裸土（湿度≈0）自然留空。
 */
export function scatterVegetation(
  vegCanvas: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  centerline: Pt[],
  seed = 41,
): number {
  const ctx = vegCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, vegCanvas.width, vegCanvas.height);
  const rng = makeRng(seed);
  const alpha = readMaskAlpha(maskCanvas);
  const dense = resamplePolyline(centerline, 12);
  const halfW = 165;
  const cell = 15; // 撒播网格间距，越小越密
  let count = 0;

  for (const p of dense) {
    const idx = dense.indexOf(p);
    const f = segmentFrame(dense, Math.min(idx, dense.length - 2));
    for (let off = -halfW; off <= halfW; off += cell) {
      const x = p.x + f.nx * off + (rng() - 0.5) * cell;
      const y = p.y + f.ny * off + (rng() - 0.5) * cell;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      if (ix < 0 || iy < 0 || ix >= maskCanvas.width || iy >= maskCanvas.height) continue;
      const m = alpha[(iy * maskCanvas.width + ix) * 4 + 3] / 255;
      const kind = occupancy(m, rng);
      if (kind === 'none') continue;
      const r = 5 + rng() * 5 + m * 4; // 高湿处株丛略大
      if (kind === 'grass') drawGrass(ctx, x, y, r, rng);
      else drawShrub(ctx, x, y, r, rng);
      count++;
    }
  }
  return count;
}

/** 树种层：在沟岸较干处点种乔木，独立开关用于方案对比 */
export function scatterTrees(
  treeCanvas: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  centerline: Pt[],
  seed = 53,
): number {
  const ctx = treeCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, treeCanvas.width, treeCanvas.height);
  const rng = makeRng(seed);
  const alpha = readMaskAlpha(maskCanvas);
  const dense = resamplePolyline(centerline, 26);
  let count = 0;

  for (const p of dense) {
    const idx = dense.indexOf(p);
    const f = segmentFrame(dense, Math.min(idx, dense.length - 2));
    // 两岸各布一列，带随机抖动，落在较干的过渡带外缘
    for (const side of [-1, 1] as const) {
      if (rng() < 0.25) continue;
      const off = side * (175 + rng() * 120);
      const x = p.x + f.nx * off + (rng() - 0.5) * 40;
      const y = p.y + f.ny * off + (rng() - 0.5) * 40;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      if (ix < 0 || iy < 0 || ix >= maskCanvas.width || iy >= maskCanvas.height) continue;
      const m = alpha[(iy * maskCanvas.width + ix) * 4 + 3] / 255;
      if (m > 0.28) continue; // 避开湿区，树种在干岸
      drawTree(ctx, x, y, 16 + rng() * 10, rng);
      count++;
    }
  }
  return count;
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rng: () => number) {
  // 树干
  ctx.strokeStyle = 'rgba(78, 58, 38, 0.95)';
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.lineTo(x, y + r * 0.2);
  ctx.stroke();
  // 树冠：三层圆
  const crown = ['58, 92, 48', '70, 106, 56', '84, 118, 64'];
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = `rgba(${crown[i]}, 0.9)`;
    ctx.beginPath();
    ctx.arc(
      x + (rng() - 0.5) * r * 0.3,
      y - i * r * 0.35 + (rng() - 0.5) * r * 0.2,
      r * (0.85 - i * 0.13),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(150, 178, 104, 0.3)';
  ctx.beginPath();
  ctx.arc(x - r * 0.25, y - r * 0.5, r * 0.4, 0, Math.PI * 2);
  ctx.fill();
}
