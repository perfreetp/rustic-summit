// 竣工测绘报告 + 分层分户平面图 + 楼盘表(模拟数据,接口形状与真实测绘成果一致)
// 坐标单位:米,原点为楼栋西南角,x 向东,y 向北

export const SURVEY = {
  project: '滨江花园 3# 楼',
  reportNo: '竣测(2026)第 0347 号',
  // 楼栋外轮廓(竣工测绘报告)
  outline: [[0, 0], [24, 0], [24, 12], [0, 12]],
  width: 24,   // 东西向总长 m
  depth: 12,   // 南北向总进深 m
  floorHeight: 3.0, // 层高 m
  floors: 6,        // 地上层数
  wallThickness: 1.2, // 分户墙厚(用于"半墙"描述)
}

// 每户一个区分色(按户型位置固定,跨层一致,便于上下层对照)
export const UNIT_COLORS = {
  '西户': '#e74c3c',
  '中西户': '#f39c12',
  '中东户': '#2ecc71',
  '东户': '#3498db',
}
const UNIT_NAMES = ['西户', '中西户', '中东户', '东户']

// 标准层分户墙 x 位置(5 道墙分出 4 户)
const WALLS_BASE = [0, 6, 12, 18, 24]

// 施工偏位台账:某层某道墙相对标准位置的偏移(米,正为东偏)
// 典型情形:6F 西户/中西户间墙东偏 0.6m(半墙) —— 核对 5F 时上层户界压不过来
const WALL_OFFSETS = {
  6: { 1: 0.6 },
  4: { 3: 0.4 },
}

// 分层分户平面图:返回某层每户的户界墙线多边形
export function getFloorPlan(floor) {
  const off = WALL_OFFSETS[floor] || {}
  const walls = WALLS_BASE.map((w, i) => w + (off[i] || 0))
  return UNIT_NAMES.map((name, i) => ({
    code: `${floor}0${i + 1}`,                    // 户室编码(楼盘表)
    unitName: `3幢1单元${floor}0${i + 1}室`,       // 楼盘表户室名称
    name,
    color: UNIT_COLORS[name],
    polygon: [
      [walls[i], 0],
      [walls[i + 1], 0],
      [walls[i + 1], SURVEY.depth],
      [walls[i], SURVEY.depth],
    ],
  }))
}

// 楼盘表
export function getPropertyTable() {
  const rows = []
  for (let f = 1; f <= SURVEY.floors; f++) {
    for (const u of getFloorPlan(f)) rows.push({ code: u.code, unitName: u.unitName, name: u.name })
  }
  return rows
}

// 逐户核对:当前层 vs 上一层,比较每户东西墙错位量
export function compareFloors(floor) {
  const cur = getFloorPlan(floor)
  const up = getFloorPlan(floor + 1)
  return cur.map((u, i) => {
    const v = up[i]
    const dWest = v.polygon[0][0] - u.polygon[0][0]
    const dEast = v.polygon[1][0] - u.polygon[1][0]
    const parts = []
    if (Math.abs(dWest) > 0.1) parts.push(`西墙${dWest > 0 ? '东' : '西'}偏 ${Math.abs(dWest).toFixed(2)}m`)
    if (Math.abs(dEast) > 0.1) parts.push(`东墙${dEast > 0 ? '东' : '西'}偏 ${Math.abs(dEast).toFixed(2)}m`)
    const halfWall = Math.abs(Math.abs(dEast) - SURVEY.wallThickness / 2) < 0.05 ||
                     Math.abs(Math.abs(dWest) - SURVEY.wallThickness / 2) < 0.05
    return {
      code: u.code,
      unitName: u.unitName,
      name: u.name,
      color: u.color,
      misaligned: parts.length > 0,
      desc: parts.length ? parts.join(';') + (halfWall ? '(约半墙)' : '') : '—',
      dWest, dEast,
    }
  })
}

export function polygonCentroid(poly) {
  let x = 0, y = 0
  for (const [px, py] of poly) { x += px; y += py }
  return [x / poly.length, y / poly.length]
}
