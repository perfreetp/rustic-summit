// 轻量状态 store（useSyncExternalStore），React 面板与 three.js 引擎共享同一份状态
import { useSyncExternalStore } from 'react';
import type { BrushMode, ScatterParams, Species } from '../lib/types';
import { DEFAULT_BRUSH, DEFAULT_PARAMS, DEFAULT_SPECIES } from '../lib/defaults';

export interface AppSnapshot {
  params: ScatterParams;
  species: Species[];
  brush: { radius: number; strength: number; mode: BrushMode };
  showContours: boolean;
  showOverlay: boolean;
  showTrees: boolean;
  contourInterval: number;
  /** 自增版本号：触发渲染层同步 */
  treeVersion: number;
  overlayVersion: number;
  terrainVersion: number;
  busy: boolean;
  stats: { total: number; lockedCells: number; coverage: number };
  hoverInfo: string;
}

const initial: AppSnapshot = {
  params: structuredClone(DEFAULT_PARAMS),
  species: structuredClone(DEFAULT_SPECIES),
  brush: { ...DEFAULT_BRUSH },
  showContours: true,
  showOverlay: true,
  showTrees: true,
  contourInterval: 4,
  treeVersion: 0,
  overlayVersion: 0,
  terrainVersion: 0,
  busy: false,
  stats: { total: 0, lockedCells: 0, coverage: 0 },
  hoverInfo: '',
};

type Listener = () => void;

class AppStore {
  private state: AppSnapshot = initial;
  private listeners = new Set<Listener>();

  getSnapshot = (): AppSnapshot => this.state;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private emit() {
    this.state = { ...this.state };
    this.listeners.forEach((l) => l());
  }

  update(patch: Partial<AppSnapshot>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  updateParams(patch: Partial<ScatterParams>) {
    this.state = {
      ...this.state,
      params: { ...this.state.params, ...patch },
    };
    this.emit();
  }

  updateSpecies(id: string, patch: Partial<Species>) {
    this.state = {
      ...this.state,
      species: this.state.species.map((s) =>
        s.id === id ? { ...s, ...patch } : s,
      ),
    };
    this.emit();
  }

  addSpecies() {
    const n = this.state.species.length + 1;
    this.state = {
      ...this.state,
      species: [
        ...this.state.species,
        {
          id: `species_${Date.now().toString(36)}`,
          name: `树种${n}`,
          minH: 5,
          maxH: 10,
          bandWeight: [0.5, 0.8, 0.8, 0.5, 0.3],
          form: 'broadleaf',
          color: '#6d9450',
          enabled: true,
        },
      ],
    };
    this.emit();
  }

  removeSpecies(id: string) {
    this.state = {
      ...this.state,
      species: this.state.species.filter((s) => s.id !== id),
    };
    this.emit();
  }

  updateBrush(patch: Partial<AppSnapshot['brush']>) {
    this.state = { ...this.state, brush: { ...this.state.brush, ...patch } };
    this.emit();
  }
}

export const store = new AppStore();

export function useAppStore<T>(selector: (s: AppSnapshot) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getSnapshot()),
  );
}
