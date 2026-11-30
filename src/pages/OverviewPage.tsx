import { createMemo, createSignal, onCleanup } from 'solid-js';
import { useCity } from '../context/CityContext';
import TransitMap, { type MapViewState, type TransitMapHandle } from '../components/TransitMap';
import Legend from '../components/Legend';
import { districtBounds, toLngLat } from '../lib/geo';
import { chooseDistrict, consumePendingRestore, reportMapView, selectRoute } from '../store/state';
import type { RouteLine } from '../lib/types';

const CITY_CENTER: MapViewState = {
  zoom: 9.4,
  center: toLngLat(18000, 18000),
  bearing: 0,
  pitch: 0,
};

export default function OverviewPage(props: { onOpenDistrict: (d: number) => void }) {
  const { model, sources } = useCity();
  let handle: TransitMapHandle | undefined;
  const [zoom, setZoom] = createSignal(CITY_CENTER.zoom);
  const [selectedRoute, setSelectedRoute] = createSignal<RouteLine | null>(null);

  const totals = createMemo(() => {
    let metro = 0;
    let bus = 0;
    let hubs = 0;
    model.routes.forEach((r) => (r.mode === 'metro' ? metro++ : bus++));
    model.stops.forEach((s) => {
      if (s.tier === 'hub') hubs++;
    });
    return { metro, bus, stops: model.stops.size, hubs };
  });

  // 当前 zoom 下的抽稀层级提示
  const zoomStage = createMemo(() => {
    const z = zoom();
    if (z < 10) return { level: '全市总览', shown: '骨干线路 · 换乘枢纽', hint: '放大查看片区普通站点与支线' };
    if (z < 12) return { level: '片区级', shown: '地铁全线 · 骨干公交 · 地铁大站', hint: '继续放大露出常规公交与普通站点' };
    if (z < 13.5) return { level: '街道级', shown: '常规公交线路 · 骨干公交站', hint: '继续放大露出支线与全部普通站点' };
    return { level: '社区级', shown: '支线公交 · 全部普通站点', hint: '要素已全部展开' };
  });

  const flyDistrict = (d: number) => {
    chooseDistrict(d);
    const [[x1, y1], [x2, y2]] = districtBounds(d);
    handle?.fitBounds([toLngLat(x1, y1), toLngLat(x2, y2)], 60);
  };

  const resetView = () => {
    selectRoute(null);
    handle?.flyTo(CITY_CENTER);
  };

  const onViewChange = (v: MapViewState) => {
    setZoom(v.zoom);
    reportMapView(v);
  };

  const initialView = (): MapViewState => consumePendingRestore() ?? CITY_CENTER;

  onCleanup(() => void 0);

  return (
    <div class="page-row">
      <div class="side-panel panel">
        <h3>全市线网总览</h3>
        <p style={{ color: 'var(--text-muted)', 'font-size': '12px', 'line-height': 1.7 }}>
          全市 {totals().stops.toLocaleString()} 个站点、{totals().metro + totals().bus} 条线路按道路等级与线路走向铺开。
          缩放时按层级自动抽稀：全市视图仅保留骨干线路与换乘枢纽，放大后逐步露出普通站点与支线。
        </p>

        <div class="metric-grid" style={{ margin: '12px 0' }}>
          <div class="metric">
            <div class="label">地铁线路</div>
            <div class="value">
              {totals().metro}
              <span class="unit">条</span>
            </div>
          </div>
          <div class="metric">
            <div class="label">公交线路</div>
            <div class="value">
              {totals().bus}
              <span class="unit">条</span>
            </div>
          </div>
          <div class="metric">
            <div class="label">站点总数</div>
            <div class="value">
              {totals().stops.toLocaleString()}
              <span class="unit">个</span>
            </div>
          </div>
          <div class="metric">
            <div class="label">换乘枢纽</div>
            <div class="value">
              {totals().hubs}
              <span class="unit">个</span>
            </div>
          </div>
        </div>

        <h4>九片区快速定位</h4>
        <div class="district-grid" style={{ margin: '8px 0 14px' }}>
          {model.districtNames.map((name, i) => (
            <button class="district-chip" onClick={() => flyDistrict(i)}>
              {name}
            </button>
          ))}
        </div>

        {selectedRoute() && (
          <>
            <h4>当前选中线路</h4>
            <div
              class="route-item active"
              style={{ border: '1px solid var(--panel-border)', 'border-radius': '8px', margin: '6px 0' }}
            >
              <span class="line-color" style={{ background: selectedRoute()!.color }} />
              {selectedRoute()!.name}
              <span class="sub">{selectedRoute()!.lengthKm.toFixed(1)} km</span>
            </div>
            <div class="btn-row" style={{ margin: '8px 0' }}>
              <button
                class="btn primary"
                onClick={() => {
                  chooseDistrict(selectedRoute()!.districts[0]);
                  props.onOpenDistrict(selectedRoute()!.districts[0]);
                }}
              >
                带入片区页细看
              </button>
              <button class="btn ghost-danger" onClick={() => selectRoute(null)}>
                取消选择
              </button>
            </div>
          </>
        )}

        <div class="btn-row">
          <button class="btn" onClick={resetView}>
            复位全市视图
          </button>
        </div>
        <p style={{ color: 'var(--text-muted)', 'font-size': '11px', 'margin-top': '14px', 'line-height': 1.6 }}>
          提示：点击任意线路可高亮走向；按住 Ctrl 拖拽可旋转地图，标注始终朝上且自动避让不压字。
        </p>
      </div>

      <div class="map-wrap panel" style={{ padding: '0', overflow: 'hidden' }}>
        <TransitMap
          ref={(h) => (handle = h)}
          model={model}
          sources={sources}
          initialView={initialView()}
          onViewChange={onViewChange}
          onSelectRoute={setSelectedRoute}
        />
        <Legend />
        <div class="floating-card zoom-hint">
          <div style={{ 'font-weight': 600, color: 'var(--text)' }}>
            {zoomStage().level} · zoom {zoom().toFixed(1)}
          </div>
          <div style={{ margin: '4px 0' }}>当前显示：{zoomStage().shown}</div>
          <div>{zoomStage().hint}</div>
        </div>
      </div>
    </div>
  );
}
