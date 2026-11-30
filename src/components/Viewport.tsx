import { onCleanup, onMount, createEffect } from "solid-js";
import { BabylonScene } from "../viewport/BabylonScene";
import { EditorController } from "../state/controller";
import type { EditorStore } from "../state/store";
import { ProjectionRenderer } from "../viewport/ProjectionRenderer";
import type { ViewKind } from "../types";

interface Props {
  store: EditorStore;
  onReady: (bs: BabylonScene, ctrl: EditorController, proj: ProjectionRenderer) => void;
  onStats: (fps: number, drawCalls: number) => void;
}

export default function Viewport(props: Props) {
  let canvas!: HTMLCanvasElement;
  let sideCanvas!: HTMLCanvasElement;
  let topCanvas!: HTMLCanvasElement;
  let frontCanvas!: HTMLCanvasElement;
  let bs: BabylonScene;
  let ctrl: EditorController;
  let proj: ProjectionRenderer;
  const store = props.store;

  // 双击闭合轮廓
  const onDblClick = () => {
    if (store.tool() === "cut") {
      const evt = bs.finishCut();
      if (evt) ctrl.applyCut(evt.points, evt.sourcePartId);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    const typing = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
    if (!typing) {
      const k = e.key.toLowerCase();
      if (k === "s") store.setTool("select");
      if (k === "c") store.setTool("cut");
      if (k === "e") store.setTool("extrude");
    }
    if (e.key === "Enter" && store.tool() === "cut") {
      const evt = bs.finishCut();
      if (evt) ctrl.applyCut(evt.points, evt.sourcePartId);
    }
    if (e.key === "Escape") {
      bs.cancelCut();
      store.setTool("select");
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
    }
  };

  const handleUndo = () => {
    if (store.undo()) {
      ctrl.syncMeshes();
      proj.markDirty();
    }
  };
  const handleRedo = () => {
    if (store.redo()) {
      ctrl.syncMeshes();
      proj.markDirty();
    }
  };

  onMount(() => {
    bs = new BabylonScene(canvas, store);
    ctrl = new EditorController(store, bs);
    proj = new ProjectionRenderer(store, {
      side: sideCanvas,
      top: topCanvas,
      front: frontCanvas,
    });
    proj.start();
    bs.onFps = (fps, drawCalls) => props.onStats(fps, drawCalls);

    createEffect(() => {
      // 视图切换
      const v: ViewKind = store.view();
      bs.switchView(v);
    });
    createEffect(() => {
      store.tool();
      bs.setCutMode(store.tool() === "cut");
    });
    createEffect(() => {
      store.state();
      proj.markDirty();
    });

    window.addEventListener("keydown", onKey);
    canvas.addEventListener("dblclick", onDblClick);
    props.onReady(bs, ctrl, proj);
  });

  onCleanup(() => {
    window.removeEventListener("keydown", onKey);
    canvas?.removeEventListener("dblclick", onDblClick);
    proj?.stop();
    bs?.dispose();
  });

  return (
    <div class="viewport-wrap">
      <canvas ref={canvas} class="main-canvas" />
      <div class="tri-view">
        <figure>
          <figcaption>侧视(前后关系)</figcaption>
          <canvas ref={sideCanvas} />
        </figure>
        <figure>
          <figcaption>顶视</figcaption>
          <canvas ref={topCanvas} />
        </figure>
        <figure>
          <figcaption>前视</figcaption>
          <canvas ref={frontCanvas} />
        </figure>
      </div>
    </div>
  );
}
