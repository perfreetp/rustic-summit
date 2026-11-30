import type { Pt } from './geometry';
import { makeRng } from './geometry';
import type { SurveyPoint } from './types';

export const PROJECT_W = 2880;
export const PROJECT_H = 1920;

/**
 * 沟底走向中心线（项目坐标）。
 * 实际项目中由无人机倾斜摄影成果勾绘，这里给出一条蜿蜒示例沟道。
 */
export function buildCenterline(width = PROJECT_W, height = PROJECT_H): Pt[] {
  const pts: Pt[] = [];
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = width * (0.06 + 0.88 * t);
    // 双频正弦叠加，模拟自然蜿蜒
    const y =
      height * 0.52 +
      Math.sin(t * Math.PI * 2.1 + 0.6) * height * 0.21 +
      Math.sin(t * Math.PI * 5.4) * height * 0.05;
    pts.push({ x, y });
  }
  return pts;
}

/**
 * 溪流调查表数据：沿中心线布设调查点，含常水位宽、流量、水位，
 * 其中两点标注跌水（湿区在跌水段被收窄）。
 */
export function buildSurveyPoints(centerline: Pt[]): SurveyPoint[] {
  const rng = makeRng(20240601);
  const picks = [2, 5, 8, 11, 14, 17, 20, 23];
  const knickAt = new Set([11, 17]);
  return picks.map((idx, k) => {
    const p = centerline[idx];
    const isKnick = knickAt.has(idx);
    const baseFlow = 0.42 + rng() * 0.5 + (isKnick ? 0.25 : 0);
    return {
      id: `SP-${String(k + 1).padStart(2, '0')}`,
      x: p.x,
      y: p.y,
      station: `K${(k * 0.35).toFixed(2)}`,
      waterWidth: Math.round((14 + rng() * 10 + (isKnick ? -6 : 0)) * 10) / 10,
      discharge: Math.round(baseFlow * 100) / 100,
      waterLevel: Math.round((985 - k * 2.4 + rng() * 0.6) * 100) / 100,
      knickpoint: isKnick,
      dropHeight: isKnick ? Math.round((0.9 + rng() * 0.7) * 10) / 10 : undefined,
      note: isKnick ? '沟岸跌水，湿区收窄' : '常水位稳定段',
    } satisfies SurveyPoint;
  });
}

/** 调查点附近的“跌水收窄系数”，沿中心线按距离衰减，1 为正常宽度 */
export function knickpointFactor(
  px: number,
  py: number,
  centerline: Pt[],
  survey: SurveyPoint[],
  nearest: (x: number, y: number) => { distance: number; segIndex: number; point: Pt },
): number {
  let factor = 1;
  for (const sp of survey) {
    if (!sp.knickpoint) continue;
    // 以弧长近似：用中心线最近点与跌水点的直线距离做衰减
    const d = Math.hypot(px - sp.x, py - sp.y);
    const reach = 260;
    if (d < reach) {
      const k = 0.32 + 0.68 * (d / reach); // 跌水中心最窄
      factor = Math.min(factor, k);
    }
  }
  void nearest;
  return factor;
}
