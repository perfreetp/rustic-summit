// 交付导出：带植被密度分层的场景数据 + 每镜密度参数 + 实例表，可选 GLB
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { ScatterEngine } from './scatter';
import type { CameraShot, ExportPayload } from './types';

export function buildExport(
  engine: ScatterEngine,
  contourInterval: number,
  shots: CameraShot[],
): ExportPayload {
  const t = engine.terrain;
  const trees = engine.trees.map((tr) => {
    const sp = engine.species.find((s) => s.id === tr.speciesId);
    const ci = t.idx(tr.ix, tr.iz);
    return {
      speciesId: tr.speciesId,
      x: round(tr.x),
      y: round(tr.y),
      z: round(tr.z),
      height: round(sp ? sp.minH + tr.heightT * (sp.maxH - sp.minH) : 6),
      yaw: round(tr.yaw),
      band: t.band[ci],
      slopeDeg: round(t.slopeDeg[ci]),
    };
  });

  const paintMap: Record<string, { value: number; strength: number }> = {};
  engine.paintMap.forEach((v, k) => {
    paintMap[String(k)] = { value: v.value, strength: round(v.strength) };
  });

  return {
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    terrain: {
      width: t.width,
      depth: t.depth,
      nx: t.nx,
      nz: t.nz,
      cell: t.cell,
      heights: Array.from(t.heights).map(round),
      contourInterval,
    },
    scatter: { ...engine.params, bandBaseDensity: [...engine.params.bandBaseDensity] },
    paintMap,
    species: engine.species,
    shots: shots.map((shot) => ({
      name: shot.name,
      camera: shot,
      // 每镜快照一份当前密度参数，关卡美术按镜调密度时互不干扰
      densityParams: {
        slopeThreshold: engine.params.slopeThreshold,
        steepFactor: engine.params.steepFactor,
        bandBaseDensity: [...engine.params.bandBaseDensity],
      },
      treeCount: engine.trees.length,
    })),
    trees,
  };
}

/** 实例 CSV：关卡美术可直接按坐标/树种/树高摆到场景 */
export function buildInstancesCsv(engine: ScatterEngine): string {
  const t = engine.terrain;
  const header = 'id,species,x,y,z,height,yaw,band,slopeDeg';
  const lines = engine.trees.map((tr) => {
    const sp = engine.species.find((s) => s.id === tr.speciesId);
    const ci = t.idx(tr.ix, tr.iz);
    const h = sp ? sp.minH + tr.heightT * (sp.maxH - sp.minH) : 6;
    return [
      tr.id,
      sp?.name ?? tr.speciesId,
      round(tr.x),
      round(tr.y),
      round(tr.z),
      round(h),
      round(tr.yaw),
      t.band[ci],
      round(t.slopeDeg[ci]),
    ].join(',');
  });
  return [header, ...lines].join('\n');
}

export async function exportGlb(input: THREE.Object3D): Promise<Blob> {
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(input, { binary: true });
  return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
