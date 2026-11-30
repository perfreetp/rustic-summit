// 沟谷地形 + 地层模型:所有几何与地质计算的唯一数据源
// 坐标系:x 沿沟谷(上游 -x → 下游 +x),z 横跨沟谷(左岸/北岸 z<0,右岸/南岸 z>0),y 向上

export const X_MIN = -100, X_MAX = 100;
export const Z_MIN = -70, Z_MAX = 70;

// 地层(自下而上)。L3 砂层在左岸陡坡被沟蚀切掉
export const LAYERS = [
  { short: 'L1', name: '砾石层', color: '#8d8d8d', thick: 9 },
  { short: 'L2', name: '粉砂层', color: '#e8d8a8', thick: 6 },
  { short: 'L3', name: '砂层',   color: '#f0a35e', thick: 5, erodible: true },
  { short: 'L4', name: '黏土层', color: '#b06a4f', thick: 7 },
  { short: 'L5', name: '表土层', color: '#5d8a4a', thick: 3 }
];
export const ERODED_INDEX = 2; // L3

// 纵剖面上的陡坎(坡折线位置),切面靠近时自动吸附
export const KNICKPOINTS = [
  { x: -42, drop: 6 },
  { x: 4,   drop: 8 },
  { x: 52,  drop: 5 }
];
export const SNAP_DIST = 3.5;

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// 谷底纵剖面高程(整体比降 + 三级陡坎)
export function channelY(x) {
  let y = 34 - 0.055 * (x - X_MIN);
  for (const k of KNICKPOINTS) y -= k.drop * smoothstep(k.x - 3, k.x + 3, x);
  return y;
}

export function valleyHalfWidth(x) { return 20 + 0.16 * (x - X_MIN); }
export function valleyDepth(x) { return 20 + 0.04 * (x - X_MIN); }

// ---- 简单 value noise,用于坡面细部起伏 ----
function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

// 地形高程:V 形谷,左岸陡、右岸缓(右岸坡面更宽),谷底保持干净
export function terrainHeight(x, z) {
  const w = valleyHalfWidth(x), d = valleyDepth(x);
  const yc = channelY(x);
  // 右岸坡面水平拉宽 → 缓坡;左岸保持窄而陡
  const wSide = z < 0 ? w : w * 2.1;
  const t = Math.abs(z) / wSide;
  let h;
  if (t >= 1) h = yc + d;
  else h = yc + d * Math.pow(t, 1.25);
  const tt = Math.min(1, t * 1.4); // 谷底不加噪声
  h += (noise2(x * 0.07, z * 0.07) - 0.5) * 2.4 * tt
     + (noise2(x * 0.23 + 50, z * 0.23) - 0.5) * 0.8 * tt;
  return h;
}

// 沟蚀缺失区:左岸(北岸)陡坡中下部,下游中段,L3 砂层被切掉
export function erosionMask(x, z) {
  const mx = smoothstep(8, 24, x) * (1 - smoothstep(56, 72, x));
  const t = -z / valleyHalfWidth(x); // 左岸为正
  const mz = smoothstep(0.15, 0.35, t) * (1 - smoothstep(0.78, 0.98, t));
  return mx * mz;
}

// 各层顶面高程 tops[k](k=0..4);层序正常,顺沟缓倾;L3 在缺失区厚度→0,上覆层位整体下沉
const _tops = [];
export function layerTops(x, z, out = _tops) {
  let top = 30 - 0.055 * (x - X_MIN) - LAYERS[0].thick; // L1 底
  for (let k = 0; k < LAYERS.length; k++) {
    let th = LAYERS[k].thick;
    if (k === ERODED_INDEX) th *= (1 - erosionMask(x, z));
    top += th;
    out[k] = top;
  }
  return out;
}

// 地表出露的层位索引
export function exposedLayer(x, z) {
  const h = terrainHeight(x, z);
  const tops = layerTops(x, z);
  for (let k = 0; k < LAYERS.length; k++) if (h <= tops[k]) return k;
  return LAYERS.length - 1;
}

// 坡度 / 坡向(北 = -z,东 = +x,方位角自北顺时针)
export function slopeAspect(x, z) {
  const e = 0.8;
  const dx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e);
  const dz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  const deg = Math.atan(Math.hypot(dx, dz)) * 180 / Math.PI;
  let az = Math.atan2(-dx, dz) * 180 / Math.PI; // 下坡方向
  az = (az + 360) % 360;
  const winds = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  return { deg, az, label: winds[Math.round(az / 45) % 8] };
}

export function hexRgb(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16)
  ];
}
