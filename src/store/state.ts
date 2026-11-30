import { createSignal } from 'solid-js';

const STORAGE_KEY = 'transit-map-settings-v1';

export interface LayerSettings {
  metro: boolean;
  bus: boolean;
  catchment: boolean;
  pop: boolean;
}

export interface CaliberSettings {
  walkSpeed: number; // km/h
  walkMinutes: number; // 步行接驳时长（分钟）
  showRouteLabels: boolean;
  showStopLabels: boolean;
}

export interface ViewSnapshot {
  zoom: number;
  center: [number, number];
  bearing: number;
  pitch: number;
}

export interface PersistedState {
  layers: LayerSettings;
  caliber: CaliberSettings;
  selectedRouteId: string | null;
  selectedDistrict: number;
  compareLeft: number;
  compareRight: number;
}

export const DEFAULT_SETTINGS: PersistedState = {
  layers: { metro: true, bus: true, catchment: false, pop: false },
  caliber: { walkSpeed: 4.5, walkMinutes: 5, showRouteLabels: true, showStopLabels: true },
  selectedRouteId: null,
  selectedDistrict: 0,
  compareLeft: 0,
  compareRight: 4,
};

function load(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    // 浅合并，保证新增字段有默认值
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      layers: { ...DEFAULT_SETTINGS.layers, ...(parsed.layers ?? {}) },
      caliber: { ...DEFAULT_SETTINGS.caliber, ...(parsed.caliber ?? {}) },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

const initial = load();

const [layers, setLayers] = createSignal<LayerSettings>(initial.layers);
const [caliber, setCaliber] = createSignal<CaliberSettings>(initial.caliber);
const [selectedRouteId, setSelectedRouteId] = createSignal<string | null>(initial.selectedRouteId);
const [selectedDistrict, setSelectedDistrict] = createSignal<number>(initial.selectedDistrict);
const [compareLeft, setCompareLeft] = createSignal<number>(initial.compareLeft);
const [compareRight, setCompareRight] = createSignal<number>(initial.compareRight);
const [lastMapView, setLastMapView] = createSignal<ViewSnapshot | null>(null);
const [pendingView, setPendingView] = createSignal<ViewSnapshot | null>(null);

export function reportMapView(view: ViewSnapshot) {
  setLastMapView(view);
}

export function setPendingRestore(view: ViewSnapshot | null) {
  setPendingView(view);
}

export function consumePendingRestore(): ViewSnapshot | null {
  const v = pendingView();
  setPendingView(null);
  return v;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const state: PersistedState = {
      layers: layers(),
      caliber: caliber(),
      selectedRouteId: selectedRouteId(),
      selectedDistrict: selectedDistrict(),
      compareLeft: compareLeft(),
      compareRight: compareRight(),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // 存储不可用时静默降级
    }
  }, 150);
}

// 步行接驳半径（米）= 时速 × 时长
export function catchmentRadiusM(): number {
  const c = caliber();
  return Math.round((c.walkSpeed * 1000 * c.walkMinutes) / 60);
}

export function toggleLayer(key: keyof LayerSettings) {
  setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  persist();
}

export function updateCaliber(patch: Partial<CaliberSettings>) {
  setCaliber((prev) => ({ ...prev, ...patch }));
  persist();
}

export function selectRoute(id: string | null) {
  setSelectedRouteId(id);
  persist();
}

export function chooseDistrict(d: number) {
  setSelectedDistrict(d);
  persist();
}

export function setCompareSide(side: 'left' | 'right', district: number) {
  if (side === 'left') setCompareLeft(district);
  else setCompareRight(district);
  persist();
}

// 评审链接恢复：一次性应用分享的图层、口径与选择状态
export function applySharedState(shared: {
  layers?: LayerSettings;
  walkMinutes?: number;
  routeId?: string | null;
  district?: number;
}) {
  if (shared.layers) setLayers({ ...shared.layers });
  if (shared.walkMinutes) setCaliber((prev) => ({ ...prev, walkMinutes: shared.walkMinutes! }));
  if (shared.routeId !== undefined) setSelectedRouteId(shared.routeId);
  if (shared.district !== undefined) setSelectedDistrict(shared.district);
  persist();
}

export function resetSettings() {
  setLayers(structuredClone(DEFAULT_SETTINGS.layers));
  setCaliber(structuredClone(DEFAULT_SETTINGS.caliber));
  setSelectedRouteId(DEFAULT_SETTINGS.selectedRouteId);
  setSelectedDistrict(DEFAULT_SETTINGS.selectedDistrict);
  setCompareLeft(DEFAULT_SETTINGS.compareLeft);
  setCompareRight(DEFAULT_SETTINGS.compareRight);
  persist();
}

// 评审分享：把视图与图层状态编码进 URL hash
export function encodeShareHash(view: ViewSnapshot): string {
  const payload = {
    v: 1,
    z: +view.zoom.toFixed(2),
    c: [+view.center[0].toFixed(5), +view.center[1].toFixed(5)],
    b: Math.round(view.bearing),
    p: Math.round(view.pitch),
    l: layers(),
    r: selectedRouteId(),
    d: selectedDistrict(),
    w: caliber().walkMinutes,
  };
  return `#s=${btoa(unescape(encodeURIComponent(JSON.stringify(payload))))}`;
}

export function decodeShareHash():
  | (ViewSnapshot & { layers?: LayerSettings; routeId?: string | null; district?: number; walkMinutes?: number })
  | null {
  const hash = location.hash;
  const m = hash.match(/s=([^&]+)/);
  if (!m) return null;
  try {
    const payload = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
    return {
      zoom: payload.z,
      center: payload.c,
      bearing: payload.b ?? 0,
      pitch: payload.p ?? 0,
      layers: payload.l,
      routeId: payload.r ?? null,
      district: payload.d,
      walkMinutes: payload.w,
    };
  } catch {
    return null;
  }
}

export const state = {
  layers,
  caliber,
  selectedRouteId,
  selectedDistrict,
  compareLeft,
  compareRight,
  lastMapView,
};
