import { createStore } from 'solid-js/store';
import type { BrushSettings, LayerId, LayerState, SurveyPoint, ToolId } from './types';

export const DEFAULT_LAYERS: LayerState[] = [
  { id: 'base', name: '倾斜摄影底图', visible: true, opacity: 1, orderLocked: true },
  { id: 'gravel', name: '砾石底纹层', visible: true, opacity: 0.92 },
  { id: 'wet', name: '湿土材质层', visible: true, opacity: 0.9 },
  { id: 'veg', name: '植被层（草/灌丛）', visible: true, opacity: 1 },
  { id: 'trees', name: '树种层', visible: true, opacity: 1 },
];

export interface AppState {
  ready: boolean;
  readyStep: string;
  readyRatio: number;
  tool: ToolId;
  brush: BrushSettings;
  layers: LayerState[];
  surveyVisible: boolean;
  maskPreview: boolean;
  showCenterline: boolean;
  canUndo: boolean;
  canRedo: boolean;
  cursor: { x: number; y: number; moisture: number } | null;
  vegCount: number;
  treeCount: number;
  zoom: number;
  busy: string;
  survey: SurveyPoint[];
}

export const [app, setApp] = createStore<AppState>({
  ready: false,
  readyStep: '正在初始化工程…',
  readyRatio: 0,
  tool: 'brushAdd',
  brush: { size: 130, hardness: 0.35, flow: 0.55 },
  layers: DEFAULT_LAYERS.map((l) => ({ ...l })),
  surveyVisible: true,
  maskPreview: true,
  showCenterline: true,
  canUndo: false,
  canRedo: false,
  cursor: null,
  vegCount: 0,
  treeCount: 0,
  zoom: 1,
  busy: '',
  survey: [],
});

export function layerIndex(id: LayerId): number {
  return app.layers.findIndex((l) => l.id === id);
}
