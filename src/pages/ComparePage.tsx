import { createMemo, createSignal, For } from 'solid-js';
import { useCity } from '../context/CityContext';
import TransitMap, { type MapViewState, type TransitMapHandle } from '../components/TransitMap';
import { districtBounds, toLngLat } from '../lib/geo';
import { setCompareSide, state } from '../store/state';
import { computeDistrictStats, type DistrictStats } from '../lib/stats';

interface External {
  token: number;
  view: MapViewState;
}

function ComparePane(props: {
  side: 'left' | 'right';
  district: number;
  external: External | null;
  onSync: (v: MapViewState) => void;
  onSelectStop: (stopId: string) => void;
  singleCatchmentStopId: string | null;
  register: (h: TransitMapHandle) => void;
}) {
  const { model, sources } = useCity();
  const stats = createMemo(() => computeDistrictStats(model, props.district));

  const initialView = (): MapViewState => {
    const [[x1, y1], [x2, y2]] = districtBounds(props.district);
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    return { zoom: 12.2, center: toLngLat(cx, cy), bearing: 0, pitch: 0 };
  };

  return (
    <div class="compare-pane">
      <div class="pane-head">
        <select
          value={props.district}
          onChange={(e) => setCompareSide(props.side, +e.currentTarget.value)}
        >
          <For each={model.districtNames}>
            {(name, i) => (
              <option value={i()} selected={i() === props.district}>
                {props.side === 'left' ? '左' : '右'}：{name}
              </option>
            )}
          </For>
        </select>
      </div>
      <div class="map-wrap panel" style={{ padding: 0, overflow: 'hidden' }}>
        <TransitMap
          ref={props.register}
          model={model}
          sources={sources}
          initialView={initialView()}
          externalView={props.external}
          onSync={props.onSync}
          onSelectStop={props.onSelectStop}
          singleCatchmentStopId={props.singleCatchmentStopId}
          showCatchmentForRoute={false}
        />
      </div>
      <div class="panel" style={{ padding: '10px 12px' }}>
        <div style={{ display: 'flex', gap: '14px', 'flex-wrap': 'wrap', 'font-size': '12px' }}>
          <span>
            密度 <b>{stats().networkDensity}</b> km/km²
          </span>
          <span>
            站点 <b>{stats().stopCount}</b> 个
          </span>
          <span>
            覆盖率 <b>{stats().catchmentCoverage}%</b>
          </span>
          <span>
            站间距 <b>{stats().avgStopSpacing}</b> m
          </span>
        </div>
      </div>
    </div>
  );
}

interface MetricRow {
  label: string;
  get: (s: DistrictStats) => number;
  unit: string;
  higherBetter: boolean;
  digits: number;
}

const METRICS: MetricRow[] = [
  { label: '线网密度', get: (s) => s.networkDensity, unit: 'km/km²', higherBetter: true, digits: 2 },
  { label: '站点密度', get: (s) => s.stopDensity, unit: '个/km²', higherBetter: true, digits: 2 },
  { label: '站点总数', get: (s) => s.stopCount, unit: '个', higherBetter: true, digits: 0 },
  { label: '换乘枢纽', get: (s) => s.hubCount, unit: '个', higherBetter: true, digits: 0 },
  { label: '地铁站点', get: (s) => s.metroStopCount, unit: '个', higherBetter: true, digits: 0 },
  { label: '公交线路', get: (s) => s.busRouteCount, unit: '条', higherBetter: true, digits: 0 },
  { label: '平均站间距', get: (s) => s.avgStopSpacing, unit: 'm', higherBetter: false, digits: 0 },
  { label: '接驳覆盖率(人口)', get: (s) => s.catchmentCoverage, unit: '%', higherBetter: true, digits: 1 },
  { label: '接驳覆盖率(面积)', get: (s) => s.areaCoverage, unit: '%', higherBetter: true, digits: 1 },
  { label: '接驳覆盖人口', get: (s) => s.catchmentPopulation, unit: '人', higherBetter: true, digits: 0 },
  { label: '片区人口', get: (s) => s.population, unit: '人', higherBetter: false, digits: 0 },
];

