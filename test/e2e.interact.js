/* 交互流测试：绘制开挖线/弃渣场/视线 + 状态快照 + 二维截图 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const srv = http.createServer((req, res) => {
  const f = path.join(ROOT, req.url === '/' ? '/index.html' : req.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200); res.end(d); });
});
let pass = 0, fail = 0;
const ok = (n, c, extra) => { if (c) { pass++; console.log('  PASS', n); } else { fail++; console.log('  FAIL', n, extra !== undefined ? JSON.stringify(extra) : ''); } };

// 在主图数据坐标处模拟真实鼠标点击（zr 监听 offsetX/Y）
async function clickAt(page, xVal, yVal) {
  const box = await page.evaluate(([x, y]) => {
    const inst = echarts.getInstanceByDom(document.getElementById('mainChart'));
    const px = inst.convertToPixel({ seriesIndex: 0 }, [x, y]);
    const el = document.getElementById('mainChart');
    const r = el.getBoundingClientRect();
    return { x: r.left + px[0], y: r.top + px[1] };
  }, [xVal, yVal]);
  await page.mouse.click(box.x, box.y);
  await new Promise(r => setTimeout(r, 120));
}
async function dblclickAt(page, xVal, yVal) {
  const box = await page.evaluate(([x, y]) => {
    const inst = echarts.getInstanceByDom(document.getElementById('mainChart'));
    const px = inst.convertToPixel({ seriesIndex: 0 }, [x, y]);
    const r = document.getElementById('mainChart').getBoundingClientRect();
    return { x: r.left + px[0], y: r.top + px[1] };
  }, [xVal, yVal]);
  await page.mouse.click(box.x, box.y, { clickCount: 2 });
  await new Promise(r => setTimeout(r, 200));
}
const clickToolbar = async (page, text) => page.evaluate((t) => {
  [...document.querySelectorAll('.tb-btn')].find(b => b.textContent.includes(t)).click();
}, text);

(async () => {
  await new Promise(r => srv.listen(8740, r));
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1680,980']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1680, height: 980 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('http://localhost:8740/', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 3000));

  console.log('== J. 二维平面截图 ==');
  await page.screenshot({ path: path.join(ROOT, 'test', 'shot-plan2d.png') });
  ok('二维截图已保存', fs.existsSync(path.join(ROOT, 'test', 'shot-plan2d.png')));

  console.log('== K. 勾绘右岸开挖线（功能②） ==');
  const beforeEx = await page.evaluate(() => document.querySelectorAll('.lp-section')[1].querySelectorAll('.lp-row').length);
  await clickToolbar(page, '开挖面');
  await page.evaluate(() => { [...document.querySelectorAll('.view-tab')].find(e => e.textContent.includes('二维')).click(); });
  // 进入的是左岸模式，切右岸
  await page.evaluate(() => { const b = [...document.querySelectorAll('.map-hint .mini-btn')].find(x => x.textContent.includes('右岸')); b && b.click(); });
  await clickAt(page, 420, -300);
  await clickAt(page, 470, -100);
  await clickAt(page, 520, 120);
  await clickAt(page, 560, 320);
  await dblclickAt(page, 600, 500);
  await new Promise(r => setTimeout(r, 500));
  const afterEx = await page.evaluate(() => ({
    rows: document.querySelectorAll('.lp-section')[1].querySelectorAll('.lp-row').length,
    text: document.querySelector('.lp-section:nth-child(2)').innerText
  }));
  ok('开挖线数量增加', afterEx.rows === beforeEx + 1, [beforeEx, afterEx.rows]);
  ok('右岸新线出现在列表', afterEx.text.includes('右岸开挖线'), afterEx.text.slice(0, 80));

  console.log('== L. 勾绘弃渣场（功能④） ==');
  const beforeSp = await page.evaluate(() => document.body.innerText.match(/弃渣场/g) || []);
  await clickToolbar(page, '弃渣场');
  await clickAt(page, -500, -600);
  await clickAt(page, -300, -650);
  await clickAt(page, -260, -450);
  await dblclickAt(page, -480, -380);
  await new Promise(r => setTimeout(r, 500));
  const spoilToast = await page.evaluate(() => [...document.querySelectorAll('.toast')].some(t => t.textContent.includes('弃渣场已勾绘')));
  ok('弃渣场勾绘成功提示', spoilToast);

  console.log('== M. 拉视线（功能⑤）— 应输出遮挡结论 ==');
  const rowsBefore = await page.evaluate(() => document.querySelectorAll('.lp-section')[2].querySelectorAll('.lp-row').length);
  await clickToolbar(page, '拉视线');
  await clickAt(page, 0, 0);          // 起点：坝轴位置
  await clickAt(page, 509, 917);      // 终点：默认弃渣场附近
  await new Promise(r => setTimeout(r, 600));
  const sightResult = await page.evaluate(() => {
    const body = document.body.innerText;
    return {
      hasSightCard: body.includes('视线校核') && (body.includes('被遮挡') || body.includes('通视')),
      hasChainageRange: /K0\+\d{3}/.test(body),
      rowsAfter: document.querySelectorAll('.lp-section')[2].querySelectorAll('.lp-row').length
    };
  });
  ok('视线生成且有结论', sightResult.hasSightCard, sightResult);
  ok('出现桩号区间标注', sightResult.hasChainageRange);
  ok('视线列表新增条目', sightResult.rowsAfter === rowsBefore + 1, [rowsBefore, sightResult.rowsAfter]);
  const dangerToast = await page.evaluate(() => [...document.querySelectorAll('.toast.danger')].some(t => t.textContent.includes('遮挡段')));
  ok('遮挡段红色提示（推演场景）', dangerToast);

  console.log('== N. 右窗视线校核剖面 ==');
  const sightCanvas = await page.evaluate(() => {
    const el = document.getElementById('sightChart');
    return el && el.querySelector('canvas') ? true : false;
  });
  ok('视线剖面图表已渲染', sightCanvas);
  await page.screenshot({ path: path.join(ROOT, 'test', 'shot-sight.png') });

  console.log('== O. 本地快照保存/恢复（功能⑩） ==');
  await clickToolbar(page, '保存状态');
  await new Promise(r => setTimeout(r, 300));
  const snapSaved = await page.evaluate(() => (JSON.parse(localStorage.getItem('damSnapshots') || '[]')).length);
  ok('快照写入 localStorage', snapSaved >= 1, snapSaved);
  // 导出 JSON
  const exported = await page.evaluate(() => {
    // 拦截下载，直接调用序列化逻辑不可达，改为验证快照内容结构
    const s = JSON.parse(localStorage.getItem('damSnapshots'))[0];
    return { hasGrid: !!s.grid && !!s.grid.xs, hasLayers: !!s.layers, hasSight: (s.sightDefs || []).length >= 1 };
  });
  ok('快照含网格/图层/视线定义', exported.hasGrid && exported.hasLayers && exported.hasSight, exported);

  console.log('== P. 全程无 JS 错误 ==');
  ok('零页面错误', errors.length === 0, errors);

  await browser.close();
  srv.close();
  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('框架异常:', e); process.exit(1); });
