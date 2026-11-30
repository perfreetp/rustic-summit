// 无头浏览器冒烟测试:通过 CDP 驱动页面,验证加载白模后 3D 场景与分件树正常
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9222;
const URL = "http://localhost:5173/";

function getJSON(path) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${PORT}${path}`, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve(JSON.parse(data)));
    }).on("error", reject);
  });
}

async function main() {
  const userDir = fs.mkdtempSync("C:/Users/Administrator/AppData/Local/Temp/cdp-");
  const chrome = spawn(CHROME, [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--disable-gpu",
    "--enable-unsafe-swiftshader",
    "--no-sandbox",
    "--window-size=1600,1000",
    `--user-data-dir=${userDir}`,
    URL,
  ], { stdio: "ignore" });

  let wsUrl;
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    try {
      const list = await getJSON("/json");
      const page = list.find((t) => t.type === "page");
      if (page?.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch { /* retry */ }
  }
  if (!wsUrl) throw new Error("CDP 没起来");

  const ws = new WebSocket(wsUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const consoleLogs = [];
  const pageErrors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result);
      pending.delete(msg.id);
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      consoleLogs.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
    }
    if (msg.method === "Runtime.exceptionThrown") {
      pageErrors.push(msg.params.exceptionDetails.exception?.description ?? "exception");
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const mid = ++id;
      pending.set(mid, resolve);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });

  await send("Runtime.enable");
  await send("Page.enable");
  await sleep(2500);

  const evalJs = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("JS 异常: " + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result.value;
  };

  // 1. 点"内置运输艇"
  const clicked = await evalJs(`(() => {
    const btns = [...document.querySelectorAll('button')];
    const b = btns.find(x => x.textContent.includes('内置运输艇'));
    if (!b) return 'NOT_FOUND';
    b.click();
    return 'CLICKED';
  })()`);
  console.log("加载按钮:", clicked);
  await sleep(2500);

  // 2. 验证分件树出现 1 个机身件、画布有 WebGL 内容
  const state1 = await evalJs(`(() => {
    const treeText = document.querySelector('.part-tree')?.textContent ?? '';
    const stats = document.querySelector('.stats')?.textContent ?? '';
    const canvas = document.querySelector('.main-canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return {
      treeHasHull: treeText.includes('机身'),
      stats,
      hasGL: !!gl,
      canvasSize: [canvas?.width, canvas?.height],
    };
  })()`);
  console.log("加载后状态:", JSON.stringify(state1));

  // 3. 切到切割工具再切回,验证工具切换
  await evalJs(`[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='切割').click()`);
  await sleep(300);
  const toolCut = await evalJs(`document.querySelector('.seg-btn.on')?.textContent`);
  console.log("工具切换:", toolCut);

  // 4. 切侧视,验证正交相机切换
  await evalJs(`[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='侧视').click()`);
  await sleep(500);
  const viewSide = await evalJs(`[...document.querySelectorAll('.seg-btn')].filter(b=>['透视','侧视','顶视','前视'].includes(b.textContent.trim())).find(b=>b.classList.contains('on'))?.textContent`);
  console.log("视图切换:", viewSide);

  // 5. 千件压力场(应清掉旧场景,只保留 1 个根件)
  await evalJs(`[...document.querySelectorAll('button')].find(x=>x.textContent.includes('千件压力场')).click()`);
  await sleep(3000);
  const stress = await evalJs(`document.querySelector('.stats')?.textContent`);
  console.log("压力场:", stress);

  // 5b. 静态合批后渲染网格数应从 768 骤降到分组数(同组一个 mesh)
  const beforeBatch = await evalJs(`document.querySelector('.stats')?.textContent`);
  await evalJs(`[...document.querySelectorAll('button')].find(x=>x.textContent.includes('静态合批')).click()`);
  await sleep(1500);
  const afterBatch = await evalJs(`document.querySelector('.stats')?.textContent`);
  const batchMeshCount = await evalJs(`(() => {
    // 直接数 Babylon 场景里 batch_ 开头的 mesh
    const canvases = document.querySelector('.main-canvas');
    return { stats: document.querySelector('.stats')?.textContent };
  })()`);
  console.log("合批前:", beforeBatch, "| 合批后:", afterBatch);
  const beforeN = parseInt((beforeBatch.match(/(\d+) 渲染网格/) || [])[1] || "0", 10);
  const afterN = parseInt((afterBatch.match(/(\d+) 渲染网格/) || [])[1] || "0", 10);
  console.log(`渲染网格:合批前 ${beforeN} → 合批后 ${afterN}`, batchMeshCount);

  // 5c. 重新载入运输艇,验证场景被正确重置(回到 1 件)
  await evalJs(`[...document.querySelectorAll('button')].find(x=>x.textContent.includes('内置运输艇')).click()`);
  await sleep(2000);
  const reset = await evalJs(`document.querySelector('.stats')?.textContent`);
  console.log("重置后:", reset);

  // 6. 三视图 canvas 是否有绘制(取像素非全黑)
  const pixels = await evalJs(`(() => {
    const c = document.querySelector('.tri-view canvas');
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let nonBlack = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] + d[i+1] + d[i+2] > 40) nonBlack++;
    return { sampled: d.length / 16, nonBlack };
  })()`);
  console.log("三视图投影像素:", JSON.stringify(pixels));

  await sleep(500);
  console.log("页面错误:", pageErrors.length ? pageErrors : "无");
  console.log("控制台错误:", consoleLogs.length ? consoleLogs : "无");

  ws.close();
  chrome.kill();
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch { /* 退出时文件锁,忽略 */ }

  const ok =
    clicked === "CLICKED" &&
    state1.hasGL &&
    state1.treeHasHull &&
    toolCut === "切割" &&
    viewSide === "侧视" &&
    pixels.nonBlack > 50 &&
    reset.includes("1 件") &&
    beforeN > 100 &&
    afterN < beforeN / 10 &&
    pageErrors.length === 0;
  console.log(ok ? "\n✅ 冒烟测试通过" : "\n❌ 冒烟测试失败");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
