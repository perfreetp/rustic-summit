import { onCleanup, onMount } from 'solid-js';
import { PlannerEngine } from '../engine/PlannerEngine';
import '../engine/selection'; // 挂载选区/导出原型方法
import { app } from '../engine/state';

// 模块级单例：在首次 import（渲染前）同步创建，子组件立即可用
const engine = new PlannerEngine();

// 暴露到 window 便于控制台调试与自动化校验
declare global {
  interface Window {
    planner?: PlannerEngine;
  }
}
if (typeof window !== 'undefined') window.planner = engine;

export function getEngine(): PlannerEngine {
  return engine;
}

export default function CanvasStage() {
  let host!: HTMLDivElement;

  onMount(() => {
    engine.init(host, {});
    void engine.buildProject();

    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(host);

    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) engine.redo();
        else engine.undo();
        return;
      }
      if (e.key === '[') engine.setBrush({ size: Math.max(12, app.brush.size - 14) });
      if (e.key === ']') engine.setBrush({ size: Math.min(520, app.brush.size + 14) });
      if (e.key === 'Delete' || e.key === 'Backspace') engine.deleteSelection();
      if (e.key === 'Escape') engine.discardSelection();
      if (e.key === 'b') engine.setTool('brushAdd');
      if (e.key === 'd') engine.setTool('brushSub');
      if (e.key === 's') engine.setTool('select');
      if (e.key === 'h') engine.setTool('pan');
    };
    window.addEventListener('keydown', onKey);

    onCleanup(() => {
      window.removeEventListener('keydown', onKey);
      ro.disconnect();
      engine.dispose();
    });
  });

  return (
    <div class="stage" ref={host}>
      <canvas id="composite" />
      <canvas id="fabric" />
      <div class="hud chip">
        <div>
          湿度（悬停采样）：<b>{app.cursor ? Math.round(app.cursor.moisture * 100) + '%' : '—'}</b>
        </div>
        <div>
          视图缩放：<b>{Math.round(app.zoom * 100)}%</b>
        </div>
        <div>项目坐标：{app.cursor ? `${Math.round(app.cursor.x)}, ${Math.round(app.cursor.y)}` : '—'}</div>
      </div>
      <div class="hud zoom">
        <button onClick={() => engine.zoomBy(1 / 1.25)} title="缩小">
          −
        </button>
        <button onClick={() => engine.fitView()} title="适配窗口">
          适
        </button>
        <button onClick={() => engine.zoomBy(1.25)} title="放大">
          ＋
        </button>
      </div>
      {!app.ready && (
        <div class="loading-mask">
          <div style={{ 'font-size': '15px' }}>{app.readyStep}</div>
          <div class="progress">
            <div style={{ width: `${Math.round(app.readyRatio * 100)}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
