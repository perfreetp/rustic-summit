// 地形高程导入导出：
//  导出：PNG 灰度高度图 + JSON 元数据（格网尺寸/间距/高程范围）
//  导入：PNG（红通道归一化映射回高程）或纯 JSON 高程数组
import * as THREE from 'three';
import { HeightField } from './terrain';
import { TERRAIN_DEFAULTS } from './defaults';

export interface TerrainMeta {
  nx: number;
  nz: number;
  cell: number;
  minHeight: number;
  maxHeight: number;
  seed: number;
}

export function exportHeightPng(terrain: HeightField): { blob: Blob; meta: TerrainMeta } {
  const { nx, nz, heights, minHeight, maxHeight } = terrain;
  const canvas = document.createElement('canvas');
  canvas.width = nx;
  canvas.height = nz;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(nx, nz);
  const range = Math.max(1e-6, maxHeight - minHeight);
  for (let i = 0; i < heights.length; i++) {
    const v = Math.round(((heights[i] - minHeight) / range) * 255);
    const o = i * 4;
    img.data[o] = v;
    img.data[o + 1] = v;
    img.data[o + 2] = v;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const blob = new Blob(
    [Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (c) => c.charCodeAt(0))],
    { type: 'image/png' },
  );
  return {
    blob,
    meta: {
      nx,
      nz,
      cell: terrain.cell,
      minHeight,
      maxHeight,
      seed: TERRAIN_DEFAULTS.seed,
    },
  };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function importHeightPng(file: File, cell: number): Promise<HeightField> {
  const url = URL.createObjectURL(file);
  try {
    const tex = await new THREE.TextureLoader().loadAsync(url);
    const img = tex.image as HTMLImageElement;
    const nx = img.naturalWidth;
    const nz = img.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = nx;
    canvas.height = nz;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, nx, nz).data;
    const heights = new Float32Array(nx * nz);
    for (let i = 0; i < nx * nz; i++) {
      // 归一化高程 0..1 -> 0..40m，导入后可继续按真实高程比例使用
      heights[i] = (data[i * 4] / 255) * 40;
    }
    tex.dispose();
    return HeightField.fromHeights(nx, nz, cell, heights);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function exportTerrainJson(terrain: HeightField): Blob {
  const payload = {
    nx: terrain.nx,
    nz: terrain.nz,
    cell: terrain.cell,
    heights: Array.from(terrain.heights),
  };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

export async function importTerrainJson(file: File): Promise<HeightField> {
  const text = await file.text();
  const data = JSON.parse(text);
  if (
    !Number.isInteger(data.nx) ||
    !Number.isInteger(data.nz) ||
    !Array.isArray(data.heights) ||
    data.heights.length !== data.nx * data.nz
  ) {
    throw new Error('高程 JSON 结构无效：需要 nx/nz/cell/heights 且长度匹配');
  }
  return HeightField.fromHeights(
    data.nx,
    data.nz,
    data.cell ?? TERRAIN_DEFAULTS.cell,
    Float32Array.from(data.heights),
  );
}
