import { Rng } from './rng';
import { CITY_SIZE, districtOf, toLngLat, type XY } from './geo';
import type { CityModel, PopCell, RoadFeature, RouteLine, RouteTier, Stop, StopTier } from './types';
import {
  BUS_STOP_SUFFIX,
  DIRECTION_CHARS,
  DISTRICT_NAMES,
  METRO_NUMERALS,
  PLACE_NAMES,
  ROAD_NAMES,
  ROAD_SUFFIXES,
  STATION_SUFFIX,
} from './namePool';

const METRO_COLORS = [
  '#e6194b',
  '#3cb44b',
  '#4363d8',
  '#f58231',
  '#911eb4',
  '#42d4f4',
  '#f032e6',
  '#bfef45',
  '#fabed4',
  '#469990',
  '#dcbeff',
  '#9a6324',
];
const BUS_COLORS = ['#2e7d32', '#00838f', '#6a1b9a', '#ad1457', '#ef6c00', '#5d4037', '#546e7a'];

interface MetroLine {
  id: string;
  name: string;
  color: string;
  stops: { x: number; y: number; name: string }[];
}

function dist(a: XY, b: XY): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function pathLength(path: XY[]): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += dist(path[i - 1], path[i]);
  return len;
}

// 折线插值：从折线起点出发走 distanceM 米得到坐标
function pointAlong(path: XY[], distanceM: number): XY {
  let remain = distanceM;
  for (let i = 1; i < path.length; i++) {
    const segLen = dist(path[i - 1], path[i]);
    if (remain <= segLen || i === path.length - 1) {
      const t = segLen === 0 ? 0 : Math.min(1, remain / segLen);
      return [
        path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t,
        path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t,
      ];
    }
    remain -= segLen;
  }
  return path[path.length - 1];
}

function snap(v: number, grid: number): number {
  return Math.round(v / grid) * grid;
}

// ---------- 1. 地铁网：12 条走向明确的线路，共享站形成换乘枢纽 ----------
function buildMetro(rng: Rng): MetroLine[] {
  const lines: MetroLine[] = [];
  const half = CITY_SIZE / 2;

  const make = (idx: number, kind: string, anchor: XY): MetroLine => {
    const color = METRO_COLORS[idx % METRO_COLORS.length];
    const id = `m${idx + 1}`;
    const name = `地铁${METRO_NUMERALS[idx]}号线`;
    const control: XY[] = [];
    const stations = rng.int(15, 22);
    const step = CITY_SIZE / (stations + 1);

    for (let k = 0; k < stations; k++) {
      const t = (k + 1) * step;
      let x: number;
      let y: number;
      const wobble = () => rng.gaussian(0, 700);
      if (kind === 'h') {
        x = t;
        y = snap(anchor[1] + wobble(), 600);
      } else if (kind === 'v') {
        x = snap(anchor[0] + wobble(), 600);
        y = t;
      } else if (kind === 'd1') {
        // 左上 → 右下
        x = snap(t + anchor[0] - half + wobble() * 0.6, 600);
        y = snap(t + anchor[1] - half + wobble() * 0.6, 600);
      } else {
        // 右上 → 左下
        x = snap(t + anchor[0] - half + wobble() * 0.6, 600);
        y = snap(CITY_SIZE - t + anchor[1] - half + wobble() * 0.6, 600);
      }
      x = Math.max(800, Math.min(CITY_SIZE - 800, x));
      y = Math.max(800, Math.min(CITY_SIZE - 800, y));
      control.push([x, y]);
    }
    const stops = control.map(([x, y]) => ({
      x,
      y,
      name: `${rng.pick(PLACE_NAMES)}${STATION_SUFFIX}`,
    }));
    return { id, name, color, stops };
  };

  const kinds = ['h', 'h', 'h', 'v', 'v', 'v', 'd1', 'd2', 'h', 'v', 'd1', 'd2'];
  const lanesH = [6000, 15000, 24000, 30000];
  const lanesV = [6000, 14000, 23000, 30500];
  kinds.forEach((kind, i) => {
    const anchor: XY =
      kind === 'h'
        ? [half, lanesH[i % lanesH.length] + rng.int(-1500, 1500)]
        : kind === 'v'
          ? [lanesV[i % lanesV.length] + rng.int(-1500, 1500), half]
          : [half + rng.int(-6000, 6000), half + rng.int(-6000, 6000)];
    lines.push(make(i, kind, anchor));
  });
  return lines;
}

