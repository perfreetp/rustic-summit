import { useAppStore, store } from '../state/store';
import { BAND_NAMES } from '../lib/types';
import { TERRAIN_DEFAULTS } from '../lib/defaults';

interface Props {
  onRegenerate: () => void;
  onImportPng: (file: File) => void;
  onImportJson: (file: File) => void;
  onExportPng: () => void;
  onExportTerrainJson: () => void;
}

const inputRef = { png: { current: null as HTMLInputElement | null }, json: { current: null as HTMLInputElement | null } };

export default function TerrainPanel(p: Props) {
  const contourInterval = useAppStore((s) => s.contourInterval);
  const terrainVersion = useAppStore((s) => s.terrainVersion);
  const showContours = useAppStore((s) => s.showContours);

  return (
    <section className="panel">
      <h2>① 谷底谷坡高程</h2>
      <p className="hint">
        格网 {TERRAIN_DEFAULTS.nx}×{TERRAIN_DEFAULTS.nz}，间距 {TERRAIN_DEFAULTS.cell}m
        （{TERRAIN_DEFAULTS.nx * TERRAIN_DEFAULTS.cell}m × {TERRAIN_DEFAULTS.nz * TERRAIN_DEFAULTS.cell}m）
        · 版本 #{terrainVersion}
      </p>
      <div className="row">
        <button className="primary" onClick={p.onRegenerate}>
          重新生成谷坡地形
        </button>
      </div>
      <div className="row gap">
        <button onClick={() => inputRef.png.current?.click()}>导入 PNG 高度图</button>
        <button onClick={() => inputRef.json.current?.click()}>导入高程 JSON</button>
      </div>
      <input
        ref={(el) => (inputRef.png.current = el)}
        type="file"
        accept="image/png"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) p.onImportPng(f);
          e.target.value = '';
        }}
      />
      <input
        ref={(el) => (inputRef.json.current = el)}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) p.onImportJson(f);
          e.target.value = '';
        }}
      />
      <div className="row gap">
        <button onClick={p.onExportPng}>导出 PNG 高度图</button>
        <button onClick={p.onExportTerrainJson}>导出高程 JSON</button>
      </div>

      <label className="field">
        <span>等高距：{contourInterval}m</span>
        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={contourInterval}
          onChange={(e) => store.update({ contourInterval: Number(e.target.value) })}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={showContours}
          onChange={(e) => store.update({ showContours: e.target.checked })}
        />
        显示等高线走向
      </label>
      <div className="legend">
        {BAND_NAMES.map((b, i) => (
          <span key={b} className="legend-item">
            <i className="swatch" data-band={i} />
            {b}
          </span>
        ))}
      </div>
    </section>
  );
}
