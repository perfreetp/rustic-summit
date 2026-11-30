<script>
  // 布局:主视窗(沟谷+切面手柄) / 剖面窗(当前剖面) / 对照窗(A、B 并排)
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import Scene from './lib/Scene.svelte';
  import SectionView from './lib/SectionView.svelte';
  import Toolbar from './lib/Toolbar.svelte';
  import { LAYERS, ERODED_INDEX, SNAP_DIST } from './lib/terrain.js';
  import {
    cutS, section, pinnedA, pinnedB, toast,
    undo, redo, commitPosition, clampS
  } from './lib/store.js';

  // 对照窗差异说明
  $: deltaText = ($pinnedA && $pinnedB) ? buildDelta($pinnedA.section, $pinnedB.section) : '';
  function buildDelta(a, b) {
    const parts = [`坡度 ${fmtSigned(b.slopeDeg - a.slopeDeg)}°`];
    LAYERS.forEach((L, k) => {
      const ta = a.thickness[k], tb = b.thickness[k];
      if (Math.abs(ta - tb) > 0.4) {
        parts.push(`${L.short} ${ta.toFixed(1)}→${tb.toFixed(1)} m${tb < 0.4 ? '(缺失)' : ''}`);
      }
    });
    if (b.missing.length && !a.missing.length) parts.push('B 出现 L3 缺失段(沟蚀)');
    if (!b.missing.length && a.missing.length) parts.push('A 出现 L3 缺失段(沟蚀)');
    return `B 相对 A:${parts.join(' · ')}`;
  }
  const fmtSigned = (v) => (v >= 0 ? `+${v.toFixed(1)}` : v.toFixed(1));

  // 键盘:←/→ 微调切面(Shift 大步),Ctrl+Z/Y 撤销重做
  let nudgeTimer = null;
  function onKey(e) {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const step = (e.shiftKey ? 5 : 1) * (e.key === 'ArrowLeft' ? -1 : 1);
      cutS.set(clampS(get(cutS) + step));
      clearTimeout(nudgeTimer);
      nudgeTimer = setTimeout(() => commitPosition(get(cutS)), 400);
    }
  }
  onMount(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
</script>

<div class="app">
  <header>
    <div class="title">
      <h1>沟谷坡面切剖面演示</h1>
      <span class="sub">地貌课堂 · 层位 / 坡度 / 沟蚀缺失</span>
    </div>
    <Toolbar />
  </header>

  <main>
    <section class="main-view">
      <Scene />
      {#if $toast}
        <div class="toast">{$toast.msg}</div>
      {/if}
    </section>

    <aside class="side">
      <div class="panel">
        <div class="panel-head">
          <h2>剖面窗 · 当前切面</h2>
          <span class="pos">x = {$cutS.toFixed(1)} m</span>
        </div>

        <div class="legend">
          {#each LAYERS as L, k}
            <span class="chip" class:missing-chip={k === ERODED_INDEX && $section.thickness[k] < 0.4}>
              <i style="background:{L.color}"></i>{L.short} {L.name} {$section.thickness[k].toFixed(1)}m
              {#if k === ERODED_INDEX && $section.thickness[k] < 0.4}(缺失){/if}
            </span>
          {/each}
        </div>

        {#if $section.missing.length}
          <div class="warn">
            ⚠ 该处层位被沟蚀切掉一层:<b>L3 砂层缺失</b>,剖面红色虚线区段即缺失段。
          </div>
        {/if}

        <SectionView section={$section} title={`横剖面 · x = ${$cutS.toFixed(1)} m`} />

        <div class="readout">
          <div>
            <span class="k">最大坡度</span>
            <b class="slope-v">{$section.slopeDeg.toFixed(1)}°</b>
          </div>
          <div>
            <span class="k">坡向</span>
            <b>{$section.aspect.label}({$section.aspect.az.toFixed(0)}°)</b>
          </div>
          <div>
            <span class="k">坡折线</span>
            {#if $section.knickDist <= SNAP_DIST}
              <b class="snap">已吸附 · 陡坎 K{$section.knickIdx + 1}</b>
            {:else}
              <b>距最近 {$section.knickDist.toFixed(1)} m</b>
            {/if}
          </div>
        </div>
      </div>

      <div class="panel compare">
        <div class="panel-head">
          <h2>对照窗 · 上下游切面</h2>
          {#if $pinnedA || $pinnedB}
            <button class="clear" on:click={() => { pinnedA.set(null); pinnedB.set(null); }}>清空</button>
          {/if}
        </div>
        {#if $pinnedA || $pinnedB}
          <div class="compare-grid">
            <div class="cell">
              {#if $pinnedA}
                <SectionView section={$pinnedA.section} title={$pinnedA.label} compact />
              {:else}
                <div class="empty">未钉剖面 A</div>
              {/if}
            </div>
            <div class="cell">
              {#if $pinnedB}
                <SectionView section={$pinnedB.section} title={$pinnedB.label} compact />
              {:else}
                <div class="empty">未钉剖面 B</div>
              {/if}
            </div>
          </div>
          {#if deltaText}
            <div class="delta">{deltaText}</div>
          {/if}
        {:else}
          <div class="empty tall">
            在工具栏点击「钉为剖面 A / B」,把当前切面固定到这里,并排对照上下游层位差异。
          </div>
        {/if}
      </div>
    </aside>
  </main>
</div>

<style>
  :global(body) {
    margin: 0;
    font-family: 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif;
    background: #e9edf1;
    color: #2c3540;
  }
  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }
  header {
    display: flex;
    align-items: center;
    gap: 24px;
    padding: 8px 16px;
    background: #fff;
    border-bottom: 1px solid #d8dfe6;
    flex-wrap: wrap;
  }
  .title h1 {
    margin: 0;
    font-size: 17px;
    color: #1f2a36;
  }
  .title .sub {
    font-size: 12px;
    color: #7a8694;
  }
  main {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .main-view {
    flex: 1.6;
    position: relative;
    min-width: 0;
    background: #c3ccd6;
  }
  .side {
    flex: 1;
    min-width: 420px;
    max-width: 620px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    overflow-y: auto;
  }
  .panel {
    background: #fff;
    border-radius: 10px;
    box-shadow: 0 1px 4px rgba(30, 45, 60, 0.12);
    padding: 10px 12px;
  }
  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
  }
  .panel-head h2 {
    margin: 0;
    font-size: 14px;
    color: #1f2a36;
  }
  .panel-head .pos {
    font-size: 13px;
    font-weight: 700;
    color: #d35400;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-bottom: 6px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    padding: 2px 7px;
    border-radius: 10px;
    background: #f2f5f8;
    border: 1px solid #dde4ea;
  }
  .chip i {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    display: inline-block;
  }
  .missing-chip {
    background: #fdecea;
    border-color: #e74c3c;
    color: #c0392b;
    font-weight: 700;
  }
  .warn {
    background: #fdecea;
    border: 1px solid #e74c3c;
    color: #a93226;
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 13px;
    margin-bottom: 6px;
  }
  .readout {
    display: flex;
    gap: 22px;
    margin-top: 8px;
    font-size: 13px;
    flex-wrap: wrap;
  }
  .readout .k {
    color: #7a8694;
    margin-right: 6px;
  }
  .slope-v {
    color: #c0392b;
  }
  .snap {
    color: #b8860b;
  }
  .compare-grid {
    display: flex;
    gap: 8px;
  }
  .compare-grid .cell {
    flex: 1;
    min-width: 0;
  }
  .empty {
    color: #8a94a0;
    font-size: 13px;
    text-align: center;
    padding: 18px 6px;
    border: 1px dashed #d0d8e0;
    border-radius: 8px;
  }
  .empty.tall {
    padding: 34px 10px;
  }
  .delta {
    margin-top: 6px;
    font-size: 12px;
    color: #46505c;
    background: #f2f5f8;
    border-radius: 6px;
    padding: 5px 8px;
  }
  .clear {
    border: none;
    background: none;
    color: #7a8694;
    font-size: 12px;
    cursor: pointer;
  }
  .clear:hover {
    color: #c0392b;
  }
  .toast {
    position: absolute;
    left: 50%;
    bottom: 44px;
    transform: translateX(-50%);
    background: rgba(31, 42, 54, 0.88);
    color: #fff;
    font-size: 13px;
    padding: 8px 16px;
    border-radius: 18px;
    pointer-events: none;
    white-space: nowrap;
  }
</style>
