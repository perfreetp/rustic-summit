/* geo.js 自测：Node 运行，无浏览器依赖 */
const G = require('../geo.js');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra != null ? JSON.stringify(extra) : ''); }
}

console.log('== 1. 示例工程生成 ==');
const proj = G.generateSampleProject();
const { grid, contours, excavations, dam, spoils, sights } = proj;
ok('网格尺寸 89x121', grid.xs.length === 89 && grid.ys.length === 121, [grid.xs.length, grid.ys.length]);
ok('高程范围有限', isFinite(grid.zmin) && isFinite(grid.zmax), [grid.zmin, grid.zmax]);
console.log('   高程范围', grid.zmin.toFixed(1), '~', grid.zmax.toFixed(1));
ok('无 NaN 高程', grid.z.every(row => row.every(v => Number.isFinite(v))));

console.log('== 2. 等高线 ==');
ok('生成多条等高线', contours.length >= 15, contours.length);
const totalRings = contours.reduce((s, c) => s + c.rings.length, 0);
ok('环数量充足', totalRings > 100, totalRings);
const allPts = contours.flatMap(c => c.rings.flat());
ok('等高线坐标无 NaN', allPts.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1])));
ok('等高距 20m', contours.every((c, i) => i === 0 || Math.abs(c.level - contours[i - 1].level) === 20));

console.log('== 3. 开挖面 ==');
ok('两岸各一条', excavations.length === 2);
ok('开挖后低于原地面', excavations.every(e => e.vertices.every(v => v.zc < v.zg)));
ok('开挖深度正确', Math.abs(excavations[0].depth - 28) < 1e-9);
ok('开挖顶点带桩号', excavations[0].vertices.every(v => Number.isFinite(v.k)));

console.log('== 4. 弃渣场 ==');
const sp = spoils[0];
ok('弃渣场面积>0', sp.area > 1e5, sp.area);
ok('质心在多边形内', G.pointInPolygon(sp.centroid[0], sp.centroid[1], sp.polygon));
console.log('   弃渣场质心', sp.centroid.map(v => v.toFixed(1)), '顶高程', sp.topZ);

console.log('== 5. 视线遮挡（核心推演） ==');
const sl = sights[0];
ok('视线被遮挡', sl.blocked === true);
ok('存在遮挡段', sl.segments.length >= 1, sl.segments);
console.log('   视线长度', sl.length, 'm，遮挡比例', sl.blockedRatio);
for (const seg of sl.segments) {
  console.log('   遮挡段 桩号', G.formatChainage(seg.kStart), '~', G.formatChainage(seg.kEnd),
    '最大入岩', seg.maxPenetration, 'm @', seg.at && seg.at.x.toFixed(0), seg.at && seg.at.y.toFixed(0));
}
ok('遮挡段含桩号区间字段', sl.segments.every(s => Number.isFinite(s.kStart) && Number.isFinite(s.kEnd)));
ok('逐采样点数组', sl.samples.length > 50 && sl.samples.every(s => Number.isFinite(s.ground)));

// 反例：近距离无地形阻挡的视线（坝顶 → 正上方高空点，应全程通视）
const clear = G.analyzeSightline(grid, [0, 0, dam.crestZ], [0, -200, 1600], { clearance: 2 });
ok('高空视线通视', clear.blocked === false);

// 净空敏感性：clearance 越大遮挡比例越高
const sl0 = G.analyzeSightline(grid, sl.p0, sl.p1, { clearance: 0 });
const sl20 = G.analyzeSightline(grid, sl.p0, sl.p1, { clearance: 20 });
ok('净空增大遮挡增加', sl20.blockedRatio >= sl0.blockedRatio, [sl0.blockedRatio, sl20.blockedRatio]);

console.log('== 6. 剖面 ==');
const prof = G.terrainProfile(grid, [0, -1000], [0, 1000], 20);
ok('剖面点数', prof.length === 101, prof.length);
ok('剖面高程有限', prof.every(p => Number.isFinite(p.z)));

console.log('== 7. 工具函数 ==');
ok('点在多边形内', G.pointInPolygon(0, 0, [[-1, -1], [1, -1], [1, 1], [-1, 1]]) === true);
ok('点在多边形外', G.pointInPolygon(5, 5, [[-1, -1], [1, -1], [1, 1], [-1, 1]]) === false);
ok('DP 化简有效', G.douglasPeucker([[0, 0], [1, 0.01], [2, 0], [3, 0]], 0.5).length <= 3);
ok('桩号格式', G.formatChainage(1234.5).includes('K1+234.5') && G.formatChainage(-500).includes('上游'));

console.log('== 8. CSV 导入与点转网格 ==');
const csv = 'X,Y,Z\n0,0,100\n50,0,110\n0,50,120\n50,50,130\n';
const rows = G.parseCSV(csv);
ok('CSV 解析 4 行', rows.length === 4 && rows[0][2] === 100, rows);
const g2 = G.pointsToGrid(rows);
ok('点转网格 2x2', g2.xs.length === 2 && g2.ys.length === 2 && g2.z[1][1] === 130);
const scatter = [];
for (let i = 0; i < 300; i++) {
  const x = (Math.random() * 2 - 1) * 400, y = (Math.random() * 2 - 1) * 400;
  scatter.push([x, y, 100 + x * 0.05 + y * 0.02]);
}
const g3 = G.pointsToGrid(scatter, 50);
ok('散点网格补洞完整', g3.z.every(row => row.every(v => Number.isFinite(v))));

console.log('== 9. GeoJSON 等高线 ==');
const gj = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { ELEV: 900 }, geometry: { type: 'LineString', coordinates: [[0, 0], [100, 0], [100, 100]] } }] };
const gc = G.parseGeoJSONContours(gj);
ok('GeoJSON 解析高程', gc.length === 1 && gc[0].level === 900, gc);

console.log('== 10. 标注防重叠 ==');
const labels = [];
for (let i = 0; i < 100; i++) labels.push({ id: i, px: (i % 10) * 12, py: Math.floor(i / 10) * 12, priority: i });
const kept = G.declutterLabels(labels, 46);
ok('密集标注被剔除', kept.length < labels.length && kept.length > 0, [kept.length, labels.length]);

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
