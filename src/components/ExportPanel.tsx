import { useState } from 'react';
import type { CameraShot } from '../lib/types';

interface Props {
  shots: CameraShot[];
  onAddShot: (name: string) => void;
  onRestore: (shot: CameraShot) => void;
  onRemoveShot: (index: number) => void;
  onExportJson: () => void;
  onExportCsv: () => void;
  onExportGlb: () => void;
}

export default function ExportPanel(p: Props) {
  const [name, setName] = useState(`镜头 ${p.shots.length + 1}`);

  return (
    <section className="panel">
      <h2>⑤ 镜头书签与交付导出</h2>
      <div className="range-pair">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="镜头名称" />
        <button onClick={() => p.onAddShot(name || `镜头 ${p.shots.length + 1}`)}>
          记录当前视角
        </button>
      </div>
      {p.shots.length > 0 && (
        <ul className="shot-list">
          {p.shots.map((s, i) => (
            <li key={i}>
              <button className="link" onClick={() => p.onRestore(s)}>
                ▶ {s.name}
              </button>
              <span className="hint">
                密度快照 {'>'} 阈值见导出 JSON
              </span>
              <button className="mini danger" onClick={() => p.onRemoveShot(i)}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row gap wrap">
        <button className="primary" onClick={p.onExportJson}>
          导出场景 JSON（含每镜密度参数）
        </button>
        <button onClick={p.onExportCsv}>导出实例 CSV</button>
        <button onClick={p.onExportGlb}>导出 GLB</button>
      </div>
      <p className="hint">
        JSON 内含高程、撒播参数、手刷覆盖层、树种、每镜密度快照与全部树实例坐标/树高，
        可直接交给关卡美术继续摆放。
      </p>
    </section>
  );
}
