/* 端到端冒烟测试：无头 Chrome 打开 index.html，验证渲染与交互 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html;charset=utf-8', '.js': 'application/javascript', '.jsx': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  let url = req.url.split('?')[0];
  if (url === '/') url = '/index.html';
  const file = path.join(ROOT, url);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let pass = 0, fail = 0;
const ok = (n, c, extra) => { if (c) { pass++; console.log('  PASS', n); } else { fail++; console.log('  FAIL', n, extra !== undefined ? JSON.stringify(extra) : ''); } };

(async () => {
  await new Promise(r => server.listen(8731, r));
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1680,980']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1680, height: 980 });
  const errors = [], failedReq = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('requestfailed', r => failedReq.push(r.url() + ' ' + (r.failure() && r.failure().errorText)));

  await page.goto('http://localhost:8731/', { waitUntil: 'networkidle0', timeout: 45000 });
  await new Promise(r => setTimeout(r, 3500)); // 等待 babel 编译 + 首屏渲染

  console.log('== A. 资源与控制台 ==');
  ok('无失败请求', failedReq.length === 0, failedReq);
  const cdnErrs = errors.filter(e => !e.includes('favicon'));
  ok('无控制台错误', cdnErrs.length === 0, cdnErrs);

  console.log('== B. 三窗口布局 ==');
  const layout = await page.evaluate(() => ({
    left: !!document.querySelector('.panel-left'),
    center: !!document.querySelector('.panel-center'),
    right: !!document.querySelector('.panel-right'),
    rootChildren: document.getElementById('root').children.length,
    topbarBtns: document.querySelectorAll('.tb-btn').length
  }));
  ok('三窗口齐全', layout.left && layout.center && layout.right, layout);
  ok('工具栏按钮 >= 12', layout.topbarBtns >= 12, layout.topbarBtns);

  console.log('== C. 主图 canvas 渲染 ==');
  const render = await page.evaluate(() => {
    const c = document.querySelector('#mainChart canvas');
    if (!c) return { exists: false };
    const ctx = c.getContext('2d');
    const img = ctx.getImageData(0, 0, c.width, c.height).data;
    let nonBg = 0;
    for (let i = 3; i < img.length; i += 400) if (img[i] > 0) nonBg++;
    return { exists: true, w: c.width, h: c.height, nonBgSamples: nonBg };
  });
  ok('主图 canvas 存在且有内容', render.exists && render.nonBgSamples > 200, render);

  console.log('== D. 默认数据 ==');
  const data = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.lp-row')].map(e => e.textContent.trim());
    return {
      leftRows: rows.filter(t => t.includes('左岸')).length,
      rightRows: rows.filter(t => t.includes('右岸')).length,
      spoilRows: rows.filter(t => t.includes('弃渣场')).length,
      chainRows: document.querySelectorAll('.chain-item').length,
      sightTag: document.body.innerText.includes('遮挡') || document.body.innerText.includes('通视'),
      coordBadge: document.getElementById('coordBadge').innerText
    };
  });
  ok('两岸开挖线在列表中', data.leftRows >= 1 && data.rightRows >= 1, data);
  ok('弃渣场在列表中', data.spoilRows >= 1);
  ok('桩号列表非空', data.chainRows >= 10, data.chainRows);
  ok('视线状态可见', data.sightTag);

  console.log('== E. 选中联动（点击左岸开挖线行） ==');
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.lp-row')].find(e => e.textContent.includes('左岸岸坡开挖线'));
    row && row.click();
  });
  await new Promise(r => setTimeout(r, 600));
  const sel = await page.evaluate(() => ({
    selectedRow: !!document.querySelector('.lp-row.selected'),
    profileTitle: (document.querySelector('#profileChart') && document.querySelector('#profileChart canvas')) ? true : false,
    rightCard: document.querySelector('.rp-body').innerText.includes('开挖深度')
  }));
  ok('左栏选中高亮', sel.selectedRow);
  ok('右窗剖面出现开挖深度卡', sel.rightCard, sel);

  console.log('== F. 图层开关 ==');
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('.layer-toggle')].find(e => e.textContent.includes('等高线'));
    t && t.click();
  });
  await new Promise(r => setTimeout(r, 500));
  const contourOff = await page.evaluate(() => {
    // 切换后 canvas 仍可渲染（不报错即通过）
    const c = document.querySelector('#mainChart canvas');
    return !!c;
  });
  ok('关闭等高线后无异常', contourOff);

  console.log('== G. 缩放平移（dataZoom） ==');
  const zoom = await page.evaluate(() => {
    const inst = echarts.getInstanceByDom(document.getElementById('mainChart'));
    inst.dispatchAction({ type: 'dataZoom', dataZoomIndex: 0, start: 30, end: 70 });
    inst.dispatchAction({ type: 'dataZoom', dataZoomIndex: 1, start: 20, end: 60 });
    return inst.getOption().dataZoom.map(d => [d.start, d.end]);
  });
  ok('dataZoom 生效', zoom[0][0] === 30 && zoom[1][0] === 20, zoom);
  await new Promise(r => setTimeout(r, 500));
  const stillFine = await page.evaluate(() => !!document.querySelector('#mainChart canvas'));
  ok('缩放后重绘正常', stillFine);

  console.log('== H. 3D 视图（echarts-gl） ==');
  const glLoaded = await page.evaluate(() => typeof window['echarts-gl'] !== 'undefined');
  ok('echarts-gl 已加载', glLoaded);
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.view-tab')].find(e => e.textContent.includes('三维'));
    tab && tab.click();
  });
  await new Promise(r => setTimeout(r, 2800));
  const view3d = await page.evaluate(() => {
    const el = document.getElementById('chart3d');
    const c = el.querySelector('canvas');
    return { shown: el.style.display !== 'none', hasCanvas: !!c };
  });
  ok('3D 视图可打开并出 canvas', view3d.shown && view3d.hasCanvas, view3d);

  const finalErrs = errors.filter(e => !e.includes('favicon'));
  ok('全程无 JS 错误', finalErrs.length === 0, finalErrs);

  console.log('== I. 截图存档 ==');
  await page.screenshot({ path: path.join(ROOT, 'test', 'shot-plan.png') });
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.view-tab')].find(e => e.textContent.includes('三维'));
    tab && tab.click();
  });
  await new Promise(r => setTimeout(r, 2000));
  await page.screenshot({ path: path.join(ROOT, 'test', 'shot-3d.png') });
  ok('截图已保存', fs.existsSync(path.join(ROOT, 'test', 'shot-plan.png')));

  await browser.close();
  server.close();
  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('测试框架异常:', e); process.exit(1); });
