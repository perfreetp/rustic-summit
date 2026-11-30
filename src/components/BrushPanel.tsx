import { useAppStore, store } from '../state/store';
import type { BrushMode } from '../lib/types';

const MODES: Array<{ id: BrushMode; label: string; color: string }> = [
  { id: 'dense', label: '密林刷', color: '#39e07d' },
  { id: 'sparse', label: '疏林刷', color: '#ff7a59' },
  { id: 'erase', label: '擦除(还原自动)', color: '#ffd24d' },
];

export default function BrushPanel() {
  const brush = useAppStore((s) => s.brush);
  const showOverlay = useAppStore((s) => s.showOverlay);
  const showTrees = useAppStore((s) => s.showTrees);

  return (
    <section className="panel">
      <h2>④ 笔刷圈密林 / 疏林区</h2>
      <div className="mode-row">
        {MODES.map((m) => (
          <button
            key={m.id}
            className={`mode-btn ${brush.mode === m.id ? 'active' : ''}`}
            style={brush.mode === m.id ? { borderColor: m.color, color: m.color } : undefined}
            onClick={() => store.updateBrush({ mode: m.id })}
          >
            {m.label}
          </button>
        ))}
      </div>

      <label className="field">
        <span>笔刷半径：{brush.radius}m</span>
        <input
          type="range"
          min={4}
          max={80}
          step={1}
          value={brush.radius}
          onChange={(e) => store.updateBrush({ radius: Number(e.target.value) })}
        />
      </label>
      <label className="field">
        <span>单笔强度：{Math.round(brush.strength * 100)}%（边缘 smoothstep 过渡）</span>
        <input
          type="range"
          min={0.05}
          max={1}
          step={0.05}
          value={brush.strength}
          onChange={(e) => store.updateBrush({ strength: Number(e.target.value) })}
        />
      </label>

      <label className="check">
        <input
          type="checkbox"
          checked={showOverlay}
          onChange={(e) => store.update({ showOverlay: e.target.checked })}
        />
        显示覆盖变化（绿=密林 红=疏林）
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={showTrees}
          onChange={(e) => store.update({ showTrees: e.target.checked })}
        />
        显示植被
      </label>
      <p className="hint">
        在地形上按住左键拖动即刷；覆盖单元即时锁定，后续改坡度阈值不会被重撒冲掉。
      </p>
    </section>
  );
}
