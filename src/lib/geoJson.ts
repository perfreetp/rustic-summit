import { CITY_SIZE, circlePolygon, districtBounds, toLngLat } from './geo';
import type { CityModel, RouteLine, Stop } from './types';

export type SourceData = Record<string, GeoJSON.FeatureCollection>;

type Props = Record<string, string | number | boolean>;

function pointFeature(stop: Stop): GeoJSON.Feature {
  const [lng, lat] = toLngLat(stop.x, stop.y);
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: {
      stopId: stop.id,
      name: stop.name,
      tier: stop.tier,
      metro: stop.metro,
      district: stop.district,
      routeCount: stop.routeIds.size,
    } satisfies Props,
  };
}

function lineFeature(route: RouteLine): GeoJSON.Feature {
  return {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: route.path.map(([x, y]) => toLngLat(x, y)),
    },
    properties: {
      routeId: route.id,
      name: route.name,
      mode: route.mode,
      tier: route.tier,
      color: route.color,
      lengthKm: Math.round(route.lengthKm * 10) / 10,
    } satisfies Props,
  };
}

function fc(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features };
}

// 静态数据源：按要素层级拆分，地图侧用 minzoom 实现缩放抽稀
export function buildSourceData(model: CityModel): SourceData {
  const data: SourceData = {};

  // 道路分三级
  (['arterial', 'secondary', 'local'] as const).forEach((cls) => {
    data[`roads-${cls}`] = fc(
      model.roads
        .filter((r) => r.cls === cls)
        .map((r) => ({
          type: 'Feature' as const,
          geometry: {
            type: 'LineString' as const,
            coordinates: [toLngLat(r.x1, r.y1), toLngLat(r.x2, r.y2)],
          },
          properties: { name: r.name, cls },
        })),
    );
  });

  // 人口格网面
  data['pop-grid'] = fc(
    model.popCells.map((c) => {
      const half = c.size / 2;
      const ring = [
        toLngLat(c.x - half, c.y - half),
        toLngLat(c.x + half, c.y - half),
        toLngLat(c.x + half, c.y + half),
        toLngLat(c.x - half, c.y + half),
        toLngLat(c.x - half, c.y - half),
      ];
      return {
        type: 'Feature' as const,
        geometry: { type: 'Polygon' as const, coordinates: [ring] },
        properties: {
          density: c.density,
          population: c.population,
          district: c.district,
        },
      };
    }),
  );

  // 线路分四层：地铁 / 骨干 / 常规 / 支线
  (['metro', 'backbone', 'regular', 'feeder'] as const).forEach((tier) => {
    data[`routes-${tier}`] = fc(model.routes.filter((r) => r.tier === tier).map(lineFeature));
  });

  // 线路标注源（与线路同几何，走 symbol-placement: line）
  data['route-labels'] = fc(model.routes.map(lineFeature));

  // 站点分四层：换乘枢纽 / 地铁一般站 / 骨干大站 / 普通站
  (['hub', 'metro', 'major', 'ordinary'] as const).forEach((tier) => {
    data[`stops-${tier}`] = fc(
      [...model.stops.values()].filter((s) => s.tier === tier).map(pointFeature),
    );
  });

  // 区级标注（九片区中心点）
  data['district-labels'] = fc(
    model.districtNames.map((name, i) => {
      const [[x1, y1], [x2, y2]] = districtBounds(i);
      return {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: toLngLat((x1 + x2) / 2, (y1 + y2) / 2) },
        properties: { name, district: i },
      };
    }),
  );

  // 高亮与接驳圈的空源（运行期 setData）
  data['highlight-route'] = fc([]);
  data['highlight-stops'] = fc([]);
  data['catchment'] = fc([]);

  return data;
}

export function buildHighlightData(route: RouteLine, model: CityModel) {
  const line = fc([lineFeature(route)]);
  const stops = fc(
    route.stopIds
      .map((id) => model.stops.get(id))
      .filter((s): s is Stop => !!s)
      .map(pointFeature),
  );
  return { line, stops };
}

// 步行接驳圈：以沿线站点为圆心的圆面，半径由口径设置决定
export function buildCatchmentData(
  route: RouteLine,
  model: CityModel,
  radiusM: number,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  const seen = new Set<string>();
  route.stopIds.forEach((sid) => {
    if (seen.has(sid)) return;
    seen.add(sid);
    const stop = model.stops.get(sid);
    if (!stop) return;
    features.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [circlePolygon(stop.x, stop.y, radiusM)] },
      properties: { stopId: stop.id, name: stop.name, radius: radiusM },
    });
  });
  return fc(features);
}

// 单个站点接驳圈（对比页点击联动时用）
export function buildSingleCatchment(stop: Stop, radiusM: number): GeoJSON.FeatureCollection {
  return fc([
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [circlePolygon(stop.x, stop.y, radiusM)] },
      properties: { stopId: stop.id, name: stop.name, radius: radiusM },
    },
  ]);
}

export function emptyFc(): GeoJSON.FeatureCollection {
  return fc([]);
}

export { CITY_SIZE };
