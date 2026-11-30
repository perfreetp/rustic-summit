<script>
  // 工具栏:撤销/重做、吸附开关、位置滑杆、陡坎跳转、钉对照、重置视角
  import { get } from 'svelte/store';
  import { KNICKPOINTS } from './terrain.js';
  import {
    cutS, snapEnabled, canUndo, canRedo, undo, redo,
    commitPosition, pin, cameraResetToken, S_MIN, S_MAX
  } from './store.js';

  function onSliderInput(e) {
    cutS.set(+e.target.value);
  }
  function onSliderCommit() {
    commitPosition(get(cutS));
  }
  function jumpKnick(kp) {
    cutS.set(kp.x);
    commitPosition(kp.x);
  }
</script>

<div class="toolbar">
  <div class="group">
    <button on:click={undo} disabled={!$canUndo} title="Ctrl+Z">↩ 撤销</button>
    <button on:click={redo} disabled={!$canRedo} title="Ctrl+Y">↪ 重做</button>
  </div>

  <div class="group slider-group">
    <span class="lbl">切面位置</span>
    <input
      type="range"
      min={S_MIN}
      max={S_MAX}
      step="0.5"
      value={$cutS}
      on:input={onSliderInput}
      on:change={onSliderCommit}
    />
    <span class="pos">x = {$cutS.toFixed(1)} m</span>
  </div>

  <div class="group">
    <label class="chk">
      <input type="checkbox" bind:checked={$snapEnabled} />
      陡坎吸附
    </label>
    {#each KNICKPOINTS as kp, i}
      <button class="mini" on:click={() => jumpKnick(kp)} title={`跳到陡坎 x=${kp.x}m`}>K{i + 1}</button>
    {/each}
  </div>

  <div class="group">
    <button on:click={() => pin('A')}>钉为剖面 A</button>
    <button on:click={() => pin('B')}>钉为剖面 B</button>
  </div>

  <div class="group">
    <button on:click={() => cameraResetToken.update((n) => n + 1)}>重置视角</button>
  </div>
</div>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 18px;
    flex-wrap: wrap;
  }
  .group {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .slider-group {
    flex: 1;
    min-width: 240px;
  }
  .slider-group input[type='range'] {
    flex: 1;
    accent-color: #e67e22;
  }
  .lbl {
    font-size: 13px;
    color: #46505c;
    white-space: nowrap;
  }
  .pos {
    font-size: 13px;
    font-weight: 700;
    color: #d35400;
    min-width: 96px;
  }
  .chk {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 13px;
    color: #2c3540;
    cursor: pointer;
    white-space: nowrap;
  }
  .chk input {
    accent-color: #e67e22;
  }
  button {
    border: 1px solid #c9d2da;
    background: #fff;
    color: #2c3540;
    border-radius: 6px;
    padding: 5px 12px;
    font-size: 13px;
    cursor: pointer;
    white-space: nowrap;
  }
  button:hover:not(:disabled) {
    background: #fdf1e3;
    border-color: #e67e22;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  button.mini {
    padding: 5px 8px;
    color: #8a6d00;
    border-color: #e3cf7a;
    background: #fffbe8;
  }
</style>
