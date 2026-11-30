<script>
  import { project, currentFloorId, selectedPointId, clearSaved, toast } from '../lib/store.js';
  import { buildProject } from '../lib/model.js';
  import { sampleSurvey, sampleBuildingTableCSV, sampleSketch, parseBuildingTableCSV } from '../lib/sampleData.js';
  import { exportProjectJSON } from '../lib/exporter.js';

  // 三源资料(载入示例或逐项导入)
  let survey = null, tableRows = null, sketch = null;
  let loaded = { survey: false, table: false, sketch: false };

  function readFile(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsText(file, 'utf-8');
    });
  }

  async function onFile(kind, e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await readFile(file);
      if (kind === 'survey') { survey = JSON.parse(text); loaded.survey = true; }
      if (kind === 'table') { tableRows = parseBuildingTableCSV(text); loaded.table = true; }
      if (kind === 'sketch') { sketch = JSON.parse(text); loaded.sketch = true; }
      toast(`已读入${{ survey: '竣工测绘报告', table: '楼盘表', sketch: '界址点草图' }[kind]}`);
    } catch (err) {
      toast('文件解析失败:' + err.message);
    }
    e.target.value = '';
  }

  function loadSample() {
    survey = sampleSurvey;
    tableRows = parseBuildingTableCSV(sampleBuildingTableCSV);
    sketch = sampleSketch;
    loaded = { survey: true, table: true, sketch: true };
    generate();
  }

  function generate() {
    if (!survey) { toast('请先载入竣工测绘报告'); return; }
    const p = buildProject(survey, tableRows || [], sketch || { rooms: [], points: [] });
    $project = p;
    $currentFloorId = p.floors[p.floors.length - 1].id;
    $selectedPointId = null;
    toast(`已生成 ${p.floors.length} 个分层体块并逐户切分、落界址点`);
  }

  function importResult(e) {
    const file = e.target.files[0];
    if (!file) return;
    readFile(file).then((text) => {
      const p = JSON.parse(text);
      if (!p.floors || !p.outline) throw new Error('不是有效的成果文件');
      $project = p;
      $currentFloorId = p.floors[p.floors.length - 1].id;
      $selectedPointId = null;
      toast('成果已载入,点位与体块对应结构完整,可继续编辑');
    }).catch((err) => toast('成果导入失败:' + err.message));
    e.target.value = '';
  }

  function resetAll() {
    if (!confirm('清空当前项目与本地缓存?')) return;
    clearSaved();
    $project = null;
    survey = tableRows = sketch = null;
    loaded = { survey: false, table: false, sketch: false };
  }
</script>

<div class="panel">
  <h3>资料导入</h3>
  <button class="sample" on:click={loadSample}>载入示例资料(一键建层)</button>
  <div class="src">
    <label class:ok={loaded.survey}>竣工测绘报告(JSON)<input type="file" accept=".json" on:change={(e) => onFile('survey', e)} /></label>
    <label class:ok={loaded.table}>楼盘表(CSV)<input type="file" accept=".csv,.txt" on:change={(e) => onFile('table', e)} /></label>
    <label class:ok={loaded.sketch}>界址点草图(JSON)<input type="file" accept=".json" on:change={(e) => onFile('sketch', e)} /></label>
  </div>
  <button on:click={generate} disabled={!loaded.survey}>按墙体中心线生成体块并落点</button>

  <h3>成果接续</h3>
  <div class="row">
    <label class="file">导入成果(JSON,续编)<input type="file" accept=".json" on:change={importResult} /></label>
    <button on:click={() => $project && exportProjectJSON($project)} disabled={!$project}>导出成果</button>
  </div>
  <p class="muted">成果文件含楼层、户体块、界址点及相邻关系,交出后取回可接着改,结构不丢。</p>

  <h3>其他</h3>
  <button class="danger" on:click={resetAll}>清空项目</button>
</div>

<style>
  .panel { padding: 10px; font-size: 12px; }
  h3 { margin: 12px 0 6px; font-size: 13px; color: #37474f; }
  h3:first-child { margin-top: 0; }
  button { cursor: pointer; font-size: 12px; margin-bottom: 6px; }
  .sample { background: #1e88e5; color: #fff; border: none; border-radius: 4px; padding: 6px 10px; width: 100%; }
  .src { display: flex; flex-direction: column; gap: 4px; margin: 8px 0; }
  .src label, .file {
    display: block; border: 1px dashed #b0bec5; border-radius: 6px;
    padding: 6px 8px; cursor: pointer; color: #607d8b;
  }
  .src label.ok { border-color: #66bb6a; color: #2e7d32; }
  .src label.ok::after { content: ' ✓'; }
  input[type='file'] { display: none; }
  .row { display: flex; gap: 6px; align-items: center; }
  .file { flex: 1; text-align: center; }
  .muted { color: #90a4ae; }
  .danger { background: #ffebee; border: 1px solid #ef9a9a; color: #c62828; border-radius: 4px; padding: 4px 10px; }
</style>
