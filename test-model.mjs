import { extractFaces, buildSnapTargets } from './src/lib/geometry.js';
import { buildProject, boundaryLines } from './src/lib/model.js';
import { sampleSurvey, sampleBuildingTableCSV, sampleSketch, parseBuildingTableCSV } from './src/lib/sampleData.js';

const rows = parseBuildingTableCSV(sampleBuildingTableCSV);
console.log('楼盘表行数:', rows.length);

const p = buildProject(sampleSurvey, rows, sampleSketch);
console.log('楼层数:', p.floors.length);

const f = p.floors[2]; // 3F
console.log('户数:', f.units.length, f.units.map((u) => `${u.code} ${u.name} ${u.usage} 套内${u.area} 分摊${u.shared} 建筑${u.total}`));
console.log('共有部位:', f.commons.map((c) => `${c.name} ${c.area}`));
console.log('分摊系数:', f.coef.toFixed(6));
console.log('界址点数:', f.points.length);
console.log('界址线数:', boundaryLines(f).length);
console.log('吸附目标数:', f.snapTargets.length);

// 校验:每户角点闭合、相邻关系对称
let asym = 0;
for (const pt of f.points) {
  for (const n of pt.neighbors) {
    const q = f.points.find((x) => x.id === n);
    if (!q || !q.neighbors.includes(pt.id)) asym++;
  }
}
console.log('相邻关系不对称数:', asym);
console.log('点号:', f.points.map((x) => x.no).join(' '));

// 面积校核:户+共有 = 外轮廓
const sum = f.units.reduce((s, u) => s + u.area, 0) + f.commons.reduce((s, c) => s + c.area, 0);
console.log('分层面积合计:', sum.toFixed(3), '(外轮廓 420.000)');

// 面切分单独验证
const faces = extractFaces(sampleSurvey.walls);
console.log('切分面数:', faces.length, '面积:', faces.map((x) => x.area.toFixed(1)).join(' '));
