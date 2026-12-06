/**
 * Capture the dispersed ("山水") state for visual iteration.
 *
 *   node scripts/capture-landscape.mjs [out.png] [width] [height] [seconds]
 *
 * Requires the dev server (`npm run dev`) or any URL via INK_URL.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(process.argv[2] || path.join(root, 'artifacts/landscape.png'))
const width = Number(process.argv[3] || 1600)
const height = Number(process.argv[4] || 900)
const settle = Number(process.argv[5] || 4.5)
const url = process.env.INK_URL || 'http://127.0.0.1:5183/'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean).find((p) => existsSync(p))

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  defaultViewport: { width, height, deviceScaleFactor: 1 },
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--hide-scrollbars',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--window-size=' + width + ',' + height,
  ],
})

const page = await browser.newPage()
page.setDefaultTimeout(40000)
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console]', m.text())
})

await page.goto(url, { waitUntil: 'networkidle2' })
await page.waitForSelector('.stage', { timeout: 30000 })
await wait(2500)

// Stop the idle demo so it cannot yank the ink back into the tree mid-capture.
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find((b) =>
    (b.textContent || '').trim().startsWith('墨戏'),
  )
  if (button?.getAttribute('aria-pressed') === 'true') button.click()
})
await wait(300)

// Hide the HTML chrome so the painting fills the frame.
if (process.env.INK_NO_UI !== '0') {
  await page.addStyleTag({
    content:
      '.masthead,.controls,.dock,.gesture-card,.toast,.tip,.hint,.hints,.footer,.seal{opacity:0!important;visibility:hidden!important}' + (process.env.INK_HIDE_PAPER ? ',.grain,.vignette{display:none!important}' : ''),
  })
}

await page.keyboard.press('Space')
await page.waitForFunction(
  () => Number(document.querySelector('.stage')?.getAttribute('data-morph') || 0) > 0.995,
  { timeout: 40000, polling: 100 },
)
console.log('[capture] dispersed, settling', settle, 's')
await wait(settle * 1000)

await page.screenshot({ path: out, type: 'png' })
console.log('[capture] wrote', out)

await browser.close()
