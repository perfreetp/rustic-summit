import { CITY_SIZE, districtBounds } from './geo';
import { catchmentRadiusM } from '../store/state';
import type { CityModel, RouteLine, Stop } from './types';

export interface DistrictStats {
  district: number;
  name: string;
  areaKm2: number;
  population: number;
  stopCount: number;
  metroStopCount: number;
  hubCount: number;
  routeCount: number;
  metroRouteCount: number;
  busRouteCount: number;
  // 线网密度：线路总长 / 片区面积（km/km²）
  networkDensity: number;
  // 站点密度：个/km²
  stopDensity: number;
  // 平均站间距（m）：同线路相邻站点距离的均值
  avgStopSpacing: number;
  // 步行接驳覆盖率：接驳圈覆盖人口 / 片区人口
  catchmentCoverage: number;
  // 地理覆盖率：接驳圈覆盖面积 / 片区面积
  areaCoverage: number;
  catchmentPopulation: number;
}

function lineSegments(route: RouteLine): [Stop, Stop][] {
  const out: [Stop, Stop][] = [];
  for (let i = 1; i < route.stopIds.length; i++) {
    const a = route.stopIds[i - 1];
    const b = route.stopIds[i];
    const sa = stopsById.get(a);
    const sb = stopsById.get(b);
    if (sa && sb) out.push([sa, sb]);
  }
  return out;
}

let stopsById: Map<string, Stop>;

function pointInDistrict(x: number, y: number, d: number): boolean {
  const [[x1, y1], [x2, y2]] = districtBounds(d);
  return x >= x1 && x < x2 && y >= y1 && y < y2;
}

// 网格法计算片区接驳覆盖：100m 栅格标记是否落在任一接驳圈内，
// 返回栅格索引（按片区局部坐标），供与人口格网做精确叠加
function buildCoverageGrid(stops: Stop[], radiusM: number, d: number) {
  const [[x1, y1], [x2, y2]] = districtBounds(d);
  const cell = 100;
  const nx = Math.round((x2 - x1) / cell);
  const ny = Math.round((y2 - y1) / cell);
  const covered = new Uint8Array(nx * ny);
  const r2 = radiusM * radiusM;

  for (const stop of stops) {
    const gx0 = Math.max(0, Math.floor((stop.x - radiusM - x1) / cell));
    const gx1 = Math.min(nx - 1, Math.floor((stop.x + radiusM - x1) / cell));
    const gy0 = Math.max(0, Math.floor((stop.y - radiusM - y1) / cell));
    const gy1 = Math.min(ny - 1, Math.floor((stop.y + radiusM - y1) / cell));
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const cx = x1 + (gx + 0.5) * cell;
        const cy = y1 + (gy + 0.5) * cell;
        const dx = cx - stop.x;
        const dy = cy - stop.y;
        if (dx * dx + dy * dy <= r2) covered[gy * nx + gx] = 1;
      }
    }
  }
  return { covered, nx, ny, cell, x1, y1 };
}

// 人口格网（1.2km）与覆盖栅格（100m）叠加：在每个人口格网内统计被覆盖子栅格比例
function populationWeightedCoverage(
  model: CityModel,
  grid: ReturnType<typeof buildCoverageGrid>,
  district: number,
) {
  const { covered, nx, cell, x1, y1 } = grid;
  let popTotal = 0;
  let popCovered = 0;
  let areaCoveredM2 = 0;

  for (const pc of model.popCells) {
    if (pc.district !== district) continue;
    popTotal += pc.population;
    const half = pc.size / 2;
    const gx0 = Math.max(0, Math.floor((pc.x - half - x1) / cell));
    const gx1 = Math.min(nx - 1, Math.floor((pc.x + half - x1) / cell));
    const gy0 = Math.max(0, Math.floor((pc.y - half - y1) / cell));
    const gy1 = Math.min(grid.ny - 1, Math.floor((pc.y + half - y1) / cell));
    let sub = 0;
    let subCovered = 0;
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        sub++;
        if (covered[gy * nx + gx]) subCovered++;
      }
    }
    const ratio = sub ? subCovered / sub : 0;
    popCovered += pc.population * ratio;
    areaCoveredM2 += subCovered * cell * cell;
  }
  return { popTotal, popCovered, areaCoveredM2 };
}

export function computeDistrictStats(model: CityModel, district: number): DistrictStats {
  stopsById = model.stops;
  const areaKm2 = (CITY_SIZE / 3 / 1000) ** 2;
  const districtStops = [...model.stops.values()].filter((s) => s.district === district);
  const districtRoutes = model.routes.filter((r) => r.districts.includes(district));
  const metroRoutes = districtRoutes.filter((r) => r.mode === 'metro');
  const busRoutes = districtRoutes.filter((r) => r.mode === 'bus');

  // 线路在片区内的长度近似：按折线点裁剪
  let lengthM = 0;
  for (const route of districtRoutes) {
    for (let i = 1; i < route.path.length; i++) {
      const [ax, ay] = route.path[i - 1];
      const [bx, by] = route.path[i];
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      if (pointInDistrict(mx, my, district)) {
        lengthM += Math.hypot(bx - ax, by - ay);
      }
    }
  }

  // 平均站间距（全市同口径，取落在片区内的相邻站对）
  let spacingSum = 0;
  let spacingN = 0;
  for (const route of districtRoutes) {
    for (const [a, b] of lineSegments(route)) {
      if (a.district === district && b.district === district) {
        spacingSum += Math.hypot(a.x - b.x, a.y - b.y);
        spacingN++;
      }
    }
  }

  const radiusM = catchmentRadiusM();
  const grid = buildCoverageGrid(districtStops, radiusM, district);
  const { popTotal, popCovered, areaCoveredM2 } = populationWeightedCoverage(model, grid, district);
  const areaCoverage = Math.round((areaCoveredM2 / (areaKm2 * 1_000_000)) * 1000) / 10;

  return {
    district,
    name: model.districtNames[district],
    areaKm2: Math.round(areaKm2 * 10) / 10,
    population: popTotal,
    stopCount: districtStops.length,
    metroStopCount: districtStops.filter((s) => s.metro).length,
    hubCount: districtStops.filter((s) => s.tier === 'hub').length,
    routeCount: districtRoutes.length,
    metroRouteCount: metroRoutes.length,
    busRouteCount: busRoutes.length,
    networkDensity: Math.round((lengthM / 1000 / areaKm2) * 100) / 100,
    stopDensity: Math.round((districtStops.length / areaKm2) * 100) / 100,
    avgStopSpacing: spacingN ? Math.round(spacingSum / spacingN) : 0,
    catchmentCoverage: Math.round((popCovered / Math.max(1, popTotal)) * 1000) / 10,
    areaCoverage,
    catchmentPopulation: Math.round(popCovered),
  };
}

export function compareStats(model: CityModel, left: number, right: number) {
  return {
    left: computeDistrictStats(model, left),
    right: computeDistrictStats(model, right),
  };
}
