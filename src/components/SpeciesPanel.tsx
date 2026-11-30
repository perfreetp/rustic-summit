import { useAppStore, store } from '../state/store';
import { BAND_NAMES } from '../lib/types';
import type { Species } from '../lib/types';

function SpeciesCard({ sp }: { sp: Species }) {
  return (
    <div className={`species-card ${sp.enabled ? '' : 'disabled'}`}>
      <div className="species-head">
        <input
          type="checkbox"
          checked={sp.enabled}
          onChange={(e) => store.updateSpecies(sp.id, { enabled: e.target.checked })}
        />
        <input
          className="species-name"
          value={sp.name}
          onChange={(e) => store.updateSpecies(sp.id, { name: e.target.value })}
        />
        <input
          type="color"
          value={sp.color}
          onChange={(e) => store.updateSpecies(sp.id, { color: e.target.value })}
          title="树冠颜色"
        />
        <select
          value={sp.form}
          onChange={(e) =>
            store.updateSpecies(sp.id, { form: e.target.value as Species['form'] })
          }
        >
          <option value="conifer">针叶</option>
          <option value="broadleaf">阔叶</option>
        </select>
        <button
          className="mini danger"
          title="删除树种"
          onClick={() => store.removeSpecies(sp.id)}
        >
          ✕
        </button>
      </div>
      <div className="field inline">
        <span>高度区间</span>
        <div className="range-pair">
          <input
            type="number"
            min={1}
            max={40}
            value={sp.minH}
            onChange={(e) =>
              store.updateSpecies(sp.id, {
                minH: Math.min(Number(e.target.value), sp.maxH - 0.5),
              })
            }
          />
          <em>~</em>
          <input
            type="number"
            min={1}
            max={40}
            value={sp.maxH}
            onChange={(e) =>
              store.updateSpecies(sp.id, {
                maxH: Math.max(Number(e.target.value), sp.minH + 0.5),
              })
            }
          />
          <em>m（改高度只换缩放，不挪位置）</em>
        </div>
      </div>
      <div className="band-weights">
        <span className="bw-title">坡位偏好</span>
        {sp.bandWeight.map((w, i) => (
          <label key={i} className="bw-item" title={BAND_NAMES[i]}>
            <span>{BAND_NAMES[i]}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={w}
              onChange={(e) => {
                const next = [...sp.bandWeight] as Species['bandWeight'];
                next[i] = Number(e.target.value);
                store.updateSpecies(sp.id, { bandWeight: next });
              }}
            />
            <em>{w.toFixed(2)}</em>
          </label>
        ))}
      </div>
    </div>
  );
}

export default function SpeciesPanel() {
  const species = useAppStore((s) => s.species);
  return (
    <section className="panel">
      <h2>② 植被参考（树种 / 高度 / 坡位偏好）</h2>
      {species.map((sp) => (
        <SpeciesCard key={sp.id} sp={sp} />
      ))}
      <button onClick={() => store.addSpecies()}>＋ 添加树种</button>
    </section>
  );
}
