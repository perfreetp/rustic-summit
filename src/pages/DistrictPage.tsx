import { createMemo, createSignal, For } from 'solid-js';
import { useCity } from '../context/CityContext';
import TransitMap, { type TransitMapHandle } from '../components/TransitMap';
import Legend from '../components/Legend';
import { districtBounds, toLngLat } from '../lib/geo';
import { catchmentRadiusM, chooseDistrict, selectRoute, state } from '../store/state';
import { computeDistrictStats } from '../lib/stats';
import type { RouteLine } from '../lib/types';

export default function DistrictPage() {
  const { model, sources } = useCity();
  let handle: TransitMapHandle | undefined;
  const [selectedRoute, setSelectedRoute] = createSignal<RouteLine | null>(null);

  const district = createMemo(() => state.selectedDistrict());
  const stats = createMemo(() => computeDistrictStats(model, district()));

  const districtRoutes = createMemo(() =>
    model.routes
      .filter((r) => r.districts.includes(district()))
      .sort((a, b) => {
        const order = { metro: 0, backbone: 1, regular: 2, feeder: 3 };
        return order[a.tier] - order[b.tier] || b.lengthKm - a.lengthKm;
      }),
  );

  const routeStops = createMemo(() => {
    const r = selectedRoute();
    if (!r) return [];
    return r.stopIds
      .map((id) => model.stops.get(id))
      .filter((s): s is NonNullable<typeof s> => !!s);
  });

  const focusDistrict = (d: number) => {
    chooseDistrict(d);
    const [[x1, y1], [x2, y2]] = districtBounds(d);
    handle?.fitBounds([toLngLat(x1, y1), toLngLat(x2, y2)], 50);
  };

  const pickRoute = (route: RouteLine) => {
    selectRoute(route.id === state.selectedRouteId() ? null : route.id);
  };

  const tierLabel = (tier: RouteLine['tier']) =>
    ({ metro: '地铁', backbone: '骨干', regular: '常规', feeder: '支线' })[tier];

  return (
    <div class="page-row">
      <div class="side-panel panel">
        <h3>片区放大细看</h3>

        <h4>选择片区</h4>
        <div class="district-grid" style={{ margin: '8px 0 14px' }}>
          <For each={model.districtNames}>
            {(name, i) => (
              <button
                class="district-chip"
                classList={{ active: district() === i() }}
                onClick={() => focusDistrict(i())}
              >
                {name}
              </button>
            )}
          </For>
        </div>

        <h4>{stats().name} · 片区指标</h4>
        <div class="metric-grid" style={{ margin: '8px 0 14px' }}>
          <div class="metric">
            <div class="label">线网密度</div>
            <div class="value">
              {stats().networkDensity}
              <span class="unit">km/km²</span>
            </div>
          </div>
          <div class="metric">
            <div class="label">站点密度</div>
            <div class="value">
              {stats().stopDensity}
              <span class="unit">个/km²</span>
            </div>
          </div>
          <div class="metric">
            <div class="label">平均站间距</div>
            <div class="value">
              {stats().avgStopSpacing}
              <span class="unit">m</span>
            </div>
          </div>
          <div class="metric">
            <div class="label">接驳覆盖率</div>
            <div class="value">
              {stats().catchmentCoverage}
              <span class="unit">%</span>
            </div>
          </div>
        </div>

        <h4>
          本片区线路（{districtRoutes().length}）
          <span style={{ 'font-weight': 400, 'font-size': '11px', color: 'var(--text-muted)', margin: '4px' }}>
            总览页选中线路已自动带入
          </span>
        </h4>
        <div class="route-list" style={{ margin: '8px 0 12px' }}>
          <For each={districtRoutes().slice(0, 200)}>
            {(route) => (
              <div
                class="route-item"
                classList={{ active: state.selectedRouteId() === route.id }}
                onClick={() => pickRoute(route)}
              >
                <span class="line-color" style={{ background: route.color }} />
                {route.name}
                <span class="sub">
                  {tierLabel(route.tier)} · {route.lengthKm.toFixed(1)}km
                </span>
              </div>
            )}
          </For>
          {districtRoutes().length > 200 && (
            <div style={{ padding: '8px 10px', 'font-size': '11px', color: 'var(--text-muted)' }}>
              其余 {districtRoutes().length - 200} 条可在地图上直接点选
            </div>
          )}
        </div>

        {selectedRoute() && (
          <>
            <h4>
              {selectedRoute()!.name} · 沿线站点（{routeStops().length}）
            </h4>
            <div
              class="route-list"
              style={{ 'max-height': '180px', margin: '8px 0 10px' }}
              onScroll={(e) => e.stopPropagation()}
            >
              <For each={routeStops()}>
                {(stop, i) => (
                  <div class="route-item" style={{ cursor: 'default' }}>
                    <span
                      class="dot"
                      style={{
                        width: '9px',
                        height: '9px',
                        background: stop.metro ? '#4363d8' : '#2a9d8f',
                        'border-radius': '50%',
                      }}
                    />
                    <span>
                      {i() + 1}. {stop.name}
                    </span>
                    {stop.tier === 'hub' && <span class="sub">换乘</span>}
                  </div>
                )}
              </For>
            </div>
            <p style={{ 'font-size': '12px', color: 'var(--text-muted)', 'line-height': 1.6 }}>
              步行接驳按 {state.caliber().walkSpeed} km/h × {state.caliber().walkMinutes} 分钟计算，
              吸引范围半径 <b>{catchmentRadiusM()} 米</b>。可在「图层与口径」页调整。
            </p>
          </>
        )}
      </div>

      <div class="map-wrap panel" style={{ padding: '0', overflow: 'hidden' }}>
        <TransitMap
          ref={(h) => {
            handle = h;
            queueMicrotask(() => {
              const [[x1, y1], [x2, y2]] = districtBounds(district());
              h.fitBounds([toLngLat(x1, y1), toLngLat(x2, y2)], 50);
            });
          }}
          model={model}
          sources={sources}
          initialView={{ zoom: 12, center: toLngLat(18000, 18000), bearing: 0, pitch: 0 }}
          onSelectRoute={setSelectedRoute}
        />
        <Legend />
      </div>
    </div>
  );
}
