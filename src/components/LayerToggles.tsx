import { state, toggleLayer, type LayerSettings } from '../store/state';

const ITEMS: { key: keyof LayerSettings; label: string; desc: string }[] = [
  { key: 'metro', label: '地铁', desc: '12 条地铁线路及站点' },
  { key: 'bus', label: '公交', desc: '骨干、常规、支线三级公交网' },
  { key: 'catchment', label: '步行接驳', desc: '按步行时长口径生成接驳圈' },
  { key: 'pop', label: '人口底图', desc: '1.2km 格网人口密度' },
];

export default function LayerToggles() {
  return (
    <div>
      {ITEMS.map((item) => (
        <div class="toggle-row">
          <div>
            <div>{item.label}</div>
            <div style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>{item.desc}</div>
          </div>
          <label class="switch">
            <input
              type="checkbox"
              checked={state.layers()[item.key]}
              onChange={() => toggleLayer(item.key)}
            />
            <span class="slider" />
          </label>
        </div>
      ))}
    </div>
  );
}
