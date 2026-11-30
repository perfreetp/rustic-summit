// 冒烟测试:加载页面,收集控制台错误,在多个切面位置截图
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

mkdirSync('shots', { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1680, height: 940 } });

const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`CONSOLE: ${m.text()}`);
});

await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.waitForTimeout(4000);
await page.screenshot({ path: 'shots/1-default.png' });

// 切面拖到左岸陡坡沟蚀缺失区
await page.evaluate(() => window.__demo.setS(34));
await page.waitForTimeout(900);
await page.screenshot({ path: 'shots/2-erosion.png' });

// 吸附到陡坎 K2 (x=4)
await page.evaluate(() => window.__demo.setS(4));
await page.waitForTimeout(900);
await page.screenshot({ path: 'shots/3-knick.png' });

// 钉 A/B 对照
await page.evaluate(() => window.__demo.setS(-40));
await page.waitForTimeout(400);
await page.click('text=钉为剖面 A');
await page.evaluate(() => window.__demo.setS(34));
await page.waitForTimeout(400);
await page.click('text=钉为剖面 B');
await page.waitForTimeout(900);
await page.screenshot({ path: 'shots/4-compare.png' });

// 撤销/重做
await page.evaluate(() => window.__demo.commit());
await page.click('text=↩ 撤销');
await page.waitForTimeout(500);
await page.screenshot({ path: 'shots/5-undo.png' });

console.log(errors.length ? errors.join('\n') : 'NO_ERRORS');
await browser.close();
