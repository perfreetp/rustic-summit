import { useEffect, useRef, useState } from 'react';
import { ThreeView } from './scene/ThreeView';
import { HeightField } from './lib/terrain';
import { ScatterEngine } from './lib/scatter';
import { store, useAppStore } from './state/store';
import { TERRAIN_DEFAULTS } from './lib/defaults';
import {
  exportHeightPng,
  exportTerrainJson,
  importHeightPng,
  importTerrainJson,
  downloadBlob,
} from './lib/terrainIo';
import { buildExport, buildInstancesCsv, exportGlb } from './lib/exporter';
import type { CameraShot } from './lib/types';
import TerrainPanel from './components/TerrainPanel';
import SpeciesPanel from './components/SpeciesPanel';
import ScatterPanel from './components/ScatterPanel';
import BrushPanel from './components/BrushPanel';
import ExportPanel from './components/ExportPanel';

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ThreeView | null>(null);
  const engineRef = useRef<ScatterEngine | null>(null);
  const terrainSeedRef = useRef(TERRAIN_DEFAULTS.seed);
  const shotsRef = useRef<CameraShot[]>([]);
  /** 重建地形后抑制紧随其后的 params/species effect 一次（新引擎已带当前状态） */
  const suppressNextSync = useRef(false);
  const [shots, setShots] = useState<CameraShot[]>([]);
  const [error, setError] = useState('');
  const hoverInfo = useAppStore((s) => s.hoverInfo);

  // 用于监听 store 变化做增量同步的最新值
  const params = useAppStore((s) => s.params);
  const species = useAppStore((s) => s.species);
  const brush = useAppStore((s) => s.brush);
  const showContours = useAppStore((s) => s.showContours);
  const showOverlay = useAppStore((s) => s.showOverlay);
  const showTrees = useAppStore((s) => s.showTrees);
  const contourInterval = useAppStore((s) => s.contourInterval);
  const terrainVersion = useAppStore((s) => s.terrainVersion);

  const refreshStats = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const st = engine.stats();
    store.update({
      stats: { total: st.total, lockedCells: st.lockedCells, coverage: st.coverage },
    });
  };

  const syncTrees = () => {
    const view = viewRef.current;
    const engine = engineRef.current;
    if (!view || !engine) return;
    view.syncTrees(engine, store.getSnapshot().species);
    refreshStats();
  };

  // 笔刷拖动期间一帧内可能触发数十次回调，合并为每帧一次覆盖层/实例重建
  let paintFrame = 0;
  const schedulePaintSync = () => {
    if (paintFrame) return;
    paintFrame = requestAnimationFrame(() => {
      paintFrame = 0;
      const view = viewRef.current;
      const engine = engineRef.current;
      if (!view || !engine) return;
      view.rebuildOverlay(engine);
      syncTrees();
    });
  };

  const rebuildTerrain = (terrain: HeightField, scatterNow = true) => {
    const view = viewRef.current;
    if (!view) return;
    const engine = new ScatterEngine(
      terrain,
      structuredClone(store.getSnapshot().params),
      structuredClone(store.getSnapshot().species),
    );
    engineRef.current = engine;
    view.setEngine(engine);
    view.buildTerrain(terrain);
    view.buildContours(terrain, store.getSnapshot().contourInterval);
    view.rebuildOverlay(engine);
    if (scatterNow) {
      engine.recompute(true);
      syncTrees();
    }
    suppressNextSync.current = true;
  };

  // ---------------- 初始化 ----------------
  useEffect(() => {
    if (!mountRef.current) return;
    const view = new ThreeView(mountRef.current);
    viewRef.current = view;
    view.onPainted = () => {
      // 笔刷：只增量重建受影响单元 + 覆盖层，整坡不动；rAF 合帧避免拖动时掉帧
      schedulePaintSync();
    };
    let hoverDirty = false;
    let lastHover = '';
    view.onHover = (info) => {
      lastHover = info;
      if (hoverDirty) return;
      hoverDirty = true;
      requestAnimationFrame(() => {
        hoverDirty = false;
        if (lastHover !== store.getSnapshot().hoverInfo) {
          store.update({ hoverInfo: lastHover });
        }
      });
    };

    const terrain = HeightField.generateValley(
      TERRAIN_DEFAULTS.nx,
      TERRAIN_DEFAULTS.nz,
      TERRAIN_DEFAULTS.cell,
      terrainSeedRef.current,
    );
    rebuildTerrain(terrain);

    return () => {
      if (paintFrame) cancelAnimationFrame(paintFrame);
      paintFrame = 0;
      view.dispose();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------- 笔刷设置同步到渲染器 ----------------
  useEffect(() => {
    viewRef.current?.setBrush(brush.radius, brush.strength, brush.mode);
  }, [brush.radius, brush.strength, brush.mode]);

  useEffect(() => viewRef.current?.setContoursVisible(showContours), [showContours]);
  useEffect(() => viewRef.current?.setOverlayVisible(showOverlay), [showOverlay]);
  useEffect(() => viewRef.current?.setTreesVisible(showTrees), [showTrees]);

  // 等高距变化：重建等高线
  useEffect(() => {
    const engine = engineRef.current;
    const view = viewRef.current;
    if (engine && view && terrainVersion >= 0) {
      view.buildContours(engine.terrain, contourInterval);
      view.setContoursVisible(store.getSnapshot().showContours);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contourInterval]);

  // ---------------- 参数依赖：自动增量重撒（锁定单元受保护） ----------------
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (suppressNextSync.current) {
      suppressNextSync.current = false;
      return;
    }
    engine.params = structuredClone(params);
    // 只重算未锁定单元：手刷过的密林/疏林区原样保留
    engine.recompute(false);
    syncTrees();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // 树种变化：
  //  - 高度区间/颜色/冠形 -> 只重建实例矩阵，位置不动（heightT 固定）
  //  - 启用状态/坡位偏好 -> 影响选择权重，未锁定单元重算，锁定单元位置保持
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (suppressNextSync.current) {
      suppressNextSync.current = false;
      return;
    }
    engine.species = structuredClone(species);
    engine.recompute(false);
    syncTrees();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [species]);

  // ---------------- 面板动作 ----------------
  const handleRegenerateTerrain = () => {
    terrainSeedRef.current = (Math.random() * 1e9) | 0;
    const terrain = HeightField.generateValley(
      TERRAIN_DEFAULTS.nx,
      TERRAIN_DEFAULTS.nz,
      TERRAIN_DEFAULTS.cell,
      terrainSeedRef.current,
    );
    rebuildTerrain(terrain);
    store.update({ terrainVersion: store.getSnapshot().terrainVersion + 1 });
  };

  const handleScatter = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.params = structuredClone(store.getSnapshot().params);
    engine.species = structuredClone(store.getSnapshot().species);
    engine.recompute(false);
    syncTrees();
  };

  const handleFullRescatter = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.recompute(true);
    viewRef.current?.rebuildOverlay(engine);
    syncTrees();
  };

  const handleClearPaint = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.clearPaint();
    engine.recompute(false);
    viewRef.current?.rebuildOverlay(engine);
    syncTrees();
  };

  const handleImportPng = async (file: File) => {
    try {
      const terrain = await importHeightPng(file, TERRAIN_DEFAULTS.cell);
      rebuildTerrain(terrain);
      store.update({ terrainVersion: store.getSnapshot().terrainVersion + 1 });
      setError('');
    } catch (e) {
      setError(`PNG 导入失败：${(e as Error).message}`);
    }
  };

  const handleImportJson = async (file: File) => {
    try {
      const terrain = await importTerrainJson(file);
      rebuildTerrain(terrain);
      store.update({ terrainVersion: store.getSnapshot().terrainVersion + 1 });
      setError('');
    } catch (e) {
      setError(`JSON 导入失败：${(e as Error).message}`);
    }
  };

  const handleExportPng = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const { blob, meta } = exportHeightPng(engine.terrain);
    downloadBlob(blob, 'valley_heightmap.png');
    downloadBlob(
      new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' }),
      'valley_heightmap.meta.json',
    );
  };

  const handleExportTerrainJson = () => {
    const engine = engineRef.current;
    if (!engine) return;
    downloadBlob(exportTerrainJson(engine.terrain), 'valley_terrain.json');
  };

  const addShot = (name: string) => {
    const view = viewRef.current;
    if (!view) return;
    const shot = view.saveShot(name);
    shotsRef.current = [...shotsRef.current, shot];
    setShots(shotsRef.current);
  };

  const restoreShot = (shot: CameraShot) => {
    viewRef.current?.restoreShot(shot.position, shot.target);
  };

  const removeShot = (index: number) => {
    shotsRef.current = shotsRef.current.filter((_, i) => i !== index);
    setShots(shotsRef.current);
  };

  const handleExportJson = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const payload = buildExport(engine, contourInterval, shotsRef.current);
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      'valley_vegetation_scene.json',
    );
  };

  const handleExportCsv = () => {
    const engine = engineRef.current;
    if (!engine) return;
    downloadBlob(
      new Blob([buildInstancesCsv(engine)], { type: 'text/csv;charset=utf-8' }),
      'valley_tree_instances.csv',
    );
  };

  const handleExportGlb = async () => {
    const view = viewRef.current;
    if (!view) return;
    try {
      const blob = await exportGlb(view.buildExportRoot());
      downloadBlob(blob, 'valley_vegetation.glb');
      setError('');
    } catch (e) {
      setError(`GLB 导出失败：${(e as Error).message}`);
    }
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="app-header">
          <h1>谷坡植被密度分层撒播</h1>
          <p className="hint">React + three.js · 确定性撒播 · 手刷锁定保护</p>
        </header>
        {error && <div className="error-banner">{error}</div>}
        <div className="panels">
          <TerrainPanel
            onRegenerate={handleRegenerateTerrain}
            onImportPng={handleImportPng}
            onImportJson={handleImportJson}
            onExportPng={handleExportPng}
            onExportTerrainJson={handleExportTerrainJson}
          />
          <SpeciesPanel />
          <ScatterPanel
            onScatter={handleScatter}
            onRescatter={handleFullRescatter}
            onClearPaint={handleClearPaint}
          />
          <BrushPanel />
          <ExportPanel
            shots={shots}
            onAddShot={addShot}
            onRestore={restoreShot}
            onRemoveShot={removeShot}
            onExportJson={handleExportJson}
            onExportCsv={handleExportCsv}
            onExportGlb={handleExportGlb}
          />
        </div>
      </aside>
      <main className="viewport" ref={mountRef}>
        <div className="hover-info">{hoverInfo}</div>
        <div className="view-badge">
          左键拖动=刷密林/疏林 · 左键空白旋转 · 滚轮缩放 · 右键平移
        </div>
      </main>
    </div>
  );
}