// 合并 500m 内的地铁站为同一换乘枢纽，重命名为「A站/B站」式换乘站名
function mergeMetroStations(metro: MetroLine[]) {
  const all: { line: MetroLine; index: number; x: number; y: number }[] = [];
  metro.forEach((line) =>
    line.stops.forEach((s, index) => all.push({ line, index, x: s.x, y: s.y })),
  );
  const used = new Set<number>();
  const groups: number[][] = [];
  for (let i = 0; i < all.length; i++) {
    if (used.has(i)) continue;
    const group = [i];
    used.add(i);
    for (let j = i + 1; j < all.length; j++) {
      if (used.has(j)) continue;
      if (dist([all[i].x, all[i].y], [all[j].x, all[j].y]) <= 550) {
        used.add(j);
        group.push(j);
      }
    }
    groups.push(group);
  }

  const merged = groups.map((g, gi) => {
    const xs = g.map((i) => all[i].x);
    const ys = g.map((i) => all[i].y);
    const x = xs.reduce((a, b) => a + b, 0) / xs.length;
    const y = ys.reduce((a, b) => a + b, 0) / ys.length;
    const names = g.map((i) => all[i].line.stops[all[i].index].name.replace(STATION_SUFFIX, ''));
    const uniqueNames = [...new Set(names)];
    const transfer = g.length > 1 || new Set(g.map((i) => all[i].line.id)).size > 1;
    const name =
      uniqueNames.length > 1
        ? `${uniqueNames.slice(0, 2).join('·')}${STATION_SUFFIX}`
        : `${uniqueNames[0]}${STATION_SUFFIX}`;
    return {
      id: `ms${gi}`,
      x,
      y,
      name,
      transfer,
      members: g,
    };
  });

  // 回写每条地铁线的站点序列（按走向排序）
  const mergedRoutes = metro.map((line) => {
    const memberToMerged = new Map<number, string>();
    merged.forEach((m) => m.members.forEach((idx) => memberToMerged.set(idx, m.id)));
    const seq = line.stops
      .map((_, si) => {
        const globalIdx = all.findIndex((a) => a.line === line && a.index === si);
        const mid = memberToMerged.get(globalIdx)!;
        return merged.find((m) => m.id === mid)!;
      })
      .filter((m, i, arr) => i === 0 || m.id !== arr[i - 1].id);
    return { line, seq };
  });

  return { merged, mergedRoutes };
}

// ---------- 2. 道路网：主干道（含地铁走廊）、次干道、支路 ----------
function buildRoads(rng: Rng, metroPaths: XY[][]): RoadFeature[] {
  const roads: RoadFeature[] = [];
  const named = new Set<string>();
  let fallbackSeq = 1;
  const roadName = () => {
    // 名称池组合有限，先尝试随机不重名；耗尽后用序号兜底，避免 while 死循环
    for (let tries = 0; tries < 8; tries++) {
      const n = `${rng.pick(ROAD_NAMES)}${rng.pick(ROAD_SUFFIXES)}`;
      if (!named.has(n)) {
        named.add(n);
        return n;
      }
    }
    let n = `${rng.pick(ROAD_NAMES)}${rng.pick(ROAD_SUFFIXES)}${fallbackSeq++}`;
    while (named.has(n)) n = `${rng.pick(ROAD_NAMES)}${rng.pick(ROAD_SUFFIXES)}${fallbackSeq++}`;
    named.add(n);
    return n;
  };

  // 主干道：3km 间距的纵横走廊，与地铁线共廊
  for (let p = 3000; p < CITY_SIZE; p += 3000) {
    roads.push({ x1: 0, y1: snap(p, 600), x2: CITY_SIZE, y2: snap(p, 600), cls: 'arterial', name: roadName() });
    roads.push({ x1: snap(p, 600), y1: 0, x2: snap(p, 600), y2: CITY_SIZE, cls: 'arterial', name: roadName() });
  }
  // 次干道：1.2km 间距
  for (let p = 1200; p < CITY_SIZE; p += 1200) {
    if (p % 3000 === 0) continue;
    roads.push({ x1: 0, y1: p, x2: CITY_SIZE, y2: p, cls: 'secondary', name: roadName() });
    roads.push({ x1: p, y1: 0, x2: p, y2: CITY_SIZE, cls: 'secondary', name: roadName() });
  }
  // 支路：600m 间距，仅在部分网格生成，避免过密
  for (let p = 600; p < CITY_SIZE; p += 600) {
    if (p % 1200 === 0) continue;
    if (rng.chance(0.55)) roads.push({ x1: 0, y1: p, x2: CITY_SIZE, y2: p, cls: 'local', name: roadName() });
    if (rng.chance(0.55)) roads.push({ x1: p, y1: 0, x2: p, y2: CITY_SIZE, cls: 'local', name: roadName() });
  }
  // 地铁走廊补成主干道（斜向地铁沿走向生成斜线道路）
  metroPaths.forEach((path) => {
    for (let i = 1; i < path.length; i++) {
      roads.push({
        x1: path[i - 1][0],
        y1: path[i - 1][1],
        x2: path[i][0],
        y2: path[i][1],
        cls: 'arterial',
        name: roadName(),
      });
    }
  });
  return roads;
}

