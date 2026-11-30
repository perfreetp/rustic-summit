import { createSignal } from "solid-js";
import { createEditorStore } from "./state/store";
import type { BabylonScene } from "./viewport/BabylonScene";
import type { EditorController } from "./state/controller";
import type { ProjectionRenderer } from "./viewport/ProjectionRenderer";
import Viewport from "./components/Viewport";
import Toolbar from "./components/Toolbar";
import PartTree from "./components/PartTree";
import Inspector from "./components/Inspector";

export default function App() {
  const store = createEditorStore();
  const [fps, setFps] = createSignal(0);
  const [drawCalls, setDrawCalls] = createSignal(0);
  const [ready, setReady] = createSignal<{
    bs: BabylonScene;
    ctrl: EditorController;
    proj: ProjectionRenderer;
  } | null>(null);

  const handleImport = async (file: File) => {
    const r = ready();
    if (!r) return;
    try {
      await r.ctrl.importWhiteModel(file);
      r.proj.markDirty();
    } catch (err) {
      store.setStatusMessage(`导入失败:${(err as Error).message}`);
    }
  };

  return (
    <div class="app">
      <header class="app-header">
        <h1>科幻载具分件编辑器</h1>
        <span class="subtitle">运输艇 · 舱门 / 悬挂 / 推进器 分件拆解</span>
        <span class="stats">
          {Object.keys(store.state().parts).length} 件 · {fps()} FPS · {drawCalls()} 渲染网格
        </span>
      </header>
      <Toolbar store={store} ctrl={ready()?.ctrl!} onImport={handleImport} />
      <div class="main-area">
        <PartTree store={store} ctrl={ready()?.ctrl!} />
        <Viewport
          store={store}
          onReady={(bs, ctrl, proj) => setReady({ bs, ctrl, proj })}
          onStats={(f, d) => {
            setFps(f);
            setDrawCalls(d);
          }}
        />
        <Inspector store={store} ctrl={ready()?.ctrl!} />
      </div>
      <footer class="app-footer">
        <span>切割:选切割工具 → 在同一分件表面依次点出轮廓 → 双击/Enter 闭合</span>
        <span>挤出:选挤出工具 → 点住分件表面拖动,拖多远挤出多深</span>
        <span>Ctrl+Z 撤销 / Ctrl+Shift+Z 重做,编号与贴合约束随历史保留</span>
      </footer>
    </div>
  );
}
