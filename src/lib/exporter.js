// 成果输出:界址点成果表 CSV(按层汇总坐标与相邻关系)、成果 JSON 续编包
import { boundaryLines } from './model.js';

const f3 = (v) => v.toFixed(3);

/** 全部楼层界址点成果表 CSV(带 BOM,Excel 可直接打开) */
export function buildResultCSV(project) {
  const L = [];
  L.push('分层分户界址点成果表');
  L.push(`幢号,${project.name},测绘编号,${project.surveyNo},状态,${project.status}`);
  L.push(`共有部位分摊说明,${project.apportionNote}`);
  L.push('');
  for (const floor of project.floors) {
    const lines = boundaryLines(floor);
    const totalArea = floor.units.reduce((s, u) => s + u.total, 0);
    L.push(`层,${floor.name},层高(m),${floor.height.toFixed(2)},户数,${floor.units.length},界址点数,${floor.points.length},界址线条数,${lines.length},户建筑面积合计(m2),${f3(totalArea)}`);
    L.push('点号,X坐标(m),Y坐标(m),所在户室,相邻点号,界址线边长(m)');
    const unitOf = (p) => p.unitIds.map((id) => {
      const u = floor.units.find((x) => x.id === id);
      return u ? u.code : '';
    }).filter(Boolean).join(' ');
    for (const p of floor.points) {
      if (!p.neighbors.length) {
        L.push(`${p.no},${f3(p.x)},${f3(p.y)},${unitOf(p)},,`);
        continue;
      }
      for (const nid of p.neighbors) {
        const q = floor.points.find((x) => x.id === nid);
        if (!q) continue;
        const len = Math.hypot(p.x - q.x, p.y - q.y);
        L.push(`${p.no},${f3(p.x)},${f3(p.y)},${unitOf(p)},${q.no},${f3(len)}`);
      }
    }
    L.push('');
  }
  return '﻿' + L.join('\r\n');
}

export function download(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function exportProjectJSON(project) {
  download(`${project.name}-分层分户成果.json`, JSON.stringify(project, null, 2), 'application/json;charset=utf-8');
}

export function exportResultCSV(project) {
  download(`${project.name}-界址点成果表.csv`, buildResultCSV(project), 'text/csv;charset=utf-8');
}
