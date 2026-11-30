<script>
  import { project, currentFloorId, selectedPointId, pushUndo, updateProject, toast } from '../lib/store.js';
  import { findFloor, deletePoint, addEdge, removeEdge } from '../lib/model.js';
  import { ANCHOR_NAMES } from '../lib/labels.js';

  $: floor = $project ? findFloor($project, $currentFloorId) : null;
  $: pt = floor ? floor.points.find((p) => p.id === $selectedPointId) : null;
  $: unitsOf = (p) => (p ? p.unitIds.map((id) => floor.units.find((u) => u.id === id)).filter(Boolean) : []);
  $: neighborPts = pt ? pt.neighbors.map((id) => floor.points.find((x) => x.id === id)).filter(Boolean) : [];
  $: addable = floor && pt ? floor.points.filter((p) => p.id !== pt.id && !pt.neighbors.includes(p.id)) : [];

  let noInput = '';
  let lastId = null;
  $: if (pt && pt.id !== lastId) { noInput = pt.no; lastId = pt.id; }

  function commitNo() {
    if (!pt) return;
    const no = noInput.trim();
    if (!no || no === pt.no) { noInput = pt.no; return; }
    if (floor.points.some((p) => p.id !== pt.id && p.no === no)) {
      toast(`点号 ${no} 已存在`);
      noInput = pt.no;
      return;
    }
    pushUndo();
    updateProject(() => { pt.no = no; });
    toast(`点号改为 ${no},整版标注已重排`);
  }

  function setAnchor(a) {
    pushUndo();
    updateProject(() => {
      pt.label.anchor = a;
      pt.label.mode = 'manual';
      pt.label.dx = 0; pt.label.dy = 0;
    });
  }

  function nudge(dx, dy) {
    pushUndo();
    updateProject(() => {
      pt.label.mode = 'manual';
      pt.label.dx += dx;
      pt.label.dy += dy;
    });
  }

  function setAuto() {
    pushUndo();
    updateProject(() => { pt.label = { mode: 'auto', anchor: pt.label.anchor, dx: 0, dy: 0 }; });
  }

  function remove() {
    if (!confirm(`删除界址点 ${pt.no}?`)) return;
    pushUndo();
    updateProject(() => { deletePoint(floor, pt.id); });
    $selectedPointId = null;
  }

  let addSel = '';
  function addNeighbor() {
    if (!addSel) return;
    pushUndo();
    updateProject(() => { addEdge(floor, pt.id, addSel); });
    addSel = '';
  }

  function dropNeighbor(nid) {
    pushUndo();
    updateProject(() => { removeEdge(floor, pt.id, nid); });
  }
</script>

<div class="panel">
  {#if pt}
    <h3>界址点</h3>
    <div class="row">
      <label>点号</label>
      <input bind:value={noInput} on:change={commitNo} on:keydown={(e) => e.key === 'Enter' && commitNo()} />
    </div>
    <div class="row"><label>X</label><span class="mono">{pt.x.toFixed(3)}</span></div>
    <div class="row"><label>Y</label><span class="mono">{pt.y.toFixed(3)}</span></div>
    <div class="row">
      <label>所在户室</label>
      <span>{unitsOf(pt).map((u) => u.code).join('、') || '—(未关联)'}</span>
    </div>

    <h4>相邻点(界址线)</h4>
    <div class="chips">
      {#each neighborPts as q}
        <span class="chip">
          <a href="#/" on:click|preventDefault={() => ($selectedPointId = q.id)}>{q.no}</a>
          <i on:click={() => dropNeighbor(q.id)} title="删除该界址线">×</i>
        </span>
      {/each}
      {#if !neighborPts.length}<span class="muted">无</span>{/if}
    </div>
    <div class="row">
      <select bind:value={addSel}>
        <option value="">选择点号…</option>
        {#each addable as p}<option value={p.id}>{p.no}</option>{/each}
      </select>
      <button on:click={addNeighbor} disabled={!addSel}>加相邻</button>
    </div>

    <h4>点号标注</h4>
    <div class="row">
      <label>模式</label>
      <span>{pt.label.mode === 'manual' ? '手动(锁定)' : '自动避让'}</span>
      {#if pt.label.mode === 'manual'}
        <button on:click={setAuto}>恢复自动</button>
      {/if}
    </div>
    <div class="anchors">
      {#each [3, 2, 1, 4, -1, 0, 5, 6, 7] as a}
        {#if a === -1}
          <span class="dot">●</span>
        {:else}
          <button
            class:active={pt.label.mode === 'manual' && pt.label.anchor === a}
            on:click={() => setAnchor(a)}
            title={ANCHOR_NAMES[a]}
          >{ANCHOR_NAMES[a]}</button>
        {/if}
      {/each}
    </div>
    <div class="nudge">
      <label>微调</label>
      <button on:click={() => nudge(0, -2)}>↑</button>
      <button on:click={() => nudge(0, 2)}>↓</button>
      <button on:click={() => nudge(-2, 0)}>←</button>
      <button on:click={() => nudge(2, 0)}>→</button>
      <span class="muted">({pt.label.dx}, {pt.label.dy})px</span>
    </div>

    <button class="danger" on:click={remove}>删除该点</button>
  {:else}
    <p class="muted">在图上点击界址点查看属性;工具栏「加点」可在墙线交点落新点。</p>
  {/if}
</div>

<style>
  .panel { padding: 10px; font-size: 12px; }
  h3 { margin: 0 0 8px; font-size: 13px; }
  h4 { margin: 12px 0 6px; font-size: 12px; color: #37474f; border-top: 1px dashed #cfd8dc; padding-top: 8px; }
  .row { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
  .row label { width: 56px; color: #78909c; }
  .row input { width: 90px; }
  .mono { font-family: monospace; }
  .muted { color: #90a4ae; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
  .chip { background: #ffebee; border: 1px solid #ef9a9a; border-radius: 10px; padding: 1px 6px; }
  .chip a { color: #c62828; text-decoration: none; }
  .chip i { cursor: pointer; font-style: normal; color: #b71c1c; margin-left: 3px; }
  .anchors { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; margin-bottom: 6px; }
  .anchors button { font-size: 11px; padding: 3px 0; }
  .anchors button.active { background: #1e88e5; color: #fff; border-color: #1e88e5; }
  .anchors .dot { text-align: center; color: #e53935; }
  .nudge { display: flex; align-items: center; gap: 4px; margin-bottom: 10px; }
  .nudge label { width: 56px; color: #78909c; }
  button { cursor: pointer; }
  .danger { background: #ffebee; border: 1px solid #ef9a9a; color: #c62828; border-radius: 4px; padding: 4px 10px; }
</style>
