// 引擎核心保证的可运行验证
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
mkdirSync('.tmp-test', { recursive: true });

// 用 esbuild 把 TS 库转成 ESM JS
const esbuild = await import('esbuild');
await esbuild.build({
  entryPoints: ['src/lib/index-test-entry.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: '.tmp-test/bundle.mjs',
  logLevel: 'silent',
});

const mod = await import(pathToFileURL(resolve(root, '.tmp-test/bundle.mjs')).href);
const results = mod.runAssertions();
let pass = 0;
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '  -> ' + r.detail}`);
  if (r.ok) pass++;
}
console.log(`\n${pass}/${results.length} assertions passed`);
process.exit(pass === results.length ? 0 : 1);