// ---------- 3. 公交网：骨干线走主干道、常规线走次干道、支线走支路 ----------
function buildBusRoutes(
  rng: Rng,
  roads: RoadFeature[],
  metroStops: { id: string; x: number; y: number; name: string; transfer: boolean }[],
): {
  routes: {
    id: string;
    name: string;
    tier: RouteTier;
    color: string;
    path: XY[];
    stopCandidates: { x: number; y: number; nearMetro?: string }[];
  }[];
} {
  const byClass = (cls: RoadFeature['cls']) => roads.filter((r) => r.cls === cls);
  const arterials = byClass('arterial');
  const secondaries = byClass('secondary');
  const locals = byClass('local');

  // 地铁站空间网格索引：候选站只扫描邻近网格，避免 O(候选站 × 地铁站) 线性查找
  const NEAR_GRID = 500;
  const nearIndex = new Map<string, (typeof metroStops)[number][]>();
  const nearKey = (gx: number, gy: number) => `${gx},${gy}`;
  metroStops.forEach((m) => {
    const gx = Math.floor(m.x / NEAR_GRID);
    const gy = Math.floor(m.y / NEAR_GRID);
    const k = nearKey(gx, gy);
    const bucket = nearIndex.get(k);
    if (bucket) bucket.push(m);
    else nearIndex.set(k, [m]);
  });
  const findNearMetro = (x: number, y: number) => {
    const gx = Math.floor(x / NEAR_GRID);
    const gy = Math.floor(y / NEAR_GRID);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = nearIndex.get(nearKey(gx + dx, gy + dy));
        if (!bucket) continue;
        for (const m of bucket) if (dist([x, y], [m.x, m.y]) < 450) return m;
      }
    }
    return undefined;
  };

  const buildCorridor = (road: RoadFeature): XY[] => {
    // 沿道路走廊生成带轻微弯曲的通道（道路本身是直线，弯曲来自接驳偏移）
    const horizontal = Math.abs(road.x2 - road.x1) >= Math.abs(road.y2 - road.y1);
    const fixed = horizontal ? road.y1 : road.x1;
    const start = horizontal ? road.x1 : road.y1;
    const end = horizontal ? road.x2 : road.y2;
    const bend = rng.gaussian(0, 250);
    const pts: XY[] = [];
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const along = start + (end - start) * t;
      const off = Math.sin(t * Math.PI) * bend;
      pts.push(horizontal ? [along, fixed + off] : [fixed + off, along]);
    }
    return pts;
  };

  const stopsAlong = (
    path: XY[],
    spacing: number,
  ): { x: number; y: number; nearMetro?: string }[] => {
    const total = pathLength(path);
    const out: { x: number; y: number; nearMetro?: string }[] = [];
    for (let d = spacing * 0.5; d < total; d += spacing * rng.float(0.85, 1.2)) {
      const [x, y] = pointAlong(path, d);
      const near = findNearMetro(x, y);
      out.push({ x, y, nearMetro: near?.id });
    }
    return out;
  };

  const routes: ReturnType<typeof buildBusRoutes>['routes'] = [];
  let busSeq = 1;
  const makeName = () => `${rng.int(1, 789)}路`;

  // 骨干公交 90 条：沿主干道，站距约 1000m，尽量串联地铁站
  for (let i = 0; i < 90; i++) {
    const road = rng.pick(arterials);
    const path = buildCorridor(road);
    const candidates = stopsAlong(path, 1000);
    routes.push({
      id: `b${busSeq++}`,
      name: makeName(),
      tier: 'backbone',
      color: rng.pick(BUS_COLORS),
      path,
      stopCandidates: candidates,
    });
  }
  // 常规公交 520 条：沿次干道，站距约 800m
  for (let i = 0; i < 520; i++) {
    const road = rng.pick(secondaries);
    const path = buildCorridor(road);
    routes.push({
      id: `b${busSeq++}`,
      name: makeName(),
      tier: 'regular',
      color: rng.pick(BUS_COLORS),
      path,
      stopCandidates: stopsAlong(path, 800),
    });
  }
  // 支线 290 条：沿支路，站距约 600m，线路较短（截取走廊中段）
  for (let i = 0; i < 290; i++) {
    const road = rng.pick(locals);
    const full = buildCorridor(road);
    const total = pathLength(full);
    const cutA = rng.float(0.1, 0.35) * total;
    const cutB = rng.float(0.65, 0.9) * total;
    const path: XY[] = [];
    const step = 300;
    for (let d = cutA; d <= cutB; d += step) path.push(pointAlong(full, d));
    path.push(pointAlong(full, cutB));
    routes.push({
      id: `b${busSeq++}`,
      name: `${rng.int(1, 99)}路支线`,
      tier: 'feeder',
      color: rng.pick(BUS_COLORS),
      path,
      stopCandidates: stopsAlong(path, 600),
    });
  }
  return { routes };
}

