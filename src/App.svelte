<script>
  import { onMount } from 'svelte';
  import Canvas from './components/Canvas.svelte';
  import FloorPanel from './components/FloorPanel.svelte';
  import UnitPanel from './components/UnitPanel.svelte';
  import PointPanel from './components/PointPanel.svelte';
  import ResultTable from './components/ResultTable.svelte';
  import ImportPanel from './components/ImportPanel.svelte';
  import {
    project, currentFloorId, selectedPointId, snapOn, addPointMode,
    undo, undoCount, loadSaved, statusMsg,
  } from './lib/store.js';
  import { findFloor, deletePoint } from './lib/model.js';
  import { pushUndo, updateProject } from './lib/store.js';
  import { loadSampleProject } from './lib/actions.js';

  let canvas;
  let tab = 'point';

  onMount(() => {
    const saved = loadSaved();
    if (saved && !$project) {
      $project = saved;
      $currentFloorId = saved.floors[saved.floors.length - 1].id;
      $statusMsg = '已恢复上次编辑成果';
    } else if (!saved && new URLSearchParams(location.search).has('sample')) {
      loadSampleProject();
    }
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
      if (e.key === 'Escape') { addPointMode.set(false); selectedPointId.set(null); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && $selectedPointId && $project) {
        pushUndo();
        const f = findFloor($project, $currentFloorId);
        updateProject(() => deletePoint(f, $selectedPointId));
        $selectedPointId = null;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  $: if ($project && !$currentFloorId) {
    $currentFloorId = $project.floors[$project.floors.length - 1].id;
  }
</script>

<div class="app">
  <header>
    <span class="title">分层分户图 · 界址点标注</span>
    <button on:click={() => undo()} disabled={!$undoCount}>撤销({$undoCount})</button>
    <label class="chk"><input type="checkbox" bind:checked={$snapOn} /> 吸附墙线交点</label>
    <button class:active={$addPointMode} on:click={() => ($addPointMode = !$addPointMode)}>加点</button>
    <button on:click={() => canvas && canvas.fit()}>适应视图</button>
    <span class="status">{$statusMsg}</span>
  </header>
  <div class="body">
    <aside class="left">
      <FloorPanel />
      <UnitPanel />
    </aside>
    <main>
      {#if $project}
        <Canvas bind:this={canvas} />
      {:else}
        <div class="welcome">
          <h2>分层分户界址点标注系统</h2>
          <p>流程:竣工测绘报告 → 墙体中心线拉分层体块 → 逐户切分 → 公摊扣除 → 落界址点 → 标注避让 → 成果表交权籍审核</p>
          <p>请在右侧「资料」页载入示例或导入测绘资料。</p>
        </div>
      {/if}
    </main>
    <aside class="right">
      <nav>
        <button class:active={tab === 'point'} on:click={() => (tab = 'point')}>界址点</button>
        <button class:active={tab === 'table'} on:click={() => (tab = 'table')}>成果表</button>
        <button class:active={tab === 'src'} on:click={() => (tab = 'src')}>资料</button>
      </nav>
      <div class="tabbody">
        {#if tab === 'point'}<PointPanel />{/if}
        {#if tab === 'table'}<ResultTable />{/if}
        {#if tab === 'src'}<ImportPanel />{/if}
      </div>
    </aside>
  </div>
</div>

<style>
  :global(html, body, #app) { height: 100%; margin: 0; font-family: 'Microsoft YaHei', 'PingFang SC', sans-serif; }
  .app { display: flex; flex-direction: column; height: 100%; }
  header {
    display: flex; align-items: center; gap: 10px; padding: 6px 12px;
    background: #263238; color: #eceff1; font-size: 13px;
  }
  .title { font-weight: 600; margin-right: 12px; }
  header button { font-size: 12px; cursor: pointer; }
  header button.active { background: #1e88e5; color: #fff; }
  .chk { display: flex; align-items: center; gap: 4px; font-size: 12px; }
  .status { margin-left: auto; color: #b0bec5; font-size: 12px; }
  .body { flex: 1; display: flex; min-height: 0; }
  .left {
    width: 250px; overflow-y: auto; border-right: 1px solid #eceff1;
    background: #fff; flex-shrink: 0;
  }
  main { flex: 1; min-width: 0; position: relative; }
  .right {
    width: 340px; border-left: 1px solid #eceff1; background: #fff;
    display: flex; flex-direction: column; flex-shrink: 0;
  }
  nav { display: flex; border-bottom: 1px solid #eceff1; }
  nav button {
    flex: 1; padding: 8px 0; background: #f5f5f5; border: none; cursor: pointer; font-size: 13px;
  }
  nav button.active { background: #fff; font-weight: 600; border-bottom: 2px solid #1e88e5; }
  .tabbody { flex: 1; overflow-y: auto; min-height: 0; }
  .welcome { padding: 40px; color: #607d8b; }
</style>
