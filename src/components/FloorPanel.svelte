<script>
  import { project, currentFloorId, overlayMode, selectedUnitId } from '../lib/store.js';
  import { boundaryLines } from '../lib/model.js';

  $: floors = $project ? [...$project.floors].sort((a, b) => b.level - a.level) : [];
  $: current = $project ? $project.floors.find((f) => f.id === $currentFloorId) : null;
  $: outlineArea = $project ? area($project.outline) : 0;

  function area(poly) {
    const [ox, oy] = poly[0];
    let a = 0;
    for (let i = 0; i < poly.length; i++) {
      const x1 = poly[i][0] - ox, y1 = poly[i][1] - oy;
      const x2 = poly[(i + 1) % poly.length][0] - ox, y2 = poly[(i + 1) % poly.length][1] - oy;
      a += x1 * y2 - x2 * y1;
    }
    return Math.abs(a / 2);
  }
</script>

<div class="panel">
  <h3>分层体块</h3>
  {#if $project}
    <div class="bldg">
      <div class="bldg-name">{$project.name}</div>
      <div class="muted">外轮廓 {outlineArea.toFixed(2)} m² · 层高 {$project.floorHeight.toFixed(2)} m · {$project.status}</div>
    </div>
    <div class="overlay-ctl">
      <label>叠加相邻层</label>
      <select bind:value={$overlayMode}>
        <option value="none">不叠加</option>
        <option value="above">叠加上一层</option>
        <option value="below">叠加下一层</option>
      </select>
    </div>
    <ul class="floors">
      {#each floors as f}
        {@const lines = boundaryLines(f)}
        <li
          class:active={f.id === $currentFloorId}
          on:click={() => { $currentFloorId = f.id; $selectedUnitId = null; }}
        >
          <div class="frow">
            <b>{f.name}</b>
            <span class="muted">±{f.elevation.toFixed(2)}m · {f.units.length}户 · {f.points.length}点 · {lines.length}线</span>
          </div>
          <div class="frow muted small">
            体块 {(outlineArea * f.height).toFixed(1)} m³ · 分摊系数 {f.coef.toFixed(4)}
          </div>
        </li>
      {/each}
    </ul>
    {#if current}
      <div class="note">
        <b>共有部位分摊说明</b>
        <p>{$project.apportionNote}</p>
        <p class="muted">本层共有部位 {current.commons.reduce((s, c) => s + c.area, 0).toFixed(3)} m²,分摊系数 {current.coef.toFixed(6)}</p>
      </div>
    {/if}
  {:else}
    <p class="muted">尚未载入资料,请先在右侧「资料」页载入测绘报告。</p>
  {/if}
</div>

<style>
  .panel { padding: 10px; font-size: 13px; }
  h3 { margin: 0 0 8px; font-size: 13px; color: #37474f; }
  .bldg { margin-bottom: 8px; }
  .bldg-name { font-weight: 600; }
  .muted { color: #78909c; font-size: 12px; }
  .small { font-size: 11px; }
  .overlay-ctl { display: flex; align-items: center; gap: 6px; margin: 8px 0; font-size: 12px; }
  .overlay-ctl select { flex: 1; }
  ul.floors { list-style: none; margin: 0; padding: 0; }
  ul.floors li {
    padding: 6px 8px; border: 1px solid #eceff1; border-radius: 6px;
    margin-bottom: 4px; cursor: pointer; background: #fff;
  }
  ul.floors li.active { border-color: #1e88e5; background: #e3f2fd; }
  .frow { display: flex; justify-content: space-between; gap: 6px; }
  .note { margin-top: 10px; border-top: 1px dashed #cfd8dc; padding-top: 8px; font-size: 12px; }
  .note p { margin: 4px 0; }
</style>