// ---------- 4. 人口网格：1.2km 格网，中心密、外围疏，区级波动 ----------
function buildPopulation(rng: Rng): PopCell[] {
  const cell = 1200;
  const cells: PopCell[] = [];
  let id = 0;
  for (let x = 0; x < CITY_SIZE; x += cell) {
    for (let y = 0; y < CITY_SIZE; y += cell) {
      const cx = x + cell / 2;
      const cy = y + cell / 2;
      const dtn = Math.hypot(cx - CITY_SIZE / 2, cy - CITY_SIZE / 2) / (CITY_SIZE / 2);
      const district = districtOf(cx, cy);
      const districtFactor = [1.25, 1.05, 0.9, 1.0, 0.8, 0.7, 0.75, 0.6, 0.55][district];
      const base = Math.max(0.05, 1.35 - dtn * 1.15) * districtFactor;
      const density = Math.round(base * rng.float(0.6, 1.4) * 26000);
      const areaKm2 = (cell / 1000) ** 2;
      cells.push({
        id: id++,
        x: cx,
        y: cy,
        size: cell,
        density,
        population: Math.round(density * areaKm2),
        district,
      });
    }
  }
  return cells;
}

// ---------- 组装整座城市 ----------
const TIMING = (globalThis as { __CITY_TIMING?: boolean }).__CITY_TIMING;
function timed<T>(label: string, fn: () => T): T {
  if (!TIMING) return fn();
  const s = performance.now();
  const r = fn();
  console.log(`  [timing] ${label}: ${(performance.now() - s).toFixed(0)}ms`);
  return r;
}

