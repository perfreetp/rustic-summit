<script>
  import { project, currentFloorId, selectedPointId, updateProject, toast } from '../lib/store.js';
  import { findFloor, boundaryLines } from '../lib/model.js';
  import { exportResultCSV, exportProjectJSON } from '../lib/exporter.js';

  $: floor = $project ? findFloor($project, $currentFloorId) : null;
  $: lines = floor ? boundaryLines(floor) : [];
  $: totalArea = floor ? floor.units.reduce((s, u) => s + u.total, 0) : 0;

  const noOf = (p) => p.no;
  function unitsOf(p) {
    return p.unitIds
      .map((id) => floor.units.find((u) => u.id === id))
      .filter(Boolean)
      .map((u) => u.code)
      .join(' ');
  }
  function neighborText(p) {
    return p.neighbors
      .map((id) => {
        const q = floor.points.find((x) => x.id === id);
        return q ? `${q.no}(${Math.hypot(p.x - q.x, p.y - q.y).toFixed(3)})` : '';
      })
      .filter(Boolean)
      .join(' ');
  }

  function submitReview() {
    updateProject((p) => { p.status = '已提交权籍审核'; });
    exportResultCSV($project);
    exportProjectJSON($project);
    toast('已按层汇总界址点坐标与相邻关系,成果表与成果包已导出,可交权籍审核岗落宗发证');
  }
</script>

<div class="panel">
  {#if floor}
    <div class="head">
      <h3>界址点成果表 · {floor.name}</h3>
      <div class="btns">
        <button on:click={() => exportResultCSV($project)}>导出成果表 CSV</button>
        <button class="primary" on:click={submitReview}>汇总提交权籍审核</button>
      </div>
    </div>
    <div class="summary">
      层高 {floor.height.toFixed(2)} m · 户 {floor.units.length} · 界址点 {floor.points.length} ·
      界址线 {lines.length} · 户建筑面积合计 {totalArea.toFixed(3)} m²
    </div>
    <div class="tbl">
      <table>
        <thead>
          <tr><th>点号</th><th>X坐标(m)</th><th>Y坐标(m)</th><th>所在户室</th><th>相邻点号(边长m)</th></tr>
        </thead>
        <tbody>
          {#each floor.points as p}
            <tr
              class:active={p.id === $selectedPointId}
              on:click={() => ($selectedPointId = p.id)}
            >
              <td>{noOf(p)}</td>
              <td class="mono">{p.x.toFixed(3)}</td>
              <td class="mono">{p.y.toFixed(3)}</td>
              <td>{unitsOf(p)}</td>
              <td class="mono small">{neighborText(p)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p class="muted">无数据</p>
  {/if}
</div>

<style>
  .panel { padding: 10px; font-size: 12px; display: flex; flex-direction: column; height: 100%; box-sizing: border-box; }
  .head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; }
  h3 { margin: 0; font-size: 13px; }
  .btns { display: flex; gap: 6px; }
  button { cursor: pointer; font-size: 12px; }
  .primary { background: #1e88e5; color: #fff; border: none; border-radius: 4px; padding: 4px 10px; }
  .summary { color: #607d8b; margin: 6px 0; }
  .tbl { overflow: auto; flex: 1; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #eceff1; padding: 3px 5px; text-align: left; white-space: nowrap; }
  th { background: #f5f5f5; position: sticky; top: 0; }
  .mono { font-family: monospace; }
  .small { font-size: 11px; }
  tbody tr { cursor: pointer; }
  tbody tr:hover { background: #f5f5f5; }
  tbody tr.active { background: #fff3e0; }
  .muted { color: #78909c; }
</style>
