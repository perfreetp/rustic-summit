// 构建前预取 MapLibre 字形 PBF（仅下载项目实际用到的 Unicode 256 码位分片）。
// 数据源：maplibre/demotiles 官方演示仓库的 Noto Sans Regular（覆盖 CJK 全码位），
// 经 jsDelivr CDN 拉取；失败回退 GitHub raw。全部失败时仅告警，地图仍可运行（标注会缺字形）。
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FONT_DIR = join(ROOT, 'public', 'fonts', 'Noto Sans Regular');
const ENCODED = 'Noto%20Sans%20Regular';
const HOSTS = [
  (range) => `https://cdn.jsdelivr.net/gh/maplibre/demotiles@gh-pages/font/${ENCODED}/${range}.pbf`,
  (range) => `https://raw.githubusercontent.com/maplibre/demotiles/gh-pages/font/${ENCODED}/${range}.pbf`,
  (range) => `https://fastly.jsdelivr.net/gh/maplibre/demotiles@gh-pages/font/${ENCODED}/${range}.pbf`,
];

function collectChars() {
  const chars = new Set();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['node_modules', 'dist', '.git', 'fonts'].includes(entry.name)) continue;
        walk(full);
      } else if (/\.(ts|tsx|mjs|json|html)$/.test(entry.name)) {
        const text = readFileSync(full, 'utf8');
        for (const ch of text) {
          const cp = ch.codePointAt(0);
          if (cp > 0x2e7f) chars.add(cp); // CJK 部首及以后
        }
      }
    }
  };
  walk(join(ROOT, 'src'));
  return chars;
}

async function tryFetch(range) {
  for (const host of HOSTS) {
    const url = host(range);
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 0) return buf;
      }
    } catch {
      // 尝试下一个镜像
    }
  }
  return null;
}

async function main() {
  mkdirSync(FONT_DIR, { recursive: true });
  const chars = collectChars();
  const ranges = new Set();
  for (const cp of chars) ranges.add(Math.floor(cp / 256) * 256);
  // 基础拉丁、数字、常用标点、全角符号、CJK 符号分片始终带上
  [0x0000, 0x2000, 0x3000, 0xff00].forEach((r) => ranges.add(r));

  let ok = 0;
  let fail = 0;
  const sorted = [...ranges].sort((a, b) => a - b);
  for (const start of sorted) {
    const range = `${start}-${start + 255}`;
    const out = join(FONT_DIR, `${range}.pbf`);
    if (existsSync(out)) {
      ok++;
      continue;
    }
    const buf = await tryFetch(range);
    if (buf) {
      writeFileSync(out, buf);
      ok++;
      console.log(`  glyph ${range}  (${buf.length} B)`);
    } else {
      fail++;
      console.warn(`  ! glyph ${range} 下载失败`);
    }
  }
  console.log(`字形分片完成：${ok} 个成功，${fail} 个失败，共需 ${sorted.length} 片`);
  if (fail > 0) process.exitCode = 2;
}

main().catch((err) => {
  console.warn('字形预取异常：', err.message);
  process.exitCode = 2;
});