export function generateCity(seed = 20261201): CityModel {
  const rng = new Rng(seed);
  const metroRaw = timed('buildMetro', () => buildMetro(rng));
  const { merged, mergedRoutes } = timed('mergeMetroStations', () => mergeMetroStations(metroRaw));

  // 地铁线路几何：用站序折线，拐点处增加过渡点让线条更顺
  const metroPaths: XY[][] = mergedRoutes.map(({ seq }) => seq.map((m) => [m.x, m.y] as XY));
  const roads = timed('buildRoads', () => buildRoads(rng, metroPaths));

  // 站点主表：先放地铁站
  const stops = new Map<string, Stop>();
  merged.forEach((m) => {
    const tier: StopTier = m.transfer ? 'hub' : 'metro';
    stops.set(m.id, {
      id: m.id,
      name: m.name,
      x: m.x,
      y: m.y,
      tier,
      metro: true,
      district: districtOf(m.x, m.y),
      routeIds: new Set<string>(),
    });
  });

  const routes: RouteLine[] = [];

  // 地铁路线
  mergedRoutes.forEach(({ line, seq }) => {
    const path = seq.map((m) => [m.x, m.y] as XY);
    const stopIds = seq.map((m) => m.id);
    stopIds.forEach((sid) => stops.get(sid)!.routeIds.add(line.id));
    routes.push({
      id: line.id,
      name: line.name,
      mode: 'metro',
      tier: 'metro',
      color: line.color,
      path,
      stopIds,
      lengthKm: pathLength(path) / 1000,
      districts: [...new Set(stopIds.map((sid) => stops.get(sid)!.district))],
    });
  });

  // 公交路线 + 站点（先吸附到 110m 栅格，再以吸附坐标做去重键，杜绝坐标重合）
  const bus = timed('buildBusRoutes', () => buildBusRoutes(rng, roads, merged));
  const SNAP = 110;
  const gridIndex = new Map<string, string>();
  const gridKey = (x: number, y: number) => `${x},${y}`;
  stops.forEach((s) => gridIndex.set(gridKey(s.x, s.y), s.id));

  let stopSeq = 0;
  const busStopName = (x: number, y: number) => {
    const d = DISTRICT_NAMES[districtOf(x, y)].replace('区', '');
    const dir = rng.pick(DIRECTION_CHARS);
    return `${d}${dir}${rng.pick(PLACE_NAMES)}${BUS_STOP_SUFFIX}`;
  };
  // 片区疏密系数：中心区密、外围片区疏，拉开线网密度与接驳覆盖率的区间差异
  // 顺序对应九片区（左上→右下，行优先）
  const DISTRICT_STOP_FACTOR = [1.0, 0.92, 0.82, 0.9, 0.98, 0.78, 0.8, 0.7, 0.62];

  timed('assembleBusStops', () =>
    bus.routes.forEach((br) => {
      const stopIds: string[] = [];
      br.stopCandidates.forEach((c) => {
        // 靠近地铁站：并入（不受疏密裁剪，保证接驳关系完整）
        if (c.nearMetro) {
          stopIds.push(c.nearMetro);
          stops.get(c.nearMetro)!.routeIds.add(br.id);
          return;
        }
        // 外围片区按系数随机跳过普通候选站，骨干线保留率更高
        const factor = DISTRICT_STOP_FACTOR[districtOf(c.x, c.y)];
        const keep = br.tier === 'backbone' ? Math.min(1, factor + 0.08) : factor;
        if (rng.float() > keep) return;
        const sx = snap(c.x, SNAP);
        const sy = snap(c.y, SNAP);
        const key = gridKey(sx, sy);
        let sid = gridIndex.get(key);
        if (!sid) {
          sid = `bs${stopSeq++}`;
          const tier: StopTier = br.tier === 'backbone' ? 'major' : 'ordinary';
          stops.set(sid, {
            id: sid,
            name: busStopName(sx, sy),
            x: sx,
            y: sy,
            tier,
            metro: false,
            district: districtOf(sx, sy),
            routeIds: new Set([br.id]),
          });
          gridIndex.set(key, sid);
        } else {
          stops.get(sid)!.routeIds.add(br.id);
        }
        stopIds.push(sid);
      });
      if (stopIds.length < 2) return;
      routes.push({
        id: br.id,
        name: br.name,
        mode: 'bus',
        tier: br.tier,
        color: br.color,
        path: br.path,
        stopIds: [...new Set(stopIds)],
        lengthKm: pathLength(br.path) / 1000,
        districts: [...new Set(br.path.map(([x, y]) => districtOf(x, y)))],
      });
    }),
  );

  const popCells = timed('buildPopulation', () => buildPopulation(rng));

  return {
    routes,
    stops,
    roads,
    popCells,
    districtNames: [...DISTRICT_NAMES],
  };
}

// 供 GeoJSON 构建模块复用的投影快捷方式
export { toLngLat };