export default function ComparePage() {
  const { model } = useCity();
  const [leftExternal, setLeftExternal] = createSignal<External | null>(null);
  const [rightExternal, setRightExternal] = createSignal<External | null>(null);
  const [linkedStop, setLinkedStop] = createSignal<{ id: string; name: string } | null>(null);
  let leftHandle: TransitMapHandle | undefined;
  let rightHandle: TransitMapHandle | undefined;
  let tokenSeq = 0;

  const leftStats = createMemo(() => computeDistrictStats(model, state.compareLeft()));
  const rightStats = createMemo(() => computeDistrictStats(model, state.compareRight()));

  // 左图移动 → 右图同步；右图移动 → 左图同步
  const onLeftSync = (view: MapViewState) => setRightExternal({ token: ++tokenSeq, view });
  const onRightSync = (view: MapViewState) => setLeftExternal({ token: ++tokenSeq, view });

  // 左图点站点 → 右图同步定位到同名/最近站点，并显示该站接驳圈
  const onLeftSelectStop = (stopId: string) => {
    const stop = model.stops.get(stopId);
    if (!stop) return;
    // 在右侧片区找最近站
    let best: { id: string; d: number } | null = null;
    for (const s of model.stops.values()) {
      if (s.district !== state.compareRight()) continue;
      const d = Math.hypot(s.x - stop.x, s.y - stop.y);
      if (!best || d < best.d) best = { id: s.id, d };
    }
    const target = best ? model.stops.get(best.id)! : stop;
    setLinkedStop({ id: target.id, name: target.name });
    rightHandle?.flyTo({ zoom: 14, center: toLngLat(target.x, target.y) });
  };
  const onRightSelectStop = (stopId: string) => {
    const stop = model.stops.get(stopId);
    if (!stop) return;
    let best: { id: string; d: number } | null = null;
    for (const s of model.stops.values()) {
      if (s.district !== state.compareLeft()) continue;
      const d = Math.hypot(s.x - stop.x, s.y - stop.y);
      if (!best || d < best.d) best = { id: s.id, d };
    }
    const target = best ? model.stops.get(best.id)! : stop;
    setLinkedStop({ id: target.id, name: target.name });
    leftHandle?.flyTo({ zoom: 14, center: toLngLat(target.x, target.y) });
  };

  const winSide = (row: MetricRow): 'left' | 'right' | 'tie' => {
    const l = row.get(leftStats());
    const r = row.get(rightStats());
    if (l === r) return 'tie';
    const leftWins = l > r;
    return leftWins === row.higherBetter ? 'left' : 'right';
  };

  const fmt = (v: number, digits: number) =>
    digits === 0 ? v.toLocaleString() : v.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });

  return (
    <div class="page-row" style={{ 'flex-direction': 'column' }}>
      <div class="compare-grid">
        <ComparePane
          side="left"
          district={state.compareLeft()}
          external={leftExternal()}
          onSync={onLeftSync}
          onSelectStop={onLeftSelectStop}
          singleCatchmentStopId={linkedStop()?.id ?? null}
          register={(h) => (leftHandle = h)}
        />
        <ComparePane
          side="right"
          district={state.compareRight()}
          external={rightExternal()}
          onSync={onRightSync}
          onSelectStop={onRightSelectStop}
          singleCatchmentStopId={linkedStop()?.id ?? null}
          register={(h) => (rightHandle = h)}
        />
      </div>

      <div class="panel" style={{ padding: '12px 14px', 'max-height': '38%', overflow: 'auto' }}>
        <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', margin: '0 0 8px' }}>
          <h4 style={{ margin: 0 }}>线网密度与站点覆盖对比</h4>
          <span style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
            绿色单元格为该指标较优片区；点击左图任意站点，右图自动定位最近站点并显示步行接驳圈
          </span>
          {linkedStop() && (
            <button class="btn" style={{ padding: '4px 10px', 'font-size': '12px' }} onClick={() => setLinkedStop(null)}>
              清除联动站点（{linkedStop()!.name}）
            </button>
          )}
        </div>
        <table class="compare-table">
          <thead>
            <tr>
              <th style={{ width: '160px' }}>指标</th>
              <th>{leftStats().name}（左）</th>
              <th>{rightStats().name}（右）</th>
              <th>差距</th>
            </tr>
          </thead>
          <tbody>
            <For each={METRICS}>
              {(row) => {
                const l = row.get(leftStats());
                const r = row.get(rightStats());
                const diff = l - r;
                const win = winSide(row);
                return (
                  <tr>
                    <td>{row.label}</td>
                    <td classList={{ win: win === 'left' }}>
                      {fmt(l, row.digits)} <span style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>{row.unit}</span>
                    </td>
                    <td classList={{ win: win === 'right' }}>
                      {fmt(r, row.digits)} <span style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>{row.unit}</span>
                    </td>
                    <td>
                      {diff === 0
                        ? '持平'
                        : `${diff > 0 ? '+' : ''}${fmt(diff, row.digits)} ${row.unit}`}
                    </td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </div>
    </div>
  );
}
