// 数据模型与作业流程:
// 竣工测绘报告 -> 分层体块 -> 逐户切分 -> 公摊分摊 -> 落界址点 -> 编号/相邻关系
import { extractFaces, buildSnapTargets, centroidOf, pointInPolygon, dist } from './geometry.js';

let uidCounter = 1;
export const uid = (p = 'id') => p + '_' + (uidCounter++) + '_' + Math.random().toString(36).slice(2, 7);

const key = (x, y) => x.toFixed(6) + ',' + y.toFixed(6);

/**
 * 由测绘报告 + 楼盘表 + 草图 建立整个项目(全部楼层)。
 */
export function buildProject(survey, tableRows, sketch) {
  const project = {
    id: uid('prj'),
    name: survey.buildingName || '未命名幢',
    surveyNo: survey.surveyNo || '',
    apportionNote: survey.apportionNote || '',
    origin: [...survey.origin],
    outline: survey.outline.map(([x, y]) => [x + survey.origin[0], y + survey.origin[1]]),
    floorHeight: survey.floorHeight,
    status: '编辑中',
    floors: [],
  };
  for (let f = 1; f <= survey.floorCount; f++) {
    project.floors.push(buildFloor(project, survey, f, tableRows, sketch));
  }
  return project;
}

/**
 * 单层:墙体中心线 -> 体块面 -> 户/共有部位 -> 分摊 -> 界址点。
 */
function buildFloor(project, survey, level, tableRows, sketch) {
  const [ox, oy] = project.origin;
  const walls = survey.walls.map((w) => ({
    a: [w.a[0] + ox, w.a[1] + oy],
    b: [w.b[0] + ox, w.b[1] + oy],
    kind: w.kind || 'inner',
  }));
  const floor = {
    id: 'F' + level,
    level,
    name: level + 'F',
    height: project.floorHeight,
    elevation: (level - 1) * project.floorHeight,
    walls,
    units: [],
    commons: [],
    points: [],
    snapTargets: buildSnapTargets(walls),
    coef: 0,
  };

  // —— 按墙体中心线切分出本层全部体块面 ——
  const faces = extractFaces(walls);

  // —— 用草图房间提示归类:户体块 / 共有部位体块 ——
  const classified = faces.map((face) => {
    const c = centroidOf(face.pts);
    let hit = null;
    for (const room of sketch.rooms || []) {
      const hx = room.hint[0] + ox, hy = room.hint[1] + oy;
      if (pointInPolygon(hx, hy, face.pts)) { hit = room; break; }
    }
    return { ...face, center: c, room: hit };
  });

  const unitFaces = classified.filter((f) => f.room && f.room.role === 'unit');
  const commonFaces = classified.filter((f) => f.room && f.room.role === 'common');
  // 未被草图提示命中的面:面积最小的归共有部位,其余归户
  for (const f of classified.filter((f) => !f.room)) {
    (f.area < 8 ? commonFaces : unitFaces).push({ ...f, room: { role: f.area < 8 ? 'common' : 'unit', name: '未命名' } });
  }

  // —— 楼盘表挂接:户室编号与用途(南排自西向东,再北排自西向东) ——
  const midY = oy + 7;
  unitFaces.sort((a, b) => (a.center[1] < midY ? 0 : 1) - (b.center[1] < midY ? 0 : 1) || a.center[0] - b.center[0]);
  const rows = (tableRows || []).filter((r) => r.floor === level).sort((a, b) => a.code.localeCompare(b.code, 'zh-Hans-CN', { numeric: true }));
  floor.units = unitFaces.map((f, i) => ({
    id: uid('u'),
    code: rows[i] ? rows[i].code : level + '0' + (i + 1),
    name: f.room.name,
    usage: rows[i] ? rows[i].usage : '',
    polygon: f.pts,
    center: f.center,
    area: round3(f.area),
    shared: 0,
    total: 0,
  }));
  floor.commons = commonFaces.map((f) => ({
    id: uid('c'),
    name: f.room.name,
    polygon: f.pts,
    center: f.center,
    area: round3(f.area),
  }));

  // —— 公摊:共有部位按各户套内面积比例分摊 ——
  recomputeApportion(floor);

  // —— 在体块棱边与墙角落界址点(户体块角点,跨户去重) ——
  const pmap = new Map();
  for (const u of floor.units) {
    const n = u.polygon.length;
    const cornerIds = [];
    for (let i = 0; i < n; i++) {
      const [x, y] = u.polygon[i];
      const k = key(x, y);
      if (!pmap.has(k)) {
        const pt = {
          id: uid('J'),
          no: '',
          x, y,
          unitIds: [],
          kind: 'corner',
          label: { mode: 'auto', anchor: 1, dx: 0, dy: 0 },
          neighbors: [],
        };
        pmap.set(k, pt);
        floor.points.push(pt);
      }
      const pt = pmap.get(k);
      if (!pt.unitIds.includes(u.id)) pt.unitIds.push(u.id);
      cornerIds.push(pt.id);
    }
    // 相邻关系:户体块棱边上前后角点互为相邻(界址线)
    for (let i = 0; i < n; i++) {
      const a = cornerIds[i], b = cornerIds[(i + 1) % n];
      addEdge(floor, a, b);
    }
  }

  // —— 草图点位校核:按位置匹配,并入草图相邻关系 ——
  for (const sp of sketch.points || []) {
    const sx = sp.hint[0] + ox, sy = sp.hint[1] + oy;
    const mine = nearestPoint(floor, sx, sy, 1.0);
    if (!mine) continue;
    for (const j of sp.adj || []) {
      const other = sketch.points[j];
      if (!other) continue;
      const theirs = nearestPoint(floor, other.hint[0] + ox, other.hint[1] + oy, 1.0);
      if (theirs && theirs.id !== mine.id) addEdge(floor, mine.id, theirs.id);
    }
  }

  renumber(floor);
  return floor;
}

