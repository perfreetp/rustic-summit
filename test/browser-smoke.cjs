/**
 * 无头 Chrome 运行时冒烟测试 (CDP over WebSocket, 无第三方依赖)
 * 启动 headless Chrome 打开 dev 页面, 收集 console 与页面异常, 等待 Pixi canvas 出现并交互。
 */
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const URL = process.argv[2] || 'http://127.0.0.1:5180/'
const PORT = 9222
const userDir = fs.mkdtempSync(require('node:os').tmpdir() + '\\cdp-')

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${userDir}`,
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank'
])

function getJSON(path) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${PORT}${path}`, (res) => {
      let d = ''
      res.on('data', (c) => (d += c))
      res.on('end', () => resolve(JSON.parse(d)))
    }).on('error', reject)
  })
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  let targets
  for (let i = 0; i < 40; i++) {
    try {
      targets = await getJSON('/json')
      break
    } catch {
      await sleep(250)
    }
  }
  if (!targets) throw new Error('Chrome CDP 未就绪')
  const page = targets.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  const errors = []
  const logs = []
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const mid = ++id
      pending.set(mid, resolve)
      ws.send(JSON.stringify({ id: mid, method, params }))
    })
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result)
      pending.delete(msg.id)
      return
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text)
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('console.error: ' + msg.params.args.map((a) => a.value || a.description || '').join(' '))
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(msg.params.type + ': ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
    }
  })
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  await send('Page.navigate', { url: URL + (URL.includes('?') ? '&' : '?') + 'cb=' + Date.now() })
  await sleep(4500)

  const probe = await send('Runtime.evaluate', {
    expression: `(() => {
      const canvases = document.querySelectorAll('canvas')
      const chips = document.querySelectorAll('.step-chip').length
      const rows = document.querySelectorAll('.data-table tr').length
      const seed = document.querySelector('.seed-input')?.value
      const warnChips = document.querySelectorAll('.warn-chip').length
      const title = document.querySelector('.brand')?.textContent
      // 切到参数步骤并选中 37-36 节点
      const nodeSelect = document.querySelector('.node-select')
      let selectWorks = false
      if (nodeSelect) {
        nodeSelect.value = 'N37-36'
        nodeSelect.dispatchEvent(new Event('change', { bubbles: true }))
        selectWorks = nodeSelect.value === 'N37-36'
      }
      return JSON.stringify({ title, canvases: canvases.length, canvasSize: canvases[0] ? [canvases[0].width, canvases[0].height] : null, chips, rows, seed, warnChips, selectWorks })
    })()`,
    returnByValue: true
  })
  const result = JSON.parse(probe.result.value)

  // 再切双方案比对, 验证两个 canvas 同时初始化
  await send('Runtime.evaluate', {
    expression: `[...document.querySelectorAll('.view-switch button')].find(b => b.textContent.includes('双方案')).click()`
  })
  await sleep(1500)
  const duo = await send('Runtime.evaluate', {
    expression: `document.querySelectorAll('canvas').length`,
    returnByValue: true
  })

  console.log('页面探针:', JSON.stringify(result, null, 2))
  console.log('双方案画布数:', duo.result.value)

  // —— 交互: 切回单视图, 选中 N37-36, 精确拖拽其挡墙转角 ——
  await send('Runtime.evaluate', {
    expression: `[...document.querySelectorAll('.view-switch button')].find(b => b.textContent.includes('单视图')).click()`
  })
  await sleep(800)
  const drag = await send('Runtime.evaluate', {
    expression: `(async () => {
      // 切到第 3 步"参数生成"面板, 节点选择器与滑杆才可见
      const chips = [...document.querySelectorAll('.step-chip')]
      chips.find(c => c.textContent.includes('参数生成'))?.click()
      await new Promise(r => setTimeout(r, 200))
      // 选中 37-36 节点, 让挡墙转角显示出来
      const nodeSelect = document.querySelector('.node-select')
      if (nodeSelect) { nodeSelect.value = 'N37-36'; nodeSelect.dispatchEvent(new Event('change', { bubbles: true })) }
      await new Promise(r => setTimeout(r, 300))
      const stage = window.__planStages__?.[0]
      if (!stage) return JSON.stringify({ locked: false, reason: 'no-stage' })
      const world = stage.wallVertexWorld('N37-36', 'w1')
      if (!world) return JSON.stringify({ locked: false, reason: 'no-vertex' })
      const screen = stage.worldToScreen(world)
      const canvas = document.querySelector('canvas')
      const rect = canvas.getBoundingClientRect()
      const sx = rect.left + screen.x
      const sy = rect.top + screen.y
      const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse',
        button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y
      }))
      fire('pointerdown', sx, sy)
      fire('pointermove', sx + 45, sy + 30)
      fire('pointerup', sx + 45, sy + 30)
      await new Promise(r => setTimeout(r, 200))
      const lockTexts = [...document.querySelectorAll('.lock-count')].map(e => e.textContent)
      const locked = lockTexts.some(t => !t.includes('锁定 0'))
      // 再改踏步级数, 验证锁定点保留 (锁定计数仍为 1)
      const stepsInput = document.querySelectorAll('.param-grid input[type=range]')[0]
      if (stepsInput) {
        const rangeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
        rangeSetter.call(stepsInput, '12')
        stepsInput.dispatchEvent(new Event('input', { bubbles: true }))
        stepsInput.dispatchEvent(new Event('change', { bubbles: true }))
      }
      await new Promise(r => setTimeout(r, 200))
      const lockTextsAfter = [...document.querySelectorAll('.lock-count')].map(e => e.textContent)
      const kept = lockTextsAfter.some(t => !t.includes('锁定 0'))
      return JSON.stringify({ locked, lockTexts, keptAfterStepsChange: kept, lockTextsAfter })
    })()`,
    awaitPromise: true,
    returnByValue: true
  })
  const dragResult = JSON.parse(drag.result.value)
  console.log('拖拽手改与锁定保留:', drag.result.value)

  // —— 种子变更后界面仍正常 (无异常), 且种子输入生效 ——
  const seedCheck = await send('Runtime.evaluate', {
    expression: `(async () => {
      const input = document.querySelector('.seed-input')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(input, '123456')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(r => setTimeout(r, 300))
      return document.querySelector('.canvas-title').textContent
    })()`,
    awaitPromise: true,
    returnByValue: true
  })
  const seedTitle = seedCheck.result.value
  console.log('种子切换后画布标题:', seedTitle)
  console.log('运行时错误数:', errors.length)
  errors.forEach((e) => console.log('  ✗', e.split('\n')[0]))
  const ok =
    result.canvases >= 1 &&
    result.canvasSize[0] > 100 &&
    result.chips === 6 &&
    result.rows >= 5 &&
    result.warnChips >= 1 &&
    duo.result.value === 2 &&
    dragResult.locked === true &&
    dragResult.keptAfterStepsChange === true &&
    seedTitle.includes('123456') &&
    errors.length === 0
  console.log(ok ? '\n✓ 浏览器冒烟测试通过' : '\n✗ 浏览器冒烟测试失败')
  ws.close()
  chrome.kill()
  try {
    fs.rmSync(userDir, { recursive: true, force: true })
  } catch {
    /* 临时目录清理失败不影响测试结论 */
  }
  process.exit(ok ? 0 : 1)
}
main().catch((e) => {
  chrome.kill()
  console.error(e)
  process.exit(1)
})
