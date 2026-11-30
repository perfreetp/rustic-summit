import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import OverviewPage from './pages/OverviewPage';
import DistrictPage from './pages/DistrictPage';
import SettingsPage from './pages/SettingsPage';
import ComparePage from './pages/ComparePage';
import Toast, { showToast } from './components/Toast';
import { useCity } from './context/CityContext';
import {
  applySharedState,
  decodeShareHash,
  encodeShareHash,
  setPendingRestore,
  state,
  type ViewSnapshot,
} from './store/state';

type TabId = 'overview' | 'district' | 'settings' | 'compare';

const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: '全市总览' },
  { id: 'district', label: '片区细看' },
  { id: 'settings', label: '图层与口径' },
  { id: 'compare', label: '对比视图' },
];

export default function App() {
  const { model } = useCity();
  const [tab, setTab] = createSignal<TabId>('overview');
  const [ready, setReady] = createSignal(false);

  onMount(() => {
    // 应用分享链接：恢复视图、图层与选中线路
    const shared = decodeShareHash();
    if (shared) {
      applySharedState({
        layers: shared.layers,
        walkMinutes: shared.walkMinutes,
        routeId: shared.routeId,
        district: shared.district,
      });
      setPendingRestore({
        zoom: shared.zoom,
        center: shared.center,
        bearing: shared.bearing,
        pitch: shared.pitch,
      });
      showToast('已载入评审方分享的视图与图层状态', 3200);
    }
    // 城市生成是同步 CPU 任务，让加载遮罩先渲染
    setTimeout(() => setReady(true), 60);
  });

  const selectedRoute = createMemo(() => {
    const id = state.selectedRouteId();
    return id ? model.routes.find((r) => r.id === id) ?? null : null;
  });

  const copyShareLink = async () => {
    const view: ViewSnapshot =
      state.lastMapView() ?? {
        zoom: 9.4,
        center: [114.624, 30.712],
        bearing: 0,
        pitch: 0,
      };
    const hash = encodeShareHash(view);
    const url = `${location.origin}${location.pathname}${hash}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('评审链接已复制，打开即恢复当前视图与图层状态');
    } catch {
      history.replaceState(null, '', hash);
      showToast('链接已写入地址栏，可手动复制');
    }
  };

  const exportScheme = () => {
    const view: ViewSnapshot =
      state.lastMapView() ?? {
        zoom: 9.4,
        center: [114.624, 30.712],
        bearing: 0,
        pitch: 0,
      };
    const scheme = {
      meta: {
        city: '示范市公交地铁线网一张图',
        exportedAt: new Date().toISOString(),
        generator: 'SolidJS + MapLibre GL JS',
      },
      view,
      layers: state.layers(),
      caliber: state.caliber(),
      selection: {
        routeId: state.selectedRouteId(),
        routeName: selectedRoute()?.name ?? null,
        district: state.selectedDistrict(),
      },
      compare: {
        left: { district: state.compareLeft(), name: model.districtNames[state.compareLeft()] },
        right: { district: state.compareRight(), name: model.districtNames[state.compareRight()] },
      },
      dataInventory: {
        metroRoutes: model.routes.filter((r) => r.mode === 'metro').length,
        busRoutes: model.routes.filter((r) => r.mode === 'bus').length,
        stops: model.stops.size,
        roadSegments: model.roads.length,
        populationCells: model.popCells.length,
      },
    };
    const blob = new Blob([JSON.stringify(scheme, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `transit-scheme-${tab()}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('方案比选文件已导出（JSON）');
  };

  // 状态栏统计
  const layerSummary = createMemo(() => {
    const l = state.layers();
    const parts: string[] = [];
    if (l.metro) parts.push('地铁');
    if (l.bus) parts.push('公交');
    if (l.catchment) parts.push('接驳圈');
    if (l.pop) parts.push('人口');
    return parts.length ? parts.join(' · ') : '全部关闭';
  });

  return (
    <>
      <nav class="top-nav">
        <div class="brand">
          全市公交地铁线网一张图
          <small>SolidJS × MapLibre GL JS · 方案比选演示</small>
        </div>
        <div class="nav-tabs">
          <For each={TABS}>
            {(t) => (
              <button class="nav-tab" classList={{ active: tab() === t.id }} onClick={() => setTab(t.id)}>
                {t.label}
                {t.id === 'district' && selectedRoute() && <span class="badge">已带入选线</span>}
              </button>
            )}
          </For>
        </div>
        <div style={{ flex: 1 }} />
        <button class="btn" style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: 'none' }} onClick={copyShareLink}>
          复制评审链接
        </button>
        <button
          class="btn"
          style={{ background: 'var(--accent)', border: 'none', color: '#0f2742', 'font-weight': 600 }}
          onClick={exportScheme}
        >
          导出方案
        </button>
      </nav>

      <main class="app-main">
        <Show when={ready()} fallback={<LoadingMask />}>
          <Show when={tab() === 'overview'}>
            <OverviewPage onOpenDistrict={() => setTab('district')} />
          </Show>
          <Show when={tab() === 'district'}>
            <DistrictPage />
          </Show>
          <Show when={tab() === 'settings'}>
            <SettingsPage />
          </Show>
          <Show when={tab() === 'compare'}>
            <ComparePage />
          </Show>
        </Show>
      </main>

      <footer class="status-bar">
        <span>
          要素：{model.stops.size.toLocaleString()} 站点 / {model.routes.length} 线路 / {model.roads.length} 道路段
        </span>
        <span>图层：{layerSummary()}</span>
        <Show when={selectedRoute()}>
          <span>
            选中线路：<b>{selectedRoute()!.name}</b>（{selectedRoute()!.lengthKm.toFixed(1)} km，
            {selectedRoute()!.stopIds.length} 站）
          </span>
        </Show>
        <span class="spacer" />
        <span>标注：viewport 对齐 + 原生碰撞避让，旋转不压字</span>
      </footer>

      <Toast />
    </>
  );

  function LoadingMask() {
    return (
      <div class="loading-mask">
        <div class="spinner" />
        <div>正在生成全市线网（数万站点 / 近千线路）…</div>
      </div>
    );
  }
}
