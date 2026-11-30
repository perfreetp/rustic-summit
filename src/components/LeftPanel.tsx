import { For } from 'solid-js';
import { app } from '../engine/state';
import type { LayerId, ToolId } from '../engine/types';
import { getEngine } from './CanvasStage';

const TOOLS: { id: ToolId; name: string; hint: string }[] = [
  { id: 'brushAdd', name: '加湿笔刷', hint: 'B' },
  { id: 'brushSub', name: '减湿笔刷', hint: 'D' },
  { id: 'select', name: '选区变换', hint: 'S' },
  { id: 'pan', name: '平移画布', hint: 'H' },
];

export default function LeftPanel() {
  const eng = getEngine();

  return (
    <div class="panel">
      <div class="section-title">工具</div>
      <div class="tool-grid">
        <For each={TOOLS}>
          {(t) => (
            <button
              class={app.tool === t.id ? 'active' : ''}
              onClick={() => eng.setTool(t.id)}
              title={`快捷键 ${t.hint}`}
            >
              {t.name}
              <span style={{ color: 'var(--muted)', 'font-size': '11px', margin: '0 4px' }}>
                {t.hint}
              </span>
            </button>
          )}
        </For>
      </div>

      {app.tool === 'select' && (
        <>
          <div class="section-title">选区</div>
          <div class="tool-grid">
            <button onClick={() => eng.createSelection()}>新建变换框</button>
            <button onClick={() => eng.deleteSelection()}>清除框内湿度</button>
            <button class="wide ghost" onClick={() => eng.discardSelection()}>
              取消选区（Esc）
            </button>
          </div>
          <div class="hint">
            拖角点缩放、顶部控制点旋转；蒙版像素随选框同一矩阵实时变换，松手即对齐，按 Ctrl+Z
            可整体退回。
          </div>
        </>
      )}

      {(app.tool === 'brushAdd' || app.tool === 'brushSub') && (
        <>
          <div class="section-title">笔刷参数</div>
          <Slider
            label="笔刷大小"
            value={app.brush.size}
            min={12}
            max={520}
            unit="px"
            onInput={(v) => eng.setBrush({ size: v })}
          />
          <Slider
            label="软硬度"
            value={app.brush.hardness}
            min={0}
            max={1}
            step={0.01}
            unit={app.brush.hardness < 0.3 ? '软' : app.brush.hardness > 0.7 ? '硬' : '中'}
            onInput={(v) => eng.setBrush({ hardness: v })}
          />
          <Slider
            label="落笔强度"
            value={app.brush.flow}
            min={0.05}
            max={1}
            step={0.01}
            unit={`${Math.round(app.brush.flow * 100)}%`}
            onInput={(v) => eng.setBrush({ flow: v })}
          />
          <div class="hint">
            加湿抬升遮罩湿度、减湿擦除；落笔即见湿土蓝色深浅变化。[ / ] 调大小，按住 Shift 拖画布平移。
          </div>
        </>
      )}

      <div class="section-title">图层（顺序 / 可见性 / 透明度）</div>
      <For each={app.layers}>
        {(layer, i) => (
          <div class="layer-item">
            <div class="layer-head">
              <input
                type="checkbox"
                checked={layer.visible}
                onChange={(e) => eng.setLayerVisible(layer.id, e.currentTarget.checked)}
              />
              <span class="layer-name">{layer.name}</span>
              <div class="layer-tools">
                <button
                  class="icon-btn"
                  disabled={i() === 0 || i() === 1}
                  onClick={() => eng.moveLayer(layer.id, -1)}
                  title="上移"
                >
                  ↑
                </button>
                <button
                  class="icon-btn"
                  disabled={i() === app.layers.length - 1}
                  onClick={() => eng.moveLayer(layer.id, 1)}
                  title="下移"
                >
                  ↓
                </button>
              </div>
            </div>
            <div class="layer-opacity">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={layer.opacity}
                onInput={(e) =>
                  eng.setLayerOpacity(layer.id as LayerId, parseFloat(e.currentTarget.value))
                }
              />
              <div class="kv" style={{ display: 'flex', 'justify-content': 'space-between' }}>
                <span>透明度</span>
                <b>{Math.round(layer.opacity * 100)}%</b>
              </div>
            </div>
          </div>
        )}
      </For>

      <div class="section-title">叠加显示</div>
      <label class="switch">
        湿度遮罩预览
        <input
          type="checkbox"
          checked={app.maskPreview}
          onChange={(e) => eng.setMaskPreview(e.currentTarget.checked)}
        />
      </label>
      <label class="switch">
        溪流调查标注
        <input
          type="checkbox"
          checked={app.surveyVisible}
          onChange={(e) => eng.setSurveyVisible(e.currentTarget.checked)}
        />
      </label>

      <div class="section-title">历史</div>
      <div class="tool-grid">
        <button disabled={!app.canUndo} onClick={() => eng.undo()}>
          撤销笔划
        </button>
        <button disabled={!app.canRedo} onClick={() => eng.redo()}>
          重做
        </button>
      </div>
    </div>
  );
}

function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onInput: (v: number) => void;
}) {
  return (
    <div class="slider-row">
      <label>
        <span>{props.label}</span>
        <b>{props.unit ?? Math.round(props.value)}</b>
      </label>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        onInput={(e) => props.onInput(parseFloat(e.currentTarget.value))}
      />
    </div>
  );
}
