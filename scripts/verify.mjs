/**
 * 端到端验证：启动 dist 预览 → 用本机 Chrome 打开页面 → 检查交互、截图、像素变化与降级。
 *
 * 用法：
 *   npm run build && node scripts/verify.mjs
 *   INK_URL=http://127.0.0.1:5183/ node scripts/verify.mjs   # 复用已启动的 dev server
 *
 * 需要本机安装 Chrome / Edge；脚本用 puppeteer-core 驱动，不额外下载浏览器。
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const shotsDir = path.join(root, 'shots')
const artifactsDir = path.join(root, 'artifacts')
const PORT = Number(process.env.INK_PORT || 5199)
const externalUrl = process.env.INK_URL
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)

const chromePath = CHROME_CANDIDATES.find((candidate) => existsSync(candidate))
if (!chromePath) {
  throw new Error('未找到 Chrome / Edge。可通过 CHROME_PATH 环境变量指定浏览器路径。')
}

await rm(shotsDir, { recursive: true, force: true })
await rm(artifactsDir, { recursive: true, force: true })
await mkdir(shotsDir, { recursive: true })
await mkdir(artifactsDir, { recursive: true })

const checks = []
const consoleErrors = []
const pageErrors = []
const failedRequests = []
const mediaResponses = []

function record(name, ok, details = '') {
  checks.push({ name, ok, details })
  const mark = ok ? '✓' : '✗'
  console.log(`  ${mark} ${name}${details ? ` — ${details}` : ''}`)
}

function check(name, fn) {
  try {
    const details = fn()
    record(name, true, typeof details === 'string' ? details : '')
  } catch (error) {
    record(name, false, error?.message || String(error))
  }
}

/** 等页面真的画出新帧：软渲染下一帧可能要 1 秒，截图前先确认画面已经更新 */
async function nextFrames(page, count = 2) {
  await page.evaluate(
    (frames) =>
      new Promise((resolve) => {
        let seen = 0
        const tick = () => {
          seen += 1
          if (seen >= frames) resolve()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
    count,
  )
}

async function waitForReady(page, timeout = 30000) {
  await page.waitForSelector('.canvas-host canvas', { timeout })
  await page.waitForFunction(() => document.querySelector('.loading')?.classList.contains('hidden'), { timeout })
  await wait(700)
}

async function clickButton(page, label) {
  const clicked = await page.evaluate((text) => {
    const buttons = [...document.querySelectorAll('button')]
    const target = buttons.find(
      (button) => !button.disabled && (button.textContent || '').trim().startsWith(text),
    )
    if (!target) {
      window.__clickDebug = buttons.map((button) => ({
        text: (button.textContent || '').trim(),
        disabled: button.disabled,
      }))
      return false
    }
    target.click()
    return true
  }, label)
  if (!clicked) {
    const debug = await page.evaluate(() => window.__clickDebug)
    throw new Error(`找不到可点击按钮：${label}；当前按钮 ${JSON.stringify(debug)}`)
  }
  await wait(150)
}

async function buttonDisabled(page, label) {
  return page.evaluate((text) => {
    const button = [...document.querySelectorAll('button')].find((item) =>
      (item.textContent || '').trim().startsWith(text),
    )
    return button ? button.disabled : null
  }, label)
}

async function screenshot(page, name) {
  const file = path.join(shotsDir, `${name}.png`)
  const buffer = await page.screenshot({ type: 'png' })
  await writeFile(file, buffer)
  const base64 = Buffer.from(buffer).toString('base64')
  const stats = await page.evaluate(async (payload) => {
    const image = new Image()
    image.src = `data:image/png;base64,${payload}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 60
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data

    let sum = 0
    let dark = 0
    let strong = 0
    let red = 0
    let count = 0
    const lums = []
    const inkPoints = []
    // 中央画面，避开右上遥控、右下摄像头卡片、底部提示与页眉
    const x0 = Math.floor(canvas.width * 0.22)
    const x1 = Math.ceil(canvas.width * 0.78)
    const y0 = Math.floor(canvas.height * 0.21)
    const y1 = Math.ceil(canvas.height * 0.92)
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const index = (y * canvas.width + x) * 4
        const r = data[index]
        const g = data[index + 1]
        const b = data[index + 2]
        const lum = r * 0.299 + g * 0.587 + b * 0.114
        lums.push(Math.round(lum))
        sum += lum
        if (lum < 118) dark++
        if (lum < 76) strong++
        if (r - Math.max(g, b) > 14 && r > 80) red++
        if (lum < 168) inkPoints.push([x / canvas.width, y / canvas.height])
        count++
      }
    }
    let spread = 0
    let bboxArea = 0
    let spanX = 0
    let spanY = 0
    if (inkPoints.length > 0) {
      const meanX = inkPoints.reduce((value, point) => value + point[0], 0) / inkPoints.length
      const meanY = inkPoints.reduce((value, point) => value + point[1], 0) / inkPoints.length
      const variance =
        inkPoints.reduce((value, point) => value + (point[0] - meanX) ** 2 + (point[1] - meanY) ** 2, 0) /
        inkPoints.length
      spread = Math.sqrt(variance)
      const minX = Math.min(...inkPoints.map((point) => point[0]))
      const maxX = Math.max(...inkPoints.map((point) => point[0]))
      const minY = Math.min(...inkPoints.map((point) => point[1]))
      const maxY = Math.max(...inkPoints.map((point) => point[1]))
      bboxArea = (maxX - minX) * (maxY - minY)
      spanX = maxX - minX
      spanY = maxY - minY
    }
    return {
      width: image.width,
      height: image.height,
      mean: sum / count,
      darkRatio: dark / count,
      strongRatio: strong / count,
      redRatio: red / count,
      inkSpread: spread,
      inkBoxArea: bboxArea,
      inkSpanX: spanX,
      inkSpanY: spanY,
      lums,
    }
  }, base64)
  return { ...stats, file, base64 }
}

function imageDelta(a, b) {
  assert.equal(a.lums.length, b.lums.length, '截图尺寸不一致')
  let total = 0
  for (let i = 0; i < a.lums.length; i++) total += Math.abs(a.lums[i] - b.lums[i])
  return total / a.lums.length
}

let previewServer = null
let browser = null
let page = null

try {
  let url = externalUrl
  if (!url) {
    const { preview } = await import('vite')
    previewServer = await preview({
      preview: {
        host: '127.0.0.1',
        port: PORT,
        strictPort: true,
      },
    })
    url = `http://127.0.0.1:${PORT}/`
  }
  console.log(`\n[verify] URL ${url}`)

  browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--hide-scrollbars',
      '--window-size=1440,900',
    ],
  })

  page = await browser.newPage()
  page.setDefaultTimeout(20000)
  // MediaPipe 自己会向 Google 发送匿名运行日志；离线 / 内网环境里这些请求失败与页面资源无关。
  const telemetryPattern = /odml\.pa\.googleapis\.com|google-analytics\.com|googletagmanager\.com/
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    if (telemetryPattern.test(message.location()?.url || '')) return
    consoleErrors.push(message.text())
  })
  page.on('requestfailed', (request) => {
    if (telemetryPattern.test(request.url())) return
    failedRequests.push(`${request.url()} ${request.failure()?.errorText || ''}`)
  })
  page.on('response', (response) => {
    const target = response.url()
    if (/hand_landmarker\.task|vision_wasm/.test(target)) {
      mediaResponses.push({ url: target, status: response.status() })
    }
  })

  console.log('\n[desktop / initial]')
  await page.goto(url, { waitUntil: 'load', timeout: 60000 })
  await waitForReady(page)

  check('页面无未捕获异常', () => assert.deepEqual(pageErrors, []))
  const documentMeta = await page.evaluate(() => ({
    title: document.title,
    charset: document.characterSet,
    lang: document.documentElement.lang,
  }))
  check(
    '页面标题与编码正确',
    () => {
      assert.equal(documentMeta.title, '墨境·圣诞 | INK CHRISTMAS')
      assert.equal(documentMeta.charset, 'UTF-8')
      assert.equal(documentMeta.lang, 'zh-CN')
    },
  )
  const webgl = await page.evaluate(() => {
    const canvas = document.querySelector('.canvas-host canvas')
    if (!canvas) return null
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    return { width: canvas.width, height: canvas.height, hasContext: Boolean(gl) }
  })
  check(
    'WebGL 上下文可用',
    () => assert.ok(webgl && webgl.hasContext && webgl.width > 0 && webgl.height > 0, JSON.stringify(webgl)),
  )
  const sceneMode = await page.evaluate(() => document.querySelector('.stage')?.getAttribute('data-scene'))
  check('场景模式为 webgl', () => assert.equal(sceneMode, 'webgl'))
  const loadingHidden = await page.evaluate(() => document.querySelector('.loading')?.classList.contains('hidden'))
  check('加载层退场', () => assert.equal(loadingHidden, true))
  const hudState = await page.evaluate(() => {
    const stage = document.querySelector('.stage')
    return {
      demo: stage?.getAttribute('data-demo'),
      demoEnabled: stage?.getAttribute('data-demo-enabled'),
      morphTarget: stage?.getAttribute('data-morph-target'),
      pending: stage?.getAttribute('data-morph-pending'),
      dial: Boolean(document.querySelector('.gesture-dial')),
      meter: Boolean(document.querySelector('.gesture-meter')),
      dialGlyph: document.querySelector('.dial-glyph')?.textContent?.trim() || '',
    }
  })
  check(
    '手势表盘与墨戏状态就绪',
    () =>
      assert.ok(
        hudState.demo === 'off' &&
          hudState.demoEnabled === '1' &&
          hudState.morphTarget === '0' &&
          hudState.pending === '0' &&
          hudState.dial &&
          hudState.meter &&
          hudState.dialGlyph === '待',
        JSON.stringify(hudState),
      ),
  )
  const primaryDisabled = await buttonDisabled(page, '散墨')
  check('主按钮可用', () => assert.equal(primaryDisabled, false))

  // 软件渲染下截图和取帧很慢，验证过程很容易超过空闲 30 秒；
  // 先手动关掉墨戏，避免自动演示打断后面的断言（墨戏本身稍后单独验证）。
  await clickButton(page, '墨戏')
  const demoDisabledEarly = await page.evaluate(
    () => document.querySelector('.stage')?.getAttribute('data-demo-enabled'),
  )
  check('可先停用空闲墨戏，避免长截图期间自动演示', () => assert.equal(demoDisabledEarly, '0'))
  await wait(5800)

  const assembled = await screenshot(page, '01-assembled')
  check('画面中央存在可见墨迹', () => assert.ok(assembled.darkRatio > 0.02, `dark=${assembled.darkRatio.toFixed(3)}`))

  console.log('\n[聚散动画]')
  await clickButton(page, '散墨')
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('button')].some(
        (button) => !button.disabled && (button.textContent || '').trim() === '凝形',
      ),
    { timeout: 5000, polling: 100 },
  )
  // 等聚散真正走完再截图：低帧率环境下动画按真实时间推进，不受帧率影响
  await page.waitForFunction(
    () => Number(document.querySelector('.stage')?.getAttribute('data-morph') || 0) > 0.985,
    { timeout: 10000, polling: 100 },
  )
  await wait(450)
  const dispersed = await screenshot(page, '02-dispersed')
  const scatterDelta = imageDelta(assembled, dispersed)
  check('散墨改变了画面', () => assert.ok(scatterDelta > 3, `Δ=${scatterDelta.toFixed(2)}`))
  check(
    '散墨后墨迹摊成一幅横向的山水',
    () =>
      assert.ok(
        dispersed.inkSpanY < assembled.inkSpanY * 0.85,
        `墨迹纵向跨度 ${assembled.inkSpanY.toFixed(3)} → ${dispersed.inkSpanY.toFixed(3)}，spread ${assembled.inkSpread.toFixed(3)} → ${dispersed.inkSpread.toFixed(3)}`,
      ),
  )
  check(
    '散墨后仍是浓淡分明的墨，纸面不发灰',
    () =>
      assert.ok(
        dispersed.strongRatio > 0.0035 && dispersed.mean > 205,
        `浓墨占比 ${assembled.strongRatio.toFixed(3)} → ${dispersed.strongRatio.toFixed(3)}；亮度 ${assembled.mean.toFixed(0)} → ${dispersed.mean.toFixed(0)}`,
      ),
  )
  const labelAfterScatter = await page.evaluate(
    () => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('凝形'))?.textContent || '',
  )
  check('散墨后按钮变为凝形', () => assert.ok(labelAfterScatter.includes('凝形')))

  await clickButton(page, '凝形')
  await page.waitForFunction(
    () => Number(document.querySelector('.stage')?.getAttribute('data-morph') || 0) < 0.015,
    { timeout: 10000, polling: 100 },
  )
  await wait(600)
  const reassembled = await screenshot(page, '03-reassembled')
  const returnDelta = imageDelta(assembled, reassembled)
  const scatterFromAssembled = imageDelta(assembled, dispersed)
  check(
    '凝形可逆地回到树形',
    () => assert.ok(returnDelta < scatterFromAssembled * 0.82, `往返Δ=${returnDelta.toFixed(2)} / 散墨Δ=${scatterFromAssembled.toFixed(2)}`),
  )

  console.log('\n[三视图与拖拽]')
  await clickButton(page, '侧视')
  await wait(1700)
  const side = await screenshot(page, '04-side')
  check('侧视图改变了画面', () => assert.ok(imageDelta(reassembled, side) > 3, `Δ=${imageDelta(reassembled, side).toFixed(2)}`))
  const activeSide = await page.evaluate(
    () => document.querySelector('.view-group .chip.on')?.textContent?.trim() || '',
  )
  check('侧视按钮处于选中态', () => assert.equal(activeSide, '侧视'))

  await clickButton(page, '俯视')
  await wait(1700)
  const top = await screenshot(page, '05-top')
  check('俯视图改变了画面', () => assert.ok(imageDelta(side, top) > 3, `Δ=${imageDelta(side, top).toFixed(2)}`))
  const activeTop = await page.evaluate(
    () => document.querySelector('.view-group .chip.on')?.textContent?.trim() || '',
  )
  check('俯视按钮处于选中态', () => assert.equal(activeTop, '俯视'))

  await clickButton(page, '正视')
  await wait(1600)
  const front = await screenshot(page, '06-front')
  await page.mouse.move(720, 460)
  await page.mouse.down()
  await page.mouse.move(980, 410, { steps: 18 })
  await page.mouse.up()
  await wait(1200)
  const dragged = await screenshot(page, '07-drag')
  check('鼠标拖拽环转有效', () => assert.ok(imageDelta(front, dragged) > 2.5, `Δ=${imageDelta(front, dragged).toFixed(2)}`))

  console.log('\n[三种墨形]')
  await clickButton(page, '龙卷风')
  await wait(2200)
  const tornadoState = await page.evaluate(() => ({
    form: document.querySelector('.stage')?.getAttribute('data-form'),
    tornado: document.querySelector('.stage')?.getAttribute('data-tornado'),
    pressed: document.querySelector('.form-group .chip[data-form="tornado"]')?.getAttribute('aria-pressed'),
  }))
  check(
    '一指龙卷风可开启并反馈状态',
    () => assert.ok(tornadoState.tornado === '1' && tornadoState.pressed === 'true', JSON.stringify(tornadoState)),
  )
  const tornado = await screenshot(page, '08-tornado')
  check('龙卷风改变了画面', () => assert.ok(imageDelta(dragged, tornado) > 2.5, `Δ=${imageDelta(dragged, tornado).toFixed(2)}`))

  // 前面拖拽过镜头，先回正视：姜饼人是正面剪影，斜看会收成一条
  await page.keyboard.press('1')
  await wait(2200)
  await clickButton(page, '姜饼人')
  // 等到墨真正凝成形再截图：无头 Chrome 的 rAF 会被节流，
  // 固定 sleep 很容易截到「还在聚拢」的一帧，看不出新墨形长什么样
  await page.waitForFunction(
    () => {
      const stage = document.querySelector('.stage')
      const morph = Number(stage?.getAttribute('data-morph') ?? 1)
      return stage?.getAttribute('data-form') === 'ginger' && morph < 0.06
    },
    { timeout: 45000, polling: 120 },
  )
  await nextFrames(page, 3)
  const ginger = await screenshot(page, '09-gingerbread')
  const gingerState = await page.evaluate(() => ({
    form: document.querySelector('.stage')?.getAttribute('data-form'),
    tornado: document.querySelector('.stage')?.getAttribute('data-tornado'),
  }))
  check('二指凝成姜饼人挂饰', () => assert.equal(gingerState.form, 'ginger'))
  check('姜饼人画面出现朱红', () => assert.ok(ginger.redRatio > 0.002, `red=${ginger.redRatio.toFixed(4)}`))
  check('姜饼人改变了画面', () => assert.ok(imageDelta(tornado, ginger) > 2.5, `Δ=${imageDelta(tornado, ginger).toFixed(2)}`))

  await clickButton(page, '雪花雨')
  await wait(7200)
  const snowState = await page.evaluate(() => ({
    form: document.querySelector('.stage')?.getAttribute('data-form'),
  }))
  check('三指凝成雪花雨', () => assert.equal(snowState.form, 'snow'))
  const snow = await screenshot(page, '10-snow')
  check('雪花雨改变了画面', () => assert.ok(imageDelta(ginger, snow) > 2.5, `Δ=${imageDelta(ginger, snow).toFixed(2)}`))
  await wait(900)
  const snowLater = await screenshot(page, '11-snow-fall')
  check('雪花持续下落', () => assert.ok(imageDelta(snow, snowLater) > 0.8, `Δ=${imageDelta(snow, snowLater).toFixed(2)}`))

  await page.keyboard.press('0')
  await wait(7000)
  // 前面的拖拽把镜头转到了侧面，归树后先回正视图，墨迹覆盖才有可比性
  await page.keyboard.press('1')
  await wait(2600)
  const backTree = await screenshot(page, '12-tree-back')
  const backState = await page.evaluate(() => ({
    form: document.querySelector('.stage')?.getAttribute('data-form'),
    tornado: document.querySelector('.stage')?.getAttribute('data-tornado'),
  }))
  check('按 0 收回树形', () =>
    assert.ok(
      // 软件渲染下画质会在长跑中自动降到低档，树会变稀；这里只要求墨形确实回到树、
      // 仍看得见墨迹，并且与刚才的雪花雨明显不同。
      backState.form === 'tree' &&
        backState.tornado === '0' &&
        backTree.darkRatio > 0.06 &&
        imageDelta(backTree, snow) > 2,
      `${JSON.stringify(backState)} dark=${backTree.darkRatio.toFixed(3)} Δ雪=${imageDelta(backTree, snow).toFixed(2)}`,
    ),
  )

  console.log('\n[换形途中凝形]')

  // 先确认树已经聚稳：上一步「按 0」之后如果还在过渡里，接着点墨形会因为墨已经很散
  // 而直接跳过散墨阶段，过渡窗口只有一帧。这里把状态摆正，顺便把实际状态记下来。
  const beforeForm = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const deadline = performance.now() + 20000
        const tick = () => {
          const stage = document.querySelector('.stage')
          const form = stage?.getAttribute('data-form')
          const pending = stage?.getAttribute('data-morph-pending')
          const morph = Number(stage?.getAttribute('data-morph') ?? 1)
          if (form === 'tree' && pending === '0' && morph < 0.06) {
            resolve('ok')
            return
          }
          if (performance.now() > deadline) {
            resolve(JSON.stringify({ form, pending, morph }))
            return
          }
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )
  console.log(`  · 换形前状态：${beforeForm}`)
  // 换形途中立刻请求聚形：两个动作在同一个 tick 里点下去。
  // 聚散按真实时间推进，软渲染下过渡只有 3.4 秒、帧率却不到 1 fps，
  // 从外面「等按钮变成凝形」很容易整段错过；同一 tick 连续触发测的是同一条代码路径，
  // 而且稳定可复现：选墨形 → 立刻聚形，墨应直接收拢到已选墨形，不会卡在 pending。
  const triggered = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')]
    const form = buttons.find((b) => (b.textContent || '').trim().startsWith('姜饼人'))
    const primary = document.querySelector('.controls .chip.primary')
    if (!form || !primary) return 'missing'
    form.click()
    primary.click()
    return 'clicked'
  })
  const pendingSeen = triggered === 'clicked' ? '1' : triggered
  await page.waitForFunction(
    () => {
      const stage = document.querySelector('.stage')
      return (
        stage?.getAttribute('data-form') === 'ginger' &&
        Number(stage?.getAttribute('data-morph') || 1) < 0.05
      )
    },
    { timeout: 45000, polling: 120 },
  )
  const settled = await page.evaluate(() => ({
    form: document.querySelector('.stage')?.getAttribute('data-form'),
    morph: Number(document.querySelector('.stage')?.getAttribute('data-morph') || 1),
    pending: document.querySelector('.stage')?.getAttribute('data-morph-pending'),
    primary: (document.querySelector('.controls .chip.primary')?.textContent || '').trim(),
  }))
  check(
    '换形途中凝形会直接收拢到已选墨形',
    () =>
      assert.ok(
        pendingSeen === '1' &&
          settled.form === 'ginger' &&
          settled.morph < 0.05 &&
          settled.pending === '0' &&
          settled.primary === '散墨',
        `pending=${pendingSeen} ${JSON.stringify(settled)}`,
      ),
  )

  console.log('\n[墨戏]')
  await clickButton(page, '墨戏')
  const demoOnAgain = await page.evaluate(
    () => document.querySelector('.stage')?.getAttribute('data-demo-enabled'),
  )
  check('墨戏可重新开启', () => assert.equal(demoOnAgain, '1'))
  await clickButton(page, '墨戏')
  const demoOffAgain = await page.evaluate(() => ({
    enabled: document.querySelector('.stage')?.getAttribute('data-demo-enabled'),
    demo: document.querySelector('.stage')?.getAttribute('data-demo'),
  }))
  check('墨戏可一键停用', () => assert.ok(demoOffAgain.enabled === '0' && demoOffAgain.demo === 'off', JSON.stringify(demoOffAgain)))

  console.log('\n[指南]')
  await page.keyboard.press('h')
  await wait(400)
  const guideVisible = await page.evaluate(() => Boolean(document.querySelector('.guide[role="dialog"]')))
  check('H 键打开手势指南', () => assert.equal(guideVisible, true))
  const guideText = await page.evaluate(() => document.querySelector('.guide')?.innerText || '')
  check('指南包含手势、捏合、墨戏与降级说明', () =>
    assert.ok(
      guideText.includes('张开五指') &&
        guideText.includes('捏合') &&
        guideText.includes('墨戏') &&
        guideText.includes('降级') &&
        guideText.includes('不会上传') &&
        guideText.includes('落款'),
    ),
  )
  await page.keyboard.press('Escape')
  await wait(300)
  const guideClosed = await page.evaluate(() => !document.querySelector('.guide[role="dialog"]'))
  check('Esc 关闭指南', () => assert.equal(guideClosed, true))

  console.log('\n[落款明信片]')
  const sealEntry = await page.evaluate(() => {
    const seal = document.querySelector('.seal')
    return {
      tag: seal?.tagName,
      disabled: seal?.disabled,
      label: seal?.getAttribute('aria-label') || '',
    }
  })
  check(
    '朱印作为落款入口可用',
    () => assert.ok(sealEntry.tag === 'BUTTON' && sealEntry.disabled === false && sealEntry.label.includes('明信片'), JSON.stringify(sealEntry)),
  )

  await page.evaluate(() => document.querySelector('.seal')?.click())
  await page.waitForSelector('.postcard-image', { timeout: 15000 })
  await page.waitForFunction(
    () => {
      const image = document.querySelector('.postcard-image')
      return Boolean(image && image.complete && image.naturalWidth > 0)
    },
    { timeout: 15000, polling: 100 },
  )
  await wait(500)

  const postcardInfo = await page.evaluate(() => {
    const image = document.querySelector('.postcard-image')
    const link = document.querySelector('.postcard-save')
    const panel = document.querySelector('.postcard-panel')
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 160
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let lumaSum = 0
    let dark = 0
    let count = 0
    let rightInk = 0
    let rightCount = 0
    let redPixels = 0
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const index = (y * canvas.width + x) * 4
        const red = pixels[index]
        const green = pixels[index + 1]
        const blue = pixels[index + 2]
        const luma = red * 0.299 + green * 0.587 + blue * 0.114
        lumaSum += luma
        if (luma < 150) dark++
        if (x >= canvas.width * 0.72) {
          rightCount++
          if (luma < 140) rightInk++
        }
        if (red > 105 && red > green * 1.3 && red > blue * 1.3) redPixels++
        count++
      }
    }
    const rect = panel.getBoundingClientRect()
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      srcLength: image.src.length,
      isPng: image.src.startsWith('data:image/png;base64,'),
      filename: link?.getAttribute('download') || '',
      hrefLength: link?.getAttribute('href')?.length || 0,
      mean: lumaSum / count,
      darkRatio: dark / count,
      rightInkRatio: rightCount > 0 ? rightInk / rightCount : 0,
      redPixels,
      text: panel.innerText || '',
      panelWidth: Math.round(rect.width),
      panelHeight: Math.round(rect.height),
    }
  })

  check(
    '明信片为 1800×1200 的 PNG',
    () =>
      assert.ok(
        postcardInfo.width === 1800 && postcardInfo.height === 1200 && postcardInfo.isPng && postcardInfo.srcLength > 50000,
        `${postcardInfo.width}×${postcardInfo.height} · ${postcardInfo.srcLength} chars`,
      ),
  )
  check(
    '明信片有画心墨色与题跋日期',
    () =>
      assert.ok(
        postcardInfo.darkRatio > 0.005 &&
          postcardInfo.text.includes('题字落款') &&
          postcardInfo.text.includes('雪落千山静') &&
          postcardInfo.text.includes('本机合成'),
        `dark=${postcardInfo.darkRatio.toFixed(3)}`,
      ),
  )
  check(
    '明信片文件名带日期且可下载',
    () => assert.ok(/^ink-christmas-\d{8}\.png$/.test(postcardInfo.filename) && postcardInfo.hrefLength > 50000, postcardInfo.filename),
  )
  check(
    '题跋与朱印落在右侧版面',
    () =>
      assert.ok(
        postcardInfo.rightInkRatio > 0.005 && postcardInfo.redPixels > 30,
        `rightInk=${postcardInfo.rightInkRatio.toFixed(4)} red=${postcardInfo.redPixels}`,
      ),
  )

  const postcardDataUrl = await page.evaluate(() => document.querySelector('.postcard-image')?.src || '')
  const postcardBytes = Buffer.from(postcardDataUrl.split(',')[1] || '', 'base64')
  if (postcardBytes.length > 0) {
    await writeFile(path.join(artifactsDir, 'postcard.png'), postcardBytes)
  }
  const postcardShot = await screenshot(page, '13-postcard')

  const firstSrc = await page.evaluate(() => document.querySelector('.postcard-image')?.src.slice(-120) || '')
  await clickButton(page, '换一题')
  await wait(500)
  const cycled = await page.evaluate((previousTail) => {
    const image = document.querySelector('.postcard-image')
    const text = document.querySelector('.postcard-panel')?.innerText || ''
    return {
      changed: image?.src.slice(-120) !== previousTail,
      hasSecondCouplet: text.includes('墨染寒林瘦'),
      hasIndex: text.includes('其二'),
    }
  }, firstSrc)
  check('换一题可切换联语并重排题跋', () => assert.ok(cycled.changed && cycled.hasSecondCouplet && cycled.hasIndex, JSON.stringify(cycled)))

  await clickButton(page, '收卷')
  await wait(300)
  const postcardClosed = await page.evaluate(() => !document.querySelector('.postcard-panel'))
  check('收卷关闭明信片预览', () => assert.equal(postcardClosed, true))

  await page.keyboard.press('p')
  await page.waitForSelector('.postcard-image', { timeout: 15000 })
  await page.keyboard.press('Escape')
  await wait(300)
  const postcardEscClosed = await page.evaluate(() => !document.querySelector('.postcard-panel'))
  check('P 键落款、Esc 收卷', () => assert.equal(postcardEscClosed, true))

  console.log('\n[控件状态]')
  await clickButton(page, '旋转模式')
  const rotateOn = await page.evaluate(() => ({
    pressed: [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('旋转模式'))?.getAttribute('aria-pressed'),
    mode: document.querySelector('.camera-card .status')?.innerText.replace(/\s+/g, ' '),
  }))
  check('旋转模式可开启并反馈状态', () => assert.ok(rotateOn.pressed === 'true' && rotateOn.mode.includes('旋转'), `${rotateOn.pressed} / ${rotateOn.mode}`))
  await clickButton(page, '旋转模式')
  const rotateOff = await page.evaluate(
    () => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('旋转模式'))?.getAttribute('aria-pressed'),
  )
  check('旋转模式可关闭', () => assert.equal(rotateOff, 'false'))

  console.log('\n[摄像头 / MediaPipe]')
  await clickButton(page, '开启摄像头')
  try {
    await page.waitForFunction(
      () => document.querySelector('.camera-state')?.textContent?.trim() === '识别中',
      { timeout: 120000, polling: 300 },
    )
    await wait(1000)
    const cameraLive = await page.evaluate(() => {
      const video = document.querySelector('.camera-card video')
      return {
        state: document.querySelector('.camera-state')?.textContent?.trim(),
        videoWidth: video?.videoWidth || 0,
        videoHeight: video?.videoHeight || 0,
        error: document.querySelector('.camera-error')?.textContent?.trim() || '',
      }
    })
    check('摄像头进入识别状态', () => assert.equal(cameraLive.state, '识别中'))
    check('视频帧已就绪', () => assert.ok(cameraLive.videoWidth > 0 && cameraLive.videoHeight > 0, `${cameraLive.videoWidth}×${cameraLive.videoHeight}`))
    check('摄像头无错误提示', () => assert.equal(cameraLive.error, ''))
    const mediaLocal = mediaResponses.filter((item) => item.status === 200 && !item.url.includes('storage.googleapis.com'))
    const modelLoaded = mediaLocal.some((item) => item.url.includes('hand_landmarker.task'))
    const wasmLoaded = mediaLocal.some((item) => item.url.includes('vision_wasm'))
    check('本地手势模型已成功加载', () => assert.ok(modelLoaded, `${mediaLocal.length} 个本地媒体资源`))
    check('本地 MediaPipe wasm 已成功加载', () => assert.ok(wasmLoaded))
    await screenshot(page, '08-camera-live')
    await clickButton(page, '关闭摄像头')
    await wait(500)
    const cameraOff = await page.evaluate(() => document.querySelector('.camera-state')?.textContent?.trim())
    check('关闭摄像头后状态复位', () => assert.equal(cameraOff, '已关闭'))
  } catch (error) {
    record('摄像头 / MediaPipe 验证', false, error?.message || String(error))
    try {
      await screenshot(page, '08-camera-live')
    } catch {
      // 忽略截图失败
    }
  }

  console.log('\n[多尺寸预览]')
  await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1 })
  await wait(800)
  await screenshot(page, '09-tablet')

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await wait(800)
  await screenshot(page, '10-mobile')

  console.log('\n[手机端落款]')
  await page.keyboard.press('p')
  await page.waitForSelector('.postcard-image', { timeout: 20000 })
  await page.waitForFunction(
    () => {
      const image = document.querySelector('.postcard-image')
      return Boolean(image && image.complete && image.naturalWidth > 0)
    },
    { timeout: 15000, polling: 100 },
  )
  await wait(500)
  const mobilePostcard = await page.evaluate(() => {
    const panel = document.querySelector('.postcard-panel').getBoundingClientRect()
    const image = document.querySelector('.postcard-image').getBoundingClientRect()
    const actions = document.querySelector('.postcard-actions').getBoundingClientRect()
    return {
      viewport: { width: innerWidth, height: innerHeight },
      panel: { width: Math.round(panel.width), height: Math.round(panel.height), top: Math.round(panel.top), bottom: Math.round(panel.bottom) },
      image: { width: Math.round(image.width), height: Math.round(image.height) },
      actionsVisible: actions.height > 0 && actions.bottom <= innerHeight + 1,
      scrollWidth: document.documentElement.scrollWidth,
    }
  })
  check(
    '手机端明信片预览与操作完整可见',
    () =>
      assert.ok(
        mobilePostcard.panel.width <= mobilePostcard.viewport.width &&
          mobilePostcard.panel.top >= 0 &&
          mobilePostcard.panel.bottom <= mobilePostcard.viewport.height &&
          mobilePostcard.image.width <= mobilePostcard.panel.width &&
          mobilePostcard.actionsVisible &&
          mobilePostcard.scrollWidth <= mobilePostcard.viewport.width + 1,
        JSON.stringify(mobilePostcard),
      ),
  )
  await screenshot(page, '14-postcard-mobile')
  await page.keyboard.press('Escape')
  await wait(300)

  console.log('\n[降级：摄像头被拒绝]')
  const deniedPage = await browser.newPage()
  deniedPage.setDefaultTimeout(15000)
  const deniedErrors = []
  deniedPage.on('pageerror', (error) => deniedErrors.push(error.message))
  await deniedPage.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: () => Promise.reject(new DOMException('Permission denied by verify', 'NotAllowedError')),
    })
  })
  await deniedPage.goto(url, { waitUntil: 'load', timeout: 60000 })
  await waitForReady(deniedPage)
  await clickButton(deniedPage, '开启摄像头')
  await deniedPage.waitForFunction(
    () => document.querySelector('.camera-state')?.textContent?.trim() === '不可用',
    { timeout: 15000, polling: 200 },
  )
  const denied = await deniedPage.evaluate(() => ({
    state: document.querySelector('.camera-state')?.textContent?.trim(),
    card: document.querySelector('.camera-card')?.innerText || '',
    toast: document.querySelector('.toast')?.textContent?.trim() || '',
    fallback: document.querySelector('.camera-card .fallback')?.textContent?.trim() || '',
  }))
  check('摄像头拒绝后进入不可用状态', () => assert.equal(denied.state, '不可用'))
  check('摄像头错误有持续可见说明', () => assert.ok(denied.card.includes('权限被拒绝') || denied.toast.includes('权限被拒绝'), denied.toast))
  const deniedScene = await deniedPage.evaluate(() => document.querySelector('.stage')?.getAttribute('data-scene'))
  check('摄像头失败不会误判为 WebGL 降级', () => assert.equal(deniedScene, 'webgl'))
  check(
    '摄像头降级仍显示鼠标替代提示',
    () => assert.ok(denied.fallback.includes('鼠标') && denied.fallback.includes('触屏')),
  )
  check('降级页无未捕获异常', () => assert.deepEqual(deniedErrors, []))
  await deniedPage.screenshot({ path: path.join(shotsDir, '11-camera-fallback.png') })

  console.log('\n[降级：无 WebGL]')
  const noGlPage = await browser.newPage()
  noGlPage.setDefaultTimeout(15000)
  const noGlErrors = []
  noGlPage.on('pageerror', (error) => noGlErrors.push(error.message))
  await noGlPage.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function patched(type, ...args) {
      if (typeof type === 'string' && type.startsWith('webgl')) return null
      return original.call(this, type, ...args)
    }
  })
  await noGlPage.goto(url, { waitUntil: 'load', timeout: 60000 })
  await noGlPage.waitForSelector('.scene-fallback .fallback-note', { timeout: 15000 })
  await wait(500)
  const noGl = await noGlPage.evaluate(() => ({
    scene: document.querySelector('.stage')?.getAttribute('data-scene'),
    fallbackVisible: Boolean(document.querySelector('.scene-fallback')),
    reason: document.querySelector('.fallback-note')?.innerText || '',
    loadingHidden: document.querySelector('.loading')?.classList.contains('hidden'),
  }))
  check('无 WebGL 时切换到静态画卷', () => assert.equal(noGl.scene, 'fallback'))
  check('静态画卷可见且加载层已退场', () => assert.ok(noGl.fallbackVisible && noGl.loadingHidden))
  check('静态画卷展示降级原因', () => assert.ok(noGl.reason.includes('WebGL') || noGl.reason.includes('三维')))
  check('WebGL 降级无未捕获异常', () => assert.deepEqual(noGlErrors, []))
  await noGlPage.screenshot({ path: path.join(shotsDir, '12-webgl-fallback.png') })

  await wait(500)
  check('主页面无未捕获异常（最终）', () => assert.deepEqual(pageErrors, []))
  const unexpectedErrors = consoleErrors.filter(
    (text) => !text.includes('favicon') && !text.includes('DevTools') && !text.includes('Failed to load resource'),
  )
  check('主页面无 console.error', () => assert.deepEqual(unexpectedErrors, []))
  const realFailedRequests = failedRequests.filter((item) => !item.includes('favicon'))
  check('无资源请求失败', () => assert.deepEqual(realFailedRequests, []))

  const summary = (shot) => ({
    width: shot.width,
    height: shot.height,
    mean: Number(shot.mean.toFixed(2)),
    darkRatio: Number(shot.darkRatio.toFixed(4)),
    strongRatio: Number(shot.strongRatio.toFixed(4)),
    inkSpread: Number(shot.inkSpread.toFixed(4)),
    inkBoxArea: Number(shot.inkBoxArea.toFixed(4)),
    file: path.relative(root, shot.file),
  })
  const report = {
    url,
    chrome: chromePath,
    viewportTested: ['1440×900', '1024×768', '390×844'],
    metrics: {
      assembled: summary(assembled),
      dispersed: summary(dispersed),
      side: summary(side),
      top: summary(top),
      dragged: summary(dragged),
      scatterDelta: Number(scatterDelta.toFixed(2)),
      returnDelta: Number(returnDelta.toFixed(2)),
    },
    postcard: {
      width: postcardInfo.width,
      height: postcardInfo.height,
      mean: Number(postcardInfo.mean.toFixed(2)),
      darkRatio: Number(postcardInfo.darkRatio.toFixed(4)),
      filename: postcardInfo.filename,
      file: path.relative(root, postcardShot.file),
      artifact: path.relative(root, path.join(artifactsDir, 'postcard.png')),
    },
    mediaResponses,
    checks,
    pageErrors,
    consoleErrors,
    failedRequests,
    timestamp: new Date().toISOString(),
  }
  await writeFile(path.join(artifactsDir, 'verify-report.json'), JSON.stringify(report, null, 2), 'utf8')

  const failed = checks.filter((item) => !item.ok)
  console.log(`\n[verify] ${checks.length - failed.length}/${checks.length} 项通过`)
  console.log(`[verify] 截图：${path.relative(root, shotsDir)}/  报告：${path.relative(root, artifactsDir)}/verify-report.json`)
  if (failed.length > 0) {
    console.error(`\n[verify] 失败项：\n${failed.map((item) => ` - ${item.name}: ${item.details}`).join('\n')}`)
    process.exitCode = 1
  }
} finally {
  if (browser) await browser.close().catch(() => {})
  if (previewServer) {
    await new Promise((resolve) => {
      previewServer.httpServer.close(() => resolve())
      setTimeout(resolve, 3000)
    }).catch(() => {})
  }
}
