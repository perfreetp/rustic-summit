// 浏览器真实交互冒烟:系统 Chrome + puppeteer-core
// 运行:node tests/browser.smoke.js
import puppeteer from 'puppeteer-core'

const URL = 'http://127.0.0.1:5173/'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const SCALE = 90

// 世界坐标(米)-> 浏览器视口坐标(初始居中:originX=W/2, originY=H*0.74)
async function worldToViewport(page, box, wx, wy) {
  const dim = await page.evaluate(
    () => ({ w: document.querySelector('.stage-wrap').clientWidth, h: document.querySelector('.stage-wrap').clientHeight })
  )
  return {
    x: box.x + dim.w / 2 + wx * SCALE,
    y: box.y + dim.h * 0.8 - wy * SCALE,
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name} ${extra}`) }
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1500, height: 950 })
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })

try {
  await page.goto(URL, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.konvajs-content', { timeout: 8000 })
  await sleep(500)
  await page.screenshot({ path: 'tests/shots/01-initial.png' })

  const statsText = () => page.$eval('.panel.stats', (el) => el.textContent)
  const box = await (await page.$('.stage-wrap')).boundingBox()

  console.log('1) 初始渲染:三层 + 基准 + 点云,无报错')
  ok('Konva 舞台已挂载', !!box)
  ok('初始无笔刷记录', (await statsText()).includes('尚无笔刷记录'))

  console.log('2) 笔刷涂抹左帮超挖区(世界 x≈-2.58,y 0.55~1.15)')
  await page.keyboard.press('b')
  const start = await worldToViewport(page, box, -2.58, 0.55)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  for (let i = 1; i <= 12; i++) {
    const p = await worldToViewport(page, box, -2.58, 0.55 + i * 0.05)
    await page.mouse.move(p.x, p.y, { steps: 2 })
  }
  await page.mouse.up()
  await sleep(300)
  const afterBrush = await statsText()
  const strokeLine = /超挖笔划\s*1 笔/.test(afterBrush)
  ok('生成 1 笔超刷记录', strokeLine, afterBrush.match(/超挖笔划\s*\d+\s*笔/)?.[0] ?? '')
  const areaM = afterBrush.match(/超挖总面积\s*([\d.]+)/)
  ok('自动计算面积 > 0', !!areaM && Number(areaM[1]) > 0.05, areaM?.[1] ?? 'n/a')
  await page.screenshot({ path: 'tests/shots/02-brush.png' })

  console.log('3) 整笔撤销 / 重做(Ctrl+Z / Ctrl+Shift+Z)')
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control')
  await sleep(200)
  ok('撤销后笔划归零', (await statsText()).includes('尚无笔刷记录'))
  await page.keyboard.down('Control'); await page.keyboard.down('Shift')
  await page.keyboard.press('z'); await page.keyboard.up('Shift'); await page.keyboard.up('Control')
  await sleep(200)
  ok('重做后恢复 1 笔', /超挖笔划\s*1 笔/.test(await statsText()))

  console.log('4) 多边形圈选右肩欠挖区,显示最大欠挖深度与位置')
  await page.keyboard.press('p')
  const corners = [[0.7, 2.7], [2.45, 2.7], [2.45, 3.7], [0.7, 3.7]]
  for (const [wx, wy] of corners) {
    const p = await worldToViewport(page, box, wx, wy)
    await page.mouse.click(p.x, p.y)
    await sleep(60)
  }
  const last = await worldToViewport(page, box, 0.7, 3.7)
  await page.mouse.click(last.x, last.y, { clickCount: 2 })
  await sleep(300)
  const afterPoly = await statsText()
  ok('生成 1 处欠挖圈选', /欠挖圈选区\s*1 处/.test(afterPoly))
  const depthM = afterPoly.match(/最大欠挖深度\s*([\d.]+)\s*m/)
  ok('给出最大欠挖深度(0.08~0.2m)', !!depthM && Number(depthM[1]) > 0.08 && Number(depthM[1]) < 0.2, depthM?.[1] ?? 'n/a')
  ok('明细含位置坐标', afterPoly.includes('位置(x'))
  await page.screenshot({ path: 'tests/shots/03-polygon.png' })

  console.log('5) 移动工具拖动:实测/设计/蒙版/标注整体跟随,算一步历史')
  await page.keyboard.press('m')
  const mv0 = await worldToViewport(page, box, 0, 2)
  await page.mouse.move(mv0.x, mv0.y)
  await page.mouse.down()
  await page.mouse.move(mv0.x + 60, mv0.y - 25, { steps: 8 })
  await page.mouse.up()
  await sleep(200)
  const afterMove = await statsText()
  ok('层位偏移已更新', /Δx (?!0\.00)/.test(afterMove), afterMove.match(/层位偏移[^m]*m/)?.[0] ?? '')
  ok('可撤销步数增加(移动算一步)', /可撤销\s*[2-9]\d*\s*步/.test(afterMove))
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control')
  await sleep(200)
  ok('撤销移动后偏移归零', /Δx 0\.00 \/ Δy 0\.00/.test(await statsText()))

  console.log('6) 双角色隔离:设计人员画布只读,改透明度不影响技术员数据')
  await page.click('.role-switch button:first-child')
  await sleep(150)
  const d0 = await worldToViewport(page, box, -2.58, 0.85)
  await page.mouse.move(d0.x, d0.y); await page.mouse.down()
  await page.mouse.move(d0.x + 40, d0.y + 40, { steps: 4 }); await page.mouse.up()
  await sleep(150)
  ok('设计人员拖动画布不产生新笔划', /超挖笔划\s*1 笔/.test(await statsText()))
  // 调地质层透明度滑杆
  const sliderSet = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.layer-row')]
    const geo = rows[0]
    const input = geo.querySelector('input[type=range]')
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(input, '0.2')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return geo.querySelector('.num').textContent
  })
  ok('设计侧透明度滑杆生效', sliderSet.includes('20%'), sliderSet)
  await page.screenshot({ path: 'tests/shots/04-designer-opacity.png' })
  await page.click('.role-switch button:last-child')
  await sleep(150)
  ok('切回技术员,原笔刷/圈选仍在', /超挖笔划\s*1 笔/.test(await statsText()) && /欠挖圈选区\s*1 处/.test(await statsText()))

  console.log('7) 翻段对比:切到 K0+120,记录按断面独立')
  const btns = await page.$$('.section-switch button')
  await btns[1].click()
  await sleep(200)
  const sec2 = await statsText()
  ok('新分段无历史记录(独立撤销栈)', sec2.includes('尚无笔刷记录') && /可撤销\s*0\s*步/.test(sec2))
  await page.screenshot({ path: 'tests/shots/05-section2.png' })

  console.log('8) 全程无页面/控制台错误')
  ok(`错误数 = 0`, errors.length === 0, errors.join(' | '))
} catch (e) {
  fail++
  console.log('  ✗ 测试异常:', e.message)
  await page.screenshot({ path: 'tests/shots/error.png' }).catch(() => {})
} finally {
  await browser.close()
}

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
