// 高层动作:供导入面板与深链(?sample=1)复用
import { get } from 'svelte/store';
import { project, currentFloorId, selectedPointId, toast } from './store.js';
import { buildProject } from './model.js';
import { sampleSurvey, sampleBuildingTableCSV, sampleSketch, parseBuildingTableCSV } from './sampleData.js';

export function loadSampleProject() {
  const p = buildProject(sampleSurvey, parseBuildingTableCSV(sampleBuildingTableCSV), sampleSketch);
  project.set(p);
  currentFloorId.set(p.floors[p.floors.length - 1].id);
  selectedPointId.set(null);
  toast(`已生成 ${p.floors.length} 个分层体块并逐户切分、落界址点`);
  return p;
}

export function openProject(p) {
  if (!p || !p.floors || !p.outline) throw new Error('不是有效的成果文件');
  project.set(p);
  currentFloorId.set(p.floors[p.floors.length - 1].id);
  selectedPointId.set(null);
}
