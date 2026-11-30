<script>
  import { project, currentFloorId, selectedUnitId } from '../lib/store.js';
  import { findFloor } from '../lib/model.js';

  $: floor = $project ? findFloor($project, $currentFloorId) : null;
</script>

<div class="panel">
  <h3>楼盘表 · 户室</h3>
  {#if floor}
    <table>
      <thead>
        <tr><th>户室编号</th><th>户名</th><th>用途</th><th>套内</th><th>分摊</th><th>建筑</th></tr>
      </thead>
      <tbody>
        {#each floor.units as u}
          <tr
            class:active={u.id === $selectedUnitId}
            on:click={() => ($selectedUnitId = u.id === $selectedUnitId ? null : u.id)}
          >
            <td>{u.code}</td>
            <td>{u.name}</td>
            <td>{u.usage}</td>
            <td>{u.area.toFixed(2)}</td>
            <td>{u.shared.toFixed(2)}</td>
            <td>{u.total.toFixed(2)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <h3 style="margin-top:10px">共有部位(公摊扣除)</h3>
    <table>
      <thead>
        <tr><th>部位</th><th>面积(m²)</th></tr>
      </thead>
      <tbody>
        {#each floor.commons as c}
          <tr><td>{c.name}</td><td>{c.area.toFixed(2)}</td></tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="muted">无数据</p>
  {/if}
</div>

<style>
  .panel { padding: 10px; font-size: 12px; }
  h3 { margin: 0 0 6px; font-size: 13px; color: #37474f; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #eceff1; padding: 3px 5px; text-align: left; white-space: nowrap; }
  th { background: #f5f5f5; font-weight: 600; }
  td:last-child, td:nth-child(4), td:nth-child(5) { text-align: right; }
  tbody tr { cursor: pointer; }
  tbody tr:hover { background: #f5f5f5; }
  tbody tr.active { background: #e3f2fd; }
  .muted { color: #78909c; }
</style>
