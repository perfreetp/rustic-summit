import { onCleanup, onMount, createEffect, mergeProps } from 'solid-js';
import maplibregl, {
  type Map as MlMap,
  type MapMouseEvent,
  type MapGeoJSONFeature,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { CityModel, RouteLine } from '../lib/types';
import { buildCatchmentData, buildHighlightData, buildSingleCatchment, emptyFc, type SourceData } from '../lib/geoJson';
import { createStyle, LAYER_GROUPS, type LayerGroupKey } from '../lib/mapStyle';
import { catchmentRadiusM, selectRoute, state } from '../store/state';

const GLYPHS_URL = '/fonts/{fontstack}/{range}.pbf';

export interface MapViewState {
  zoom: number;
  center: [number, number];
  bearing: number;
  pitch: number;
}

export interface TransitMapHandle {
  flyTo: (view: Partial<MapViewState>) => void;
  jumpTo: (view: Partial<MapViewState>) => void;
  getView: () => MapViewState | null;
  fitBounds: (bounds: [[number, number], [number, number]], padding?: number) => void;
  resize: () => void;
}

export interface TransitMapProps {
  model: CityModel;
  sources: SourceData;
  initialView: MapViewState;
  maxBounds?: [[number, number], [number, number]];
  // 外部下发的视图（对比页联动）；token 变化时读取 view 并 jumpTo
  externalView?: { token: number; view: MapViewState } | null;
  onViewChange?: (view: MapViewState) => void;
  onSync?: (view: MapViewState) => void;
  onSelectRoute?: (route: RouteLine | null) => void;
  onSelectStop?: (stopId: string) => void;
  enableSelection?: boolean;
  showCatchmentForRoute?: boolean;
  singleCatchmentStopId?: string | null;
  id?: string;
  ref?: (handle: TransitMapHandle) => void;
}

const CLICKABLE_ROUTE_LAYERS = ['route-metro', 'route-backbone', 'route-regular', 'route-feeder'];
const CLICKABLE_STOP_LAYERS = [
  'stops-hub-circle',
  'stops-metro-circle',
  'stops-major-circle',
  'stops-ordinary-circle',
  'highlight-stops',
];

export default function TransitMap(raw: TransitMapProps) {
  const props = mergeProps(
    {
      enableSelection: true,
      showCatchmentForRoute: true,
      singleCatchmentStopId: null,
      externalView: null,
      id: `map-${Math.round(performance.now())}`,
    },
    raw,
  );

  let container: HTMLDivElement | undefined;
  let map: MlMap | undefined;
  let popup: maplibregl.Popup | undefined;
  let suppressSync = false;
  let lastExternalToken = -1;
  const handle: TransitMapHandle = {
    flyTo(view) {
      if (!map) return;
      suppressSync = true;
      map.easeTo({ ...view, duration: 700 });
      setTimeout(() => (suppressSync = false), 760);
    },
    jumpTo(view) {
      if (!map) return;
      suppressSync = true;
      map.jumpTo(view);
      suppressSync = false;
    },
    getView() {
      return map ? currentView() : null;
    },
    fitBounds(bounds, padding = 40) {
      if (!map) return;
      suppressSync = true;
      map.fitBounds(bounds, { padding, duration: 700 });
      setTimeout(() => (suppressSync = false), 760);
    },
    resize() {
      map?.resize();
    },
  };

  const applyGroupVisibility = (key: LayerGroupKey, visible: boolean) => {
    if (!map) return;
    for (const id of LAYER_GROUPS[key]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
    }
  };

  const applyAllGroups = () => {
    const l = state.layers();
    applyGroupVisibility('metro', l.metro);
    applyGroupVisibility('bus', l.bus);
    applyGroupVisibility('catchment', l.catchment);
    applyGroupVisibility('pop', l.pop);
  };

  const applyLabelSwitches = () => {
    if (!map) return;
    const c = state.caliber();
    ['route-label-metro', 'route-label-backbone', 'route-label-regular', 'route-label-feeder'].forEach((id) => {
      if (map!.getLayer(id)) map!.setLayoutProperty(id, 'visibility', c.showRouteLabels ? 'visible' : 'none');
    });
    ['stops-hub-label', 'stops-metro-label', 'stops-major-label', 'stops-ordinary-label'].forEach((id) => {
      if (map!.getLayer(id)) map!.setLayoutProperty(id, 'visibility', c.showStopLabels ? 'visible' : 'none');
    });
  };

  const refreshCatchment = () => {
    if (!map?.getSource('catchment')) return;
    const src = map.getSource('catchment') as maplibregl.GeoJSONSource;
    const radius = catchmentRadiusM();

    const singleId = props.singleCatchmentStopId;
    if (singleId) {
      const stop = props.model.stops.get(singleId);
      src.setData(stop ? buildSingleCatchment(stop, radius) : emptyFc());
      return;
    }
    if (!props.showCatchmentForRoute || !state.layers().catchment) {
      src.setData(emptyFc());
      return;
    }
    const id = state.selectedRouteId();
    const route = id ? props.model.routes.find((r) => r.id === id) : undefined;
    src.setData(route ? buildCatchmentData(route, props.model, radius) : emptyFc());
  };

  const refreshHighlight = () => {
    if (!map?.getSource('highlight-route')) return;
    const id = state.selectedRouteId();
    const route = id ? props.model.routes.find((r) => r.id === id) : undefined;
    if (route) {
      const { line, stops } = buildHighlightData(route, props.model);
      (map.getSource('highlight-route') as maplibregl.GeoJSONSource).setData(line);
      (map.getSource('highlight-stops') as maplibregl.GeoJSONSource).setData(stops);
      props.onSelectRoute?.(route);
    } else {
      (map.getSource('highlight-route') as maplibregl.GeoJSONSource).setData(emptyFc());
      (map.getSource('highlight-stops') as maplibregl.GeoJSONSource).setData(emptyFc());
      props.onSelectRoute?.(null);
    }
    refreshCatchment();
  };

  function currentView(): MapViewState {
    return {
      zoom: map!.getZoom(),
      center: [map!.getCenter().lng, map!.getCenter().lat],
      bearing: map!.getBearing(),
      pitch: map!.getPitch(),
    };
  }

  onMount(() => {
    map = new maplibregl.Map({
      container: container!,
      style: createStyle(props.sources, GLYPHS_URL),
      center: props.initialView.center,
      zoom: props.initialView.zoom,
      bearing: props.initialView.bearing,
      pitch: props.initialView.pitch,
      maxBounds: props.maxBounds,
      attributionControl: false,
      fadeDuration: 0,
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-left');

    map.on('load', () => {
      applyAllGroups();
      applyLabelSwitches();
      refreshHighlight();
      // 开发环境暴露地图实例，便于自动化渲染验证；生产构建不挂载
      if (import.meta.env.DEV) {
        (window as unknown as { __transitMap?: MlMap }).__transitMap = map;
      }
    });

    const onRouteClick = (e: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      if (!props.enableSelection || !e.features?.length) return;
      const routeId = e.features[0].properties?.routeId as string;
      if (props.model.routes.some((r) => r.id === routeId)) selectRoute(routeId);
    };
    const onStopClick = (e: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      if (!e.features?.length) return;
      const stopId = e.features[0].properties?.stopId as string;
      props.onSelectStop?.(stopId);
    };

    CLICKABLE_ROUTE_LAYERS.forEach((id) => {
      if (map!.getLayer(id)) map!.on('click', id, onRouteClick);
    });
    CLICKABLE_STOP_LAYERS.forEach((id) => {
      if (map!.getLayer(id)) map!.on('click', id, onStopClick);
    });

    const onMouseMove = (e: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const f = e.features?.[0];
      if (!f || !map) return;
      const p = f.properties ?? {};
      if (!p.name) return;
      const html = `<div style="font-size:12px;line-height:1.5"><b>${p.name}</b>${
        p.routeCount ? `<br/>途经线路 ${p.routeCount} 条` : ''
      }${p.lengthKm ? `<br/>全长 ${p.lengthKm} km` : ''}</div>`;
      if (!popup) popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: '240px' });
      popup.setHTML(html).setLngLat(e.lngLat).addTo(map);
    };
    const onMouseLeave = () => popup?.remove();
    [...CLICKABLE_ROUTE_LAYERS, ...CLICKABLE_STOP_LAYERS].forEach((id) => {
      if (map!.getLayer(id)) {
        map!.on('mousemove', id, onMouseMove);
        map!.on('mouseleave', id, onMouseLeave);
      }
    });

    map.on('moveend', () => {
      if (!map) return;
      const view = currentView();
      props.onViewChange?.(view);
      if (!suppressSync) props.onSync?.(view);
    });
    map.on('idle', () => props.onViewChange?.(currentView()));
  });

  // 外部视图联动（对比页另一侧移动）
  createEffect(() => {
    const ext = props.externalView;
    if (!ext || ext.token === lastExternalToken) return;
    lastExternalToken = ext.token;
    handle.jumpTo(ext.view);
  });

  createEffect(() => {
    state.layers();
    applyAllGroups();
    refreshCatchment();
  });
  createEffect(() => {
    state.caliber();
    applyLabelSwitches();
    refreshCatchment();
  });
  createEffect(() => {
    state.selectedRouteId();
    refreshHighlight();
  });
  createEffect(() => {
    props.singleCatchmentStopId;
    refreshCatchment();
  });

  onCleanup(() => {
    popup?.remove();
    map?.remove();
    map = undefined;
  });

  // ref 回调把命令式句柄交给父组件
  props.ref?.(handle);

  return (
    <div
      ref={container}
      id={props.id}
      class="transit-map"
      style={{ width: '100%', height: '100%', 'min-height': '320px' }}
    />
  );
}
