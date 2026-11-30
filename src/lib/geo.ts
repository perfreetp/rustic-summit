// 城市采用局部平面坐标系（单位：米），范围 0..CITY_SIZE 的正方形，
// 再以 Web Mercator 局部近似换算到经纬度，保证圆、距离等度量在演示尺度内准确。
export const CITY_SIZE = 36000; // 36km × 36km 的示范市
export const ORIGIN_LNG = 114.3;
export const ORIGIN_LAT = 30.55;

const M_PER_DEG_LAT = 110540;
const M_PER_DEG_LNG = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

export type XY = [number, number];
export type LngLat = [number, number];

// 经纬度统一保留 6 位小数（约 0.1m 精度，对站点/线路几何无损）。
// 直接用全精度浮点会产生 15+ 位小数，导致 MapLibre GeoJSON 源的瓦片切分在
// 高精度坐标下无法稳定完成（headless/部分 GPU 环境会挂起，load 事件不触发）。
function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

export function toLngLat(x: number, y: number): LngLat {
  return [round6(ORIGIN_LNG + x / M_PER_DEG_LNG), round6(ORIGIN_LAT + y / M_PER_DEG_LAT)];
}

export function toXY(lng: number, lat: number): XY {
  return [(lng - ORIGIN_LNG) * M_PER_DEG_LNG, (lat - ORIGIN_LAT) * M_PER_DEG_LAT];
}

// 在平面坐标系生成圆，再转回经纬度（用于步行接驳圈）
export function circlePolygon(cx: number, cy: number, radiusM: number, segments = 40): LngLat[] {
  const ring: LngLat[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    ring.push(toLngLat(cx + Math.cos(angle) * radiusM, cy + Math.sin(angle) * radiusM));
  }
  return ring;
}

export function cityBoundsLngLat(): [LngLat, LngLat] {
  return [toLngLat(0, 0), toLngLat(CITY_SIZE, CITY_SIZE)];
}

export function districtBounds(district: number): [XY, XY] {
  const col = district % 3;
  const row = Math.floor(district / 3);
  const step = CITY_SIZE / 3;
  return [
    [col * step, row * step],
    [(col + 1) * step, (row + 1) * step],
  ];
}

export function districtOf(x: number, y: number): number {
  const col = Math.min(2, Math.max(0, Math.floor(x / (CITY_SIZE / 3))));
  const row = Math.min(2, Math.max(0, Math.floor(y / (CITY_SIZE / 3))));
  return row * 3 + col;
}
