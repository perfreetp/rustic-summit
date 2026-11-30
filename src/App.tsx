import CanvasStage, { getEngine } from './components/CanvasStage';
import LeftPanel from './components/LeftPanel';
import RightPanel from './components/RightPanel';
import { app } from './engine/state';

export default function App() {
  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <span class="dot" />
          沟床绿化布置制图台
        </div>
        <span style={{ color: 'var(--muted)', 'font-size': '12px' }}>
          砾石底纹 · 湿土材质 · 湿度遮罩 · 植被随湿配置
        </span>
        <div class="top-actions">
          <button onClick={() => getEngine().fitView()} title="适配窗口">适配视图</button>
          <button
            class={app.maskPreview ? 'active' : ''}
            onClick={() => getEngine().setMaskPreview(!app.maskPreview)}
          >
            遮罩预览
          </button>
          <button class="primary" onClick={() => getEngine().exportComposite()}>
            导出布置底图
          </button>
        </div>
      </header>

      <LeftPanel />
      <CanvasStage />
      <RightPanel />

      <footer class="statusbar">
        <span>
          工具：<b>{toolName(app.tool)}</b>
        </span>
        <span>
          笔刷：<b>{app.brush.size}px</b> / 硬度 {Math.round(app.brush.hardness * 100)}% / 流量{' '}
          {Math.round(app.brush.flow * 100)}%
        </span>
        <span>
          株丛 <b>{app.vegCount}</b> · 乔木 <b>{app.treeCount}</b>
        </span>
        <span style={{ margin: 'auto' }}>
          滚轮缩放 · Shift/拖拽平移 · B 加湿 D 减湿 S 选区 H 平移 · Ctrl+Z 撤销 / Ctrl+Shift+Z 重做
        </span>
      </footer>
    </div>
  );
}

function toolName(t: string): string {
  return (
    { brushAdd: '加湿笔刷', brushSub: '减湿笔刷', select: '选区变换', pan: '平移画布' } as Record<
      string,
      string
    >
  )[t] ?? t;
}
