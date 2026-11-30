import type { ScatterParams, Species } from './types';

export const DEFAULT_SPECIES: Species[] = [
  {
    id: 'spruce',
    name: '云杉',
    minH: 6,
    maxH: 12,
    bandWeight: [0.2, 0.6, 1.0, 0.8, 0.3],
    form: 'conifer',
    color: '#2f5d3a',
    enabled: true,
  },
  {
    id: 'pine',
    name: '马尾松',
    minH: 8,
    maxH: 16,
    bandWeight: [0.1, 0.4, 0.9, 1.0, 0.9],
    form: 'conifer',
    color: '#3e6b43',
    enabled: true,
  },
  {
    id: 'birch',
    name: '白桦',
    minH: 5,
    maxH: 10,
    bandWeight: [0.5, 0.9, 0.7, 0.3, 0.1],
    form: 'broadleaf',
    color: '#7fa650',
    enabled: true,
  },
  {
    id: 'willow',
    name: '旱柳',
    minH: 4,
    maxH: 8,
    bandWeight: [1.0, 0.6, 0.2, 0.05, 0],
    form: 'broadleaf',
    color: '#8fae5f',
    enabled: true,
  },
];

export const DEFAULT_PARAMS: ScatterParams = {
  seed: 20261201,
  slopeThreshold: 28,
  steepFactor: 0.15,
  // 棵 / 100㎡：谷底、坡脚最密，坡顶次之，坡腰、坡肩逐级降低
  bandBaseDensity: [9, 7.5, 5, 3.2, 2.2],
  maxTrees: 3500,
};

export const DEFAULT_BRUSH = {
  radius: 24,
  strength: 0.6,
  mode: 'dense' as const,
};

export const TERRAIN_DEFAULTS = {
  nx: 121,
  nz: 121,
  cell: 2,
  seed: 20261201,
  contourInterval: 4,
};
