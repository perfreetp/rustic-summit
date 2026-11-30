export type StopTier = 'hub' | 'metro' | 'major' | 'ordinary';
export type RouteMode = 'metro' | 'bus';
export type RouteTier = 'metro' | 'backbone' | 'regular' | 'feeder';

export interface Stop {
  id: string;
  name: string;
  x: number;
  y: number;
  tier: StopTier;
  metro: boolean;
  district: number;
  routeIds: Set<string>;
}

export interface RouteLine {
  id: string;
  name: string;
  mode: RouteMode;
  tier: RouteTier;
  color: string;
  path: [number, number][];
  stopIds: string[];
  lengthKm: number;
  districts: number[];
}

export interface RoadFeature {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cls: 'arterial' | 'secondary' | 'local';
  name: string;
}

export interface PopCell {
  id: number;
  x: number;
  y: number;
  size: number;
  population: number;
  density: number; // 人/km²
  district: number;
}

export interface CityModel {
  routes: RouteLine[];
  stops: Map<string, Stop>;
  roads: RoadFeature[];
  popCells: PopCell[];
  districtNames: string[];
}