function nearestPoint(floor, x, y, maxD) {
  let best = null, bd = maxD;
  for (const p of floor.points) {
    const d = dist(p.x, p.y, x, y);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

export function addEdge(floor, aId, bId) {
  const a = floor.points.find((p) => p.id === aId);
  const b = floor.points.find((p) => p.id === bId);
  if (!a || !b || a.id === b.id) return;
  if (!a.neighbors.includes(b.id)) a.neighbors.push(b.id);
  if (!b.neighbors.includes(a.id)) b.neighbors.push(a.id);
}

export function removeEdge(floor, aId, bId) {
  const a = floor.points.find((p) => p.id === aId);
  const b = floor.points.find((p) => p.id === bId);
  if (a) a.neighbors = a.neighbors.filter((n) => n !== bId);
  if (b) b.neighbors = b.neighbors.filter((n) => n !== aId);
}

/** 公摊分摊:分摊系数 = 共有部位面积合计 / 各户套内面积合计 */
export function recomputeApportion(floor) {
  const commonSum = floor.commons.reduce((s, c) => s + c.area, 0);
  const unitSum = floor.units.reduce((s, u) => s + u.area, 0);
  floor.coef = unitSum > 0 ? commonSum / unitSum : 0;
  for (const u of floor.units) {
    u.shared = round3(u.area * floor.coef);
    u.total = round3(u.area + u.shared);
  }
}

/** 整层界址点编号:自西北角起顺时针 J1..Jn */
export function renumber(floor) {
  if (!floor.points.length) return;
  const c = centroidOf(floor.points.map((p) => [p.x, p.y]));
  const keyed = floor.points.map((p) => {
    let deg = (Math.atan2(p.y - c[1], p.x - c[0]) * 180) / Math.PI; // CCW,东为0
    let k = (135 - deg + 360) % 360; // 西北(135°)为0,顺时针递增
    return { p, k, r: dist(p.x, p.y, c[0], c[1]) };
  });
  keyed.sort((a, b) => a.k - b.k || b.r - a.r);
  keyed.forEach(({ p }, i) => { p.no = 'J' + (i + 1); });
  floor.points = keyed.map((k) => k.p);
}

export function nextPointNo(floor) {
  let max = 0;
  for (const p of floor.points) {
    const m = /^J(\d+)$/.exec(p.no);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return 'J' + (max + 1);
}

export function deletePoint(floor, id) {
  floor.points = floor.points.filter((p) => p.id !== id);
  for (const p of floor.points) p.neighbors = p.neighbors.filter((n) => n !== id);
}

export function findFloor(project, floorId) {
  return project.floors.find((f) => f.id === floorId) || project.floors[0];
}

export function round3(v) { return Math.round(v * 1000) / 1000; }

/** 界址线去重列表:[{a, b, len}] */
export function boundaryLines(floor) {
  const seen = new Set();
  const lines = [];
  for (const p of floor.points) {
    for (const n of p.neighbors) {
      const k = p.id < n ? p.id + '_' + n : n + '_' + p.id;
      if (seen.has(k)) continue;
      seen.add(k);
      const q = floor.points.find((x) => x.id === n);
      if (q) lines.push({ a: p, b: q, len: dist(p.x, p.y, q.x, q.y) });
    }
  }
  return lines;
}
