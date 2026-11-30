import { createSignal } from "solid-js";
import type { EditorStore } from "../state/store";
import type { EditorController } from "../state/controller";
import type { ToolKind, ViewKind } from "../types";

interface Props {
  store: EditorStore;
  ctrl: EditorController;
  onImport: (file: File) => void;
}

const TOOLS: Array<[ToolKind, string, string]> = [
  ["select", "选择", "S"],
  ["cut", "切割", "C"],
  ["extrude", "挤出", "E"],
];

const VIEWS: Array<[ViewKind, string]> = [
  ["perspective", "透视"],
  ["side", "侧视"],
  ["top", "顶视"],
  ["front", "前视"],
];

export default function Toolbar(props: Props) {
  const { store } = props;
  const fileInput = () => document.getElementById("import-input") as HTMLInputElement;
  const [lengthInput, setLengthInput] = createSignal(0);
  const [wheelbaseInput, setWheelbaseInput] = createSignal(0);

  return (
    <div class="panel toolbar">
      <div class="toolbar-row">
        <label class="btn primary">
          导入白模
          <input
            id="import-input"
            type="file"
            accept=".glb,.gltf,.obj"
            hidden
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              if (f) props.onImport(f);
              e.currentTarget.value = "";
            }}
          />
        </label>
        <button class="btn" onClick={() => props.ctrl?.loadDemo(false)}>内置运输艇</button>
        <button class="btn" title="几千个小分件时把同组合并,draw call 压到分组数;切割/挤出会自动拆批" onClick={() => {
          const n = props.ctrl?.rebuildBatches();
          if (n !== undefined) store.setStatusMessage(`合批完成,约 ${n} 个 draw call`);
        }}>
          静态合批
        </button>
        <button class="btn" title="几千个小分件的流畅度压力测试" onClick={() => props.ctrl?.loadDemo(true)}>
          千件压力场
        </button>
        <div class="seg">
          {TOOLS.map(([kind, label, key]) => (
            <button
              class="seg-btn"
              classList={{ on: store.tool() === kind }}
              title={`快捷键 ${key}`}
              onClick={() => store.setTool(kind)}
            >
              {label}
            </button>
          ))}
        </div>
        <div class="seg">
          {VIEWS.map(([kind, label]) => (
            <button
              class="seg-btn"
              classList={{ on: store.view() === kind }}
              onClick={() => store.setView(kind)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div class="toolbar-row">
        <button class="btn" disabled={!store.history().past.length} onClick={() => {
          store.undo();
          props.ctrl.syncMeshes();
        }}>
          ↶ 撤销
        </button>
        <button class="btn" disabled={!store.history().future.length} onClick={() => {
          store.redo();
          props.ctrl.syncMeshes();
        }}>
          ↷ 重做
        </button>
        <div class="param-group">
          <label>
            总长
            <input
              type="number"
              step="0.1"
              value={lengthInput() || store.state().totalLength}
              onInput={(e) => setLengthInput(parseFloat(e.currentTarget.value) || 0)}
            />
          </label>
          <label>
            轴距
            <input
              type="number"
              step="0.1"
              value={wheelbaseInput() || store.state().wheelbase}
              onInput={(e) => setWheelbaseInput(parseFloat(e.currentTarget.value) || 0)}
            />
          </label>
          <button
            class="btn"
            onClick={() => {
              const s = store.state();
              props.ctrl.resize(
                lengthInput() || s.totalLength,
                wheelbaseInput() || s.wheelbase,
              );
            }}
          >
            按比例重排
          </button>
        </div>
      </div>

      <div class="hint">{store.statusMessage()}</div>
    </div>
  );
}
