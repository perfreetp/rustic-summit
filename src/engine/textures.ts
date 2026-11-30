// 栅格图层的程序化纹理生成
// 实际项目中底图替换为无人机倾斜摄影正射影像，其余材质层仍由本模块生成
import { makeRng, type Pt, segmentFrame, resamplePolyline, nearestOnPolyline } from './geometry';
import { PROJECT_W, PROJECT_H } from './projectData';
import type { SurveyPoint } from './types';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function createLayerCanvases(w = PROJECT_W, h = PROJECT_H) {
  return {
    base: makeCanvas(w, h),
    gravel: makeCanvas(w, h),
    wet: makeCanvas(w, h),
    mask: makeCanvas(w, h),
    veg: makeCanvas(w, h),
    trees: makeCanvas(w, h),
  };
}

/** 中心线两侧偏移线，用于构造沟床条带 */
function offsetLine(line: Pt[], halfW: number, side: 1 | -1): Pt[] {
  return line.map((p, i) => {
    const f = segmentFrame(line, Math.min(i, line.length - 2));
    return { x: p.x + f.nx * halfW * side, y: p.y + f.ny * halfW * side };
  });
}

function bandPath(ctx: CanvasRenderingContext2D, line: Pt[], halfW: number) {
  const left = offsetLine(line, halfW, -1);
  const right = offsetLine(line, halfW, 1);
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (const p of left.slice(1)) ctx.lineTo(p.x, p.y);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
}

