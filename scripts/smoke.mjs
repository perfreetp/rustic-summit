// 数据生成冒烟测试运行器：用 esbuild 把 TS 转成 ESM 后在 Node 中执行
import { build } from 'esbuild';
import { writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const entry = `
globalThis.__CITY_TIMING = true;
const { generateCity } = await import('../src/lib/cityGen');
const { buildSourceData, buildCatchmentData } = await import('../src/lib/geoJson');
const { computeDistrictStats } = await import('../src/lib/stats');

const t0 = Date.now();
const model = generateCity();
const elapsed = Date.now() - t0;
const countBy = (arr, key) => arr.reduce((m, x) => ((m[x[key]] = (m[x[key]] || 0) + 1), m), {});

console.log('生成耗时(ms):', elapsed);
console.log('线路总数:', model.routes.length, countBy(model.routes, 'mode'));
console.log('线路分级:', countBy(model.routes, 'tier'));
console.log('站点总数:', model.stops.size, countBy([...model.stops.values()], 'tier'));
console.log('道路段:', model.roads.length, countBy(model.roads, 'cls'));
console.log('人口格网:', model.popCells.length);
console.log('人口合计:', model.popCells.reduce((a, c) => a + c.population, 0).toLocaleString());

const metro = model.routes.filter((r) => r.mode === 'metro');
console.log('地铁线路数:', metro.length, '异常短线路:', metro.filter((r) => r.stopIds.length < 5).length);

let dupCoords = 0;
const seen = new Set();
for (const s of model.stops.values()) {
  const k = Math.round(s.x) + ',' + Math.round(s.y);
  if (seen.has(k)) dupCoords++;
  seen.add(k);
}
console.log('完全重合站点数(应为0):', dupCoords);

const sources = buildSourceData(model);
console.log('数据源要素数:', Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, v.features.length])));

for (let d = 0; d < 9; d++) {
  const s = computeDistrictStats(model, d);
  console.log(s.name + ': 密度' + s.networkDensity + ' 站点' + s.stopCount + ' 枢纽' + s.hubCount +
    ' 站间距' + s.avgStopSpacing + 'm 覆盖率' + s.catchmentCoverage + '%');
}

const sample = metro[0];
const catchment = buildCatchmentData(sample, model, 375);
const ring = catchment.features[0].geometry.coordinates[0];
console.log('示例地铁', sample.name, '站数', sample.stopIds.length, '接驳圈面', catchment.features.length,
  '首环点数', ring.length, '闭合:', ring[0][0] === ring.at(-1)[0]);
`;

const outfile = join(__dirname, '.smoke-entry.mjs');
writeFileSync(outfile, entry);

try {
  const result = await build({
    entryPoints: [outfile],
    bundle: true,
    format: 'esm',
    platform: 'node',
    absWorkingDir: join(__dirname, '..'),
    write: false,
    logLevel: 'silent',
  });
  const bundled = join(__dirname, '.smoke-bundle.mjs');
  writeFileSync(bundled, result.outputFiles[0].text);
  await import(pathToFileURL(bundled).href);
} finally {
  rmSync(outfile, { force: true });
  rmSync(join(__dirname, '.smoke-bundle.mjs'), { force: true });
}
