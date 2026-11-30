import type {
  StyleSpecification,
  LayerSpecification,
  ExpressionSpecification,
  DataDrivenPropertyValueSpecification,
} from 'maplibre-gl';
import type { SourceData } from './geoJson';

export const FONT_STACK = 'Noto Sans Regular';

// 图层分组：与第三页的四个开关一一对应
export const LAYER_GROUPS = {
  metro: [
    'route-metro-casing',
    'route-metro',
    'route-label-metro',
    'stops-hub-circle',
    'stops-hub-label',
    'stops-metro-circle',
    'stops-metro-label',
  ],
  bus: [
    'route-backbone-casing',
    'route-backbone',
    'route-regular',
    'route-feeder',
    'route-label-backbone',
    'route-label-regular',
    'route-label-feeder',
    'stops-major-circle',
    'stops-major-label',
    'stops-ordinary-circle',
    'stops-ordinary-label',
  ],
  catchment: ['catchment-fill', 'catchment-line'],
  pop: ['pop-grid'],
} as const;

export type LayerGroupKey = keyof typeof LAYER_GROUPS;

const STOP_PAINT = {
  hub: { 'circle-radius': 7, 'circle-color': '#d7263d', 'circle-stroke-width': 2.5, 'circle-stroke-color': '#ffffff' },
  metro: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-width': 2, 'circle-stroke-color': '#1d3557' },
  major: { 'circle-radius': 3.5, 'circle-color': '#2a9d8f', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' },
  ordinary: { 'circle-radius': 2.4, 'circle-color': '#6c757d', 'circle-stroke-width': 0.8, 'circle-stroke-color': '#ffffff' },
} as const;

// 各层级露出的 zoom 阈值：全市总览只留骨干线与换乘枢纽
const ZOOM = {
  routeMetro: 8.4,
  routeBackbone: 10.4,
  routeRegular: 12,
  routeFeeder: 13.4,
  stopsHub: 8.4,
  stopsMetro: 10,
  stopsMajor: 11.4,
  stopsOrdinary: 13.4,
  labelHub: 9.2,
  labelMetro: 10.4,
  labelMajor: 12,
  labelOrdinary: 13.8,
} as const;

// 点标注的通用避让配置：viewport 对齐保证旋转时文字始终朝上，
// variable-anchor + 原生碰撞检测实现密集处自动让位、互不压字
const pointLabel = (source: string, minzoom: number, size: number, color: string): LayerSpecification => ({
  id: `${source}-label`,
  type: 'symbol',
  source,
  minzoom,
  layout: {
    'text-field': ['get', 'name'],
    'text-font': [FONT_STACK],
    'text-size': size,
    'text-anchor': 'top',
    'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
    'text-radial-offset': 0.6,
    'text-justify': 'auto',
    'text-rotation-alignment': 'viewport',
    'text-pitch-alignment': 'viewport',
    'text-allow-overlap': false,
    'icon-allow-overlap': false,
    'text-ignore-placement': false,
    'text-optional': true,
    'symbol-z-order': 'auto',
  },
  paint: {
    'text-color': color,
    'text-halo-color': '#ffffff',
    'text-halo-width': 1.4,
    'text-halo-blur': 0.4,
  },
});

const circleLayer = (
  id: string,
  source: string,
  minzoom: number,
  paint: Record<string, DataDrivenPropertyValueSpecification<number | string>>,
): LayerSpecification => ({
  id,
  type: 'circle',
  source,
  minzoom,
  paint,
});

const routeLine = (
  id: string,
  source: string,
  minzoom: number,
  width: ExpressionSpecification,
  opacity = 1,
): LayerSpecification => ({
  id,
  type: 'line',
  source,
  minzoom,
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: {
    'line-color': ['get', 'color'],
    'line-width': width,
    'line-opacity': opacity,
  },
});

const routeCasing = (
  id: string,
  source: string,
  minzoom: number,
  width: ExpressionSpecification,
): LayerSpecification => ({
  id,
  type: 'line',
  source,
  minzoom,
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: {
    'line-color': '#ffffff',
    'line-width': width,
    'line-opacity': 0.85,
  },
});

const routeLabelLayer = (tier: string, minzoom: number, size: number): LayerSpecification => ({
  id: `route-label-${tier}`,
  type: 'symbol',
  source: 'route-labels',
  minzoom,
  filter: ['==', ['get', 'tier'], tier],
  layout: {
    'symbol-placement': 'line',
    'symbol-spacing': 260,
    'text-field': ['get', 'name'],
    'text-font': [FONT_STACK],
    'text-size': size,
    'text-rotation-alignment': 'map',
    'text-pitch-alignment': 'map',
    'text-keep-upright': true,
    'text-allow-overlap': false,
    'text-ignore-placement': false,
    'text-optional': true,
  },
  paint: {
    'text-color': ['get', 'color'],
    'text-halo-color': '#ffffff',
    'text-halo-width': 1.6,
  },
});

export function createStyle(sources: SourceData, glyphsUrl: string): StyleSpecification {
  const geoSources = Object.fromEntries(
    Object.entries(sources).map(([id, data]) => [id, { type: 'geojson' as const, data }]),
  );

  const layers: LayerSpecification[] = [
    { id: 'background', type: 'background', paint: { 'background-color': '#f2f4f7' } },

    // 人口底图（默认隐藏，由开关控制）
    {
      id: 'pop-grid',
      type: 'fill',
      source: 'pop-grid',
      minzoom: 10,
      layout: { visibility: 'none' },
      paint: {
        'fill-color': [
          'interpolate',
          ['linear'],
          ['get', 'density'],
          1000,
          '#f7fcf5',
          8000,
          '#c7e9c0',
          16000,
          '#fec44f',
          26000,
          '#fc4e2a',
          36000,
          '#800026',
        ] satisfies ExpressionSpecification,
        'fill-opacity': 0.5,
      },
    },

    // 道路三级底图
    {
      id: 'roads-local',
      type: 'line',
      source: 'roads-local',
      minzoom: 13,
      paint: { 'line-color': '#ffffff', 'line-width': 1.2 },
    },
    {
      id: 'roads-secondary',
      type: 'line',
      source: 'roads-secondary',
      minzoom: 10.5,
      paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10.5, 1.5, 16, 4] },
    },
    {
      id: 'roads-arterial-casing',
      type: 'line',
      source: 'roads-arterial',
      minzoom: 8.5,
      paint: { 'line-color': '#d9dee5', 'line-width': ['interpolate', ['linear'], ['zoom'], 8.5, 2, 16, 9] },
    },
    {
      id: 'roads-arterial',
      type: 'line',
      source: 'roads-arterial',
      minzoom: 8.5,
      paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8.5, 1.2, 16, 6] },
    },

    // 步行接驳圈（默认隐藏）
    {
      id: 'catchment-fill',
      type: 'fill',
      source: 'catchment',
      layout: { visibility: 'none' },
      paint: { 'fill-color': '#00b4d8', 'fill-opacity': 0.16 },
    },
    {
      id: 'catchment-line',
      type: 'line',
      source: 'catchment',
      layout: { visibility: 'none' },
      paint: { 'line-color': '#0077b6', 'line-width': 1.4, 'line-dasharray': [2, 1.5] },
    },

    // 线路：地铁（白描边 + 彩色主线）、骨干、常规、支线
    routeCasing('route-metro-casing', 'routes-metro', ZOOM.routeMetro, [
      'interpolate',
      ['linear'],
      ['zoom'],
      8.5,
      3.4,
      14,
      7,
    ]),
    routeLine('route-metro', 'routes-metro', ZOOM.routeMetro, [
      'interpolate',
      ['linear'],
      ['zoom'],
      8.5,
      2.2,
      14,
      5,
    ]),
    routeCasing('route-backbone-casing', 'routes-backbone', ZOOM.routeBackbone, [
      'interpolate',
      ['linear'],
      ['zoom'],
      10.5,
      2.6,
      15,
      5,
    ]),
    routeLine('route-backbone', 'routes-backbone', ZOOM.routeBackbone, [
      'interpolate',
      ['linear'],
      ['zoom'],
      10.5,
      1.8,
      15,
      3.6,
    ]),
    routeLine(
      'route-regular',
      'routes-regular',
      ZOOM.routeRegular,
      ['interpolate', ['linear'], ['zoom'], 12, 1, 15, 2.4],
      0.9,
    ),
    routeLine(
      'route-feeder',
      'routes-feeder',
      ZOOM.routeFeeder,
      ['interpolate', ['linear'], ['zoom'], 13.5, 0.8, 16, 2],
      0.85,
    ),

    // 线路名随线走向
    routeLabelLayer('metro', 9.6, 12),
    routeLabelLayer('backbone', 11.8, 11),
    routeLabelLayer('regular', 13.2, 10),
    routeLabelLayer('feeder', 14, 10),

    // 站点四层：枢纽 → 地铁 → 骨干大站 → 普通站
    circleLayer('stops-hub-circle', 'stops-hub', ZOOM.stopsHub, STOP_PAINT.hub),
    circleLayer('stops-metro-circle', 'stops-metro', ZOOM.stopsMetro, STOP_PAINT.metro),
    circleLayer('stops-major-circle', 'stops-major', ZOOM.stopsMajor, STOP_PAINT.major),
    circleLayer('stops-ordinary-circle', 'stops-ordinary', ZOOM.stopsOrdinary, STOP_PAINT.ordinary),

    pointLabel('stops-hub', ZOOM.labelHub, 13, '#9d0208'),
    pointLabel('stops-metro', ZOOM.labelMetro, 11.5, '#1d3557'),
    pointLabel('stops-major', ZOOM.labelMajor, 10.5, '#1b4332'),
    pointLabel('stops-ordinary', ZOOM.labelOrdinary, 10, '#495057'),

    // 高亮线路（选中后）
    {
      id: 'highlight-route-casing',
      type: 'line',
      source: 'highlight-route',
      paint: { 'line-color': '#03071e', 'line-width': 9, 'line-opacity': 0.35, 'line-blur': 4 },
    },
    {
      id: 'highlight-route',
      type: 'line',
      source: 'highlight-route',
      paint: { 'line-color': '#ffd60a', 'line-width': 5, 'line-gap-width': 2 },
    },
    {
      id: 'highlight-stops',
      type: 'circle',
      source: 'highlight-stops',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 6, 16, 10],
        'circle-color': '#ffd60a',
        'circle-stroke-width': 2,
        'circle-stroke-color': '#03071e',
      },
    },

    // 片区名（低 zoom 显示，放大后淡出）
    {
      id: 'district-labels',
      type: 'symbol',
      source: 'district-labels',
      minzoom: 8.6,
      maxzoom: 11.5,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [FONT_STACK],
        'text-size': 22,
        'text-rotation-alignment': 'viewport',
        'text-allow-overlap': false,
        'text-optional': true,
      },
      paint: { 'text-color': '#33415c', 'text-halo-color': 'rgba(255,255,255,0.9)', 'text-halo-width': 2 },
    },
  ];

  return {
    version: 8,
    glyphs: glyphsUrl,
    sources: geoSources,
    layers,
  };
}
