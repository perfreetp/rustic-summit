// 剖面采样:给定切面位置 x=s,沿横断面(z 方向)采样地形与层位
import {
  Z_MIN, Z_MAX, LAYERS, ERODED_INDEX, KNICKPOINTS,
  terrainHeight, layerTops, slopeAspect
} from './terrain.js';

export const SECTION_N = 241;
export const MISSING_EPS = 0.4; // 层厚小于此值视为缺失

export function sampleSection(s, n = SECTION_N) {
  const pts = [];
  const tops = [];
  for (let i = 0; i < n; i++) {
    const z = Z_MIN + (Z_MAX - Z_MIN) * i / (n - 1);
    const h = terrainHeight(s, z);
    layerTops(s, z, tops);
    pts.push({ p: z, z, h, tops: tops.slice() });
  }

  // 平滑后的剖面用于寻找最陡点(避免噪声抖动)
  const sm = pts.map((_, i) => {
    let acc = 0, c = 0;
    for (let k = -2; k <= 2; k++) {
      const j = i + k;
      if (j >= 0 && j < n) { acc += pts[j].h; c++; }
    }
    return acc / c;
  });
  let maxSlope = 0, maxI = 1;
  for (let i = 1; i < n; i++) {
    const dp = pts[i].p - pts[i - 1].p;
    const sl = Math.abs(sm[i] - sm[i - 1]) / dp;
    if (sl > maxSlope) { maxSlope = sl; maxI = i; }
  }
  const sp = pts[maxI];
  const slopeDeg = Math.atan(maxSlope) * 180 / Math.PI;
  const aspect = slopeAspect(s, sp.z);

  // 各层真厚度(在最陡点处量取,随切面位置实时变化)
  const thickness = LAYERS.map((L, k) => {
    const bot = k === 0 ? sp.tops[0] - L.thick : sp.tops[k - 1];
    return Math.max(0, sp.tops[k] - bot);
  });

  // L3 缺失段(沿剖面线的连续区段)
  const missing = [];
  let segStart = null;
  for (let i = 0; i < n; i++) {
    const th = pts[i].tops[ERODED_INDEX] - pts[i].tops[ERODED_INDEX - 1];
    const isMiss = th < MISSING_EPS;
    if (isMiss && segStart === null) segStart = pts[i].p;
    if (!isMiss && segStart !== null) { missing.push([segStart, pts[i - 1].p]); segStart = null; }
  }
  if (segStart !== null) missing.push([segStart, pts[n - 1].p]);

  let minY = Infinity, maxY = -Infinity;
  for (const p of pts) {
    minY = Math.min(minY, p.h, p.tops[0] - LAYERS[0].thick);
    maxY = Math.max(maxY, p.h);
  }

  let knick = null, knickDist = Infinity, knickIdx = -1;
  KNICKPOINTS.forEach((k, i) => {
    const d = Math.abs(s - k.x);
    if (d < knickDist) { knickDist = d; knick = k; knickIdx = i; }
  });

  return {
    s, pts,
    bottom: Math.floor(minY) - 2,
    top: Math.ceil(maxY) + 3,
    slopeDeg,
    slopePoint: { p: sp.p, z: sp.z, h: sp.h },
    aspect,
    thickness,
    missing,
    knick, knickIdx, knickDist
  };
}
