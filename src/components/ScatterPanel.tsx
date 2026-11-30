import { useAppStore, store } from '../state/store';
import { BAND_NAMES } from '../lib/types';

interface Props {
  onScatter: () => void;
  onRescatter: () => void;
  onClearPaint: () => void;
}

export default function ScatterPanel(p: Props) {
  const params = useAppStore((s) => s.params);
  const stats = useAppStore((s) => s.stats);

  return (
    <section className="panel">
      <h2>③ 沿等高线撒播（坡度阈值 / 坡位分层）</h2>

      <label className="field">
        <span>
          随机种子 <code>{params.seed}</code>（同种子分布完全一致，重撒不变样）
        </span>
        <div className="range-pair">
          <input
            type="number"
            value={params.seed}
            onChange={(e) => store.updateParams({ seed: Number(e.target.value) | 0 })}
          />
          <button
            className="mini"
            onClick={() =>
              store.updateParams({ seed: (Math.random() * 1e9) | 0 })
            }
          >
            换种子
          </button>
        </div>
      </label>

      <label className="field">
        <span>坡度阈值：{params.slopeThreshold}°（陡于该角度开始减密）</span>
        <input
          type="range"
          min={5}
          max={60}
          step={1}
          value={params.slopeThreshold}
          onChange={(e) => store.updateParams({ slopeThreshold: Number(e.target.value) })}
        />
      </label>

      <label className="field">
        <span>陡坡最低密度系数：{Math.round(params.steepFactor * 100)}%</span>
        <input
          type="range"
          min={0}
          max={0.6}
          step={0.01}
          value={params.steepFactor}
          onChange={(e) => store.updateParams({ steepFactor: Number(e.target.value) })}
        />
      </label>

      <div className="field">
        <span>坡位基础密度（棵/100㎡，谷底密、坡顶疏）</span>
        {params.bandBaseDensity.map((d: number, i: number) => (
          <label key={i} className="bw-item">
            <span>{BAND_NAMES[i]}</span>
            <input
              type="range"
              min={0}
              max={15}
              step={0.1}
              value={d}
              onChange={(e) => {
                const next = [...params.bandBaseDensity] as typeof params.bandBaseDensity;
                next[i] = Number(e.target.value);
                store.updateParams({ bandBaseDensity: next });
              }}
            />
            <em>{d.toFixed(1)}</em>
          </label>
        ))}
      </div>

      <label className="field inline">
        <span>棵数软上限</span>
        <input
          type="number"
          min={0}
          step={100}
          value={params.maxTrees}
          onChange={(e) => store.updateParams({ maxTrees: Number(e.target.value) })}
        />
      </label>

      <div className="row gap">
        <button className="primary" onClick={p.onScatter}>
          撒播 / 应用参数
        </button>
        <button onClick={p.onRescatter} title="清空手刷覆盖后按当前种子完全重撒">
          全部重撒
        </button>
        <button className="danger" onClick={p.onClearPaint}>
          清空手刷
        </button>
      </div>

      <div className="stats">
        <div>
          <b>{stats.total}</b> 棵
        </div>
        <div>
          手刷锁定 <b>{stats.lockedCells}</b> 单元（覆盖 {Math.round(stats.coverage * 100)}%）
        </div>
        <p className="hint">
          调阈值/坡位密度只重算未锁定单元；已圈密林/疏林区保持不变。
        </p>
      </div>
    </section>
  );
}