/** 风格化底图：模拟无人机倾斜摄影正射的坡地 + 沟道廊道 + 地块纹理 */
export function paintBase(canvas: HTMLCanvasElement, line: Pt[], seed = 7): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const rng = makeRng(seed);

  // 坡地基调：纵向微渐变的褐黄坡地
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#9c8a66');
  g.addColorStop(0.5, '#a8946c');
  g.addColorStop(1, '#8f7d5d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // 坡面碎斑（灌丛裸地混合质感）
  for (let i = 0; i < 2600; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const r = 4 + rng() * 26;
    const warm = rng() > 0.5;
    ctx.fillStyle = warm
      ? `rgba(120, 103, 70, ${0.05 + rng() * 0.08})`
      : `rgba(150, 140, 96, ${0.05 + rng() * 0.07})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + rng() * 0.7), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // 沟道廊道阴影：越靠近中心线越暗，模拟切沟
  const dense = resamplePolyline(line, 18);
  for (const p of dense) {
    const rg = ctx.createRadialGradient(p.x, p.y, 10, p.x, p.y, 300);
    rg.addColorStop(0, 'rgba(74, 60, 42, 0.30)');
    rg.addColorStop(0.55, 'rgba(96, 80, 56, 0.12)');
    rg.addColorStop(1, 'rgba(96, 80, 56, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 300, 0, Math.PI * 2);
    ctx.fill();
  }

  // 地块边界细线，增加航片感
  ctx.strokeStyle = 'rgba(70, 60, 44, 0.18)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const y = rng() * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 120) {
      ctx.lineTo(x, y + Math.sin(x * 0.004 + i) * 26 + (rng() - 0.5) * 18);
    }
    ctx.stroke();
  }
}

/** 砾石底纹：先沿沟底走向铺细粒垫层，再撒卵石，形成砾石河床 */
export function paintGravel(canvas: HTMLCanvasElement, line: Pt[], seed = 11): void {
  const ctx = canvas.getContext('2d')!;
  const rng = makeRng(seed);
  const halfW = 168;
  const dense = resamplePolyline(line, 14);

  // 细粒垫层
  ctx.save();
  bandPath(ctx, dense, halfW);
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, '#8d8578');
  g.addColorStop(0.5, '#9a9184');
  g.addColorStop(1, '#837b6f');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  // 颗粒噪点
  for (let i = 0; i < 14000; i++) {
    const p = dense[Math.floor(rng() * dense.length)];
    const f = segmentFrame(dense, Math.min(dense.indexOf(p), dense.length - 2));
    const off = (rng() * 2 - 1) * halfW;
    const x = p.x + f.nx * off + (rng() - 0.5) * 14;
    const y = p.y + f.ny * off + (rng() - 0.5) * 14;
    const shade = 96 + Math.floor(rng() * 70);
    ctx.fillStyle = `rgba(${shade}, ${shade - 4}, ${shade - 12}, ${0.25 + rng() * 0.4})`;
    ctx.fillRect(x, y, 1.4 + rng() * 2.4, 1.4 + rng() * 2.4);
  }

  // 卵石
  const pebbleColors = ['#b7b0a2', '#9f978a', '#c2bbad', '#8b8478', '#aaa294'];
  for (let i = 0; i < 5200; i++) {
    const p = dense[Math.floor(rng() * dense.length)];
    const idx = dense.indexOf(p);
    const f = segmentFrame(dense, Math.min(idx, dense.length - 2));
    const off = (rng() * 2 - 1) * (halfW - 14);
    const x = p.x + f.nx * off;
    const y = p.y + f.ny * off;
    const r = 2.5 + rng() * 7;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rng() * Math.PI);
    ctx.fillStyle = pebbleColors[Math.floor(rng() * pebbleColors.length)];
    ctx.globalAlpha = 0.55 + rng() * 0.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * (1.1 + rng() * 0.6), r * (0.7 + rng() * 0.4), 0, 0, Math.PI * 2);
    ctx.fill();
    // 受光面
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.25, -r * 0.25, r * 0.55, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** 湿土材质层：沟床条带内铺深褐湿土，靠中心线更饱和，合成时再由湿度蒙版裁切 */
export function paintWetSoil(canvas: HTMLCanvasElement, line: Pt[], seed = 23): void {
  const ctx = canvas.getContext('2d')!;
  const rng = makeRng(seed);
  const halfW = 150;
  const dense = resamplePolyline(line, 12);

  ctx.save();
  bandPath(ctx, dense, halfW);
  const g = ctx.createLinearGradient(0, 0, canvas.width, 0);
  g.addColorStop(0, '#5d4632');
  g.addColorStop(0.5, '#6b513a');
  g.addColorStop(1, '#57402e');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  // 靠中心线的饱和湿土芯
  for (const p of dense) {
    const rg = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, halfW);
    rg.addColorStop(0, 'rgba(52, 38, 26, 0.55)');
    rg.addColorStop(0.6, 'rgba(72, 54, 38, 0.25)');
    rg.addColorStop(1, 'rgba(72, 54, 38, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(p.x, p.y, halfW, 0, Math.PI * 2);
    ctx.fill();
  }

  // 湿润泥斑
  for (let i = 0; i < 1800; i++) {
    const p = dense[Math.floor(rng() * dense.length)];
    const idx = dense.indexOf(p);
    const f = segmentFrame(dense, Math.min(idx, dense.length - 2));
    const off = (rng() * 2 - 1) * halfW;
    const x = p.x + f.nx * off;
    const y = p.y + f.ny * off;
    ctx.fillStyle = `rgba(40, 28, 18, ${0.05 + rng() * 0.12})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 6 + rng() * 20, 4 + rng() * 12, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 初始湿度蒙版：中心线两侧高湿，向沟岸过渡带衰减；跌水段收窄成湿条 */
export function paintInitialMask(
  canvas: HTMLCanvasElement,
  line: Pt[],
  survey: SurveyPoint[],
  seed = 31,
): void {
  const ctx = canvas.getContext('2d')!;
  const rng = makeRng(seed);
  const halfW = 150;
  const dense = resamplePolyline(line, 10);
  const knicks = survey.filter((s) => s.knickpoint);

  ctx.fillStyle = 'black';
  ctx.globalCompositeOperation = 'source-over';
  for (const p of dense) {
    let narrow = 1;
    for (const k of knicks) {
      const d = Math.hypot(p.x - k.x, p.y - k.y);
      if (d < 260) narrow = Math.min(narrow, 0.32 + 0.68 * (d / 260));
    }
    const r = halfW * narrow;
    const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    // 灰度 alpha 即湿度：中心 255，边缘 0
    rg.addColorStop(0, `rgba(0,0,0,${0.95 + rng() * 0.05})`);
    rg.addColorStop(0.55, 'rgba(0,0,0,0.7)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 读取某点湿度（蒙版 alpha） */
export function sampleMoisture(canvas: HTMLCanvasElement, x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= canvas.width || iy >= canvas.height) return 0;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return ctx.getImageData(ix, iy, 1, 1).data[3] / 255;
}

/** 一次性取出整块蒙版 alpha，供植被撒播批量采样 */
export function readMaskAlpha(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

export { nearestOnPolyline, bandPath, offsetLine };
