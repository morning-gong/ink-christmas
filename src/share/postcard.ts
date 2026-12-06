/**
 * 落款成卷：把当前三维画面裱进一张宣纸明信片。
 *
 * 版式固定为 1800 × 1200：
 *   左侧画心   1160 × 990，取自当前相机与聚散状态
 *   右侧题跋   竖排标题、联语、日期与朱印
 *   底部       一方小字款识
 *
 * 所有纸纹、笔触、印章都由 Canvas 现场生成，不读取图片或网络字体；
 * 生成过程完全在本机完成，不会上传画面。
 */

export interface Couplet {
  readonly first: string
  readonly second: string
  readonly title: string
}

export const COUPLETS: readonly Couplet[] = [
  { first: '雪落千山静', second: '灯明一树春', title: '雪夜' },
  { first: '墨染寒林瘦', second: '灯暖夜归人', title: '归人' },
  { first: '一念成形处', second: '一念散作烟', title: '聚散' },
  { first: '松风吹雪过', second: '金粟满枝头', title: '金粟' },
]

export const POSTCARD_WIDTH = 1800
export const POSTCARD_HEIGHT = 1200

export interface PostcardSceneRect {
  x: number
  y: number
  width: number
  height: number
}

export const POSTCARD_SCENE: PostcardSceneRect = {
  x: 84,
  y: 96,
  width: 1160,
  height: 990,
}

const INNER = 52
const FONT_STACK =
  '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", "Times New Roman", serif'
const SANS_STACK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif'

const DIGITS = '〇一二三四五六七八九'

export interface VerticalText {
  text: string
  x: number
  y: number
  size: number
  leading: number
}

export interface PostcardLayout {
  width: number
  height: number
  inner: number
  scene: PostcardSceneRect
  title: VerticalText
  subtitle: VerticalText
  poem: [VerticalText, VerticalText]
  divider: { x1: number; x2: number; y: number }
  date: { x: number; y: number; size: number; text: string }
  footer: { x: number; y: number; size: number; text: string }
  seal: { x: number; y: number; size: number }
  tagline: { x: number; y: number; size: number; text: string }
}

export function verticalGlyphs(text: string): string[] {
  return [...text]
}

export function coupletAt(index: number): Couplet {
  return COUPLETS[normalizeCoupletIndex(index)]
}

export function normalizeCoupletIndex(index: number): number {
  const safe = Number.isFinite(index) ? Math.trunc(index) : 0
  return ((safe % COUPLETS.length) + COUPLETS.length) % COUPLETS.length
}

function chineseNumber(value: number): string {
  if (value < 0 || value > 99) return String(value)
  if (value < 10) return DIGITS[value]
  const tens = Math.floor(value / 10)
  const ones = value % 10
  return `${tens === 1 ? '' : DIGITS[tens]}十${ones === 0 ? '' : DIGITS[ones]}`
}

function chineseYear(year: number): string {
  return String(year)
    .split('')
    .map((digit) => DIGITS[Number(digit)] ?? digit)
    .join('')
}

/** 例：2026-11-22 → 二〇二六年十一月二十二日 */
export function chineseDate(date: Date): string {
  return `${chineseYear(date.getFullYear())}年${chineseNumber(date.getMonth() + 1)}月${chineseNumber(date.getDate())}日`
}

/** 例：2026-11-22 → ink-christmas-20261122.png */
export function postcardFilename(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `ink-christmas-${date.getFullYear()}${month}${day}.png`
}

export function layoutPostcard(index: number, date: Date = new Date()): PostcardLayout {
  const couplet = coupletAt(index)
  return {
    width: POSTCARD_WIDTH,
    height: POSTCARD_HEIGHT,
    inner: INNER,
    scene: { ...POSTCARD_SCENE },
    title: { text: '墨境·圣诞', x: 1684, y: 150, size: 62, leading: 74 },
    subtitle: { text: 'INK CHRISTMAS', x: 1586, y: 158, size: 14, leading: 24 },
    poem: [
      { text: couplet.first, x: 1668, y: 590, size: 44, leading: 56 },
      { text: couplet.second, x: 1574, y: 590, size: 44, leading: 56 },
    ],
    divider: { x1: 1310, x2: 1716, y: 510 },
    date: { x: 1310, y: 910, size: 20, text: chineseDate(date) },
    footer: { x: 1310, y: 958, size: 12, text: 'INK CHRISTMAS' },
    seal: { x: 1596, y: 866, size: 84 },
    tagline: { x: 84, y: 1132, size: 19, text: '一念成形，一念成烟。' },
  }
}

/* ------------------------------------------------------------------ 纸 */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function random() {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function paintPaper(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rand: () => number,
): void {
  const base = ctx.createLinearGradient(0, 0, width, height)
  base.addColorStop(0, '#faf6ec')
  base.addColorStop(0.52, '#f3eee2')
  base.addColorStop(1, '#eae2d0')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, width, height)

  // 大块水渍
  for (let i = 0; i < 20; i++) {
    const x = rand() * width
    const y = rand() * height
    const radius = 80 + rand() * 380
    const warm = rand() > 0.45
    const wash = ctx.createRadialGradient(x, y, 0, x, y, radius)
    wash.addColorStop(0, warm ? 'rgba(156, 132, 94, 0.05)' : 'rgba(120, 118, 108, 0.04)')
    wash.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = wash
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }

  // 纸纤维
  ctx.lineWidth = 0.8
  for (let i = 0; i < 2200; i++) {
    const x = rand() * width
    const y = rand() * height
    const length = 12 + rand() * 74
    const angle = rand() * Math.PI * 2
    ctx.strokeStyle = `rgba(94, 80, 56, ${0.014 + rand() * 0.034})`
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length)
    ctx.stroke()
  }

  // 细颗粒
  for (let i = 0; i < 5200; i++) {
    const x = rand() * width
    const y = rand() * height
    ctx.fillStyle = `rgba(76, 64, 44, ${0.012 + rand() * 0.04})`
    ctx.fillRect(x, y, 1, 1)
  }
}

function drawBorders(ctx: CanvasRenderingContext2D, layout: PostcardLayout): void {
  const { width, height, inner } = layout
  ctx.save()
  ctx.strokeStyle = 'rgba(63, 51, 36, 0.32)'
  ctx.lineWidth = 1.4
  ctx.strokeRect(inner - 7.5, inner - 7.5, width - inner * 2 + 15, height - inner * 2 + 15)
  ctx.strokeStyle = 'rgba(63, 51, 36, 0.16)'
  ctx.lineWidth = 0.8
  ctx.strokeRect(inner + 0.5, inner + 0.5, width - inner * 2 - 1, height - inner * 2 - 1)

  // 四角小引线
  ctx.strokeStyle = 'rgba(163, 59, 46, 0.28)'
  ctx.lineWidth = 1.2
  const tick = 18
  const corners: Array<[number, number, number, number]> = [
    [inner + 8, inner + 8, 1, 1],
    [width - inner - 8, inner + 8, -1, 1],
    [inner + 8, height - inner - 8, 1, -1],
    [width - inner - 8, height - inner - 8, -1, -1],
  ]
  for (const [x, y, sx, sy] of corners) {
    ctx.beginPath()
    ctx.moveTo(x + sx * tick, y)
    ctx.lineTo(x, y)
    ctx.lineTo(x, y + sy * tick)
    ctx.stroke()
  }
  ctx.restore()
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  scene: PostcardSceneRect,
): void {
  // 画心下的托纸与柔影
  ctx.save()
  ctx.shadowColor = 'rgba(48, 37, 22, 0.24)'
  ctx.shadowBlur = 26
  ctx.shadowOffsetY = 10
  ctx.fillStyle = '#fbf7ee'
  ctx.fillRect(scene.x - 6, scene.y - 6, scene.width + 12, scene.height + 12)
  ctx.restore()

  ctx.drawImage(source, scene.x, scene.y, scene.width, scene.height)

  ctx.strokeStyle = 'rgba(60, 50, 38, 0.3)'
  ctx.lineWidth = 1.2
  ctx.strokeRect(scene.x + 0.5, scene.y + 0.5, scene.width - 1, scene.height - 1)
}

/* ------------------------------------------------------------------ 字 */

function drawVertical(
  ctx: CanvasRenderingContext2D,
  block: VerticalText,
  color: string,
  weight = 400,
): void {
  ctx.save()
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `${weight} ${block.size}px ${FONT_STACK}`
  verticalGlyphs(block.text).forEach((glyph, index) => {
    if (glyph === ' ') return
    ctx.fillText(glyph, block.x, block.y + index * block.leading)
  })
  ctx.restore()
}

function drawTracked(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  tracking: number,
  color: string,
  align: 'left' | 'center' | 'right' = 'left',
  weight = 400,
  font = SANS_STACK,
): void {
  ctx.save()
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `${weight} ${size}px ${font}`
  const glyphs = verticalGlyphs(text)
  const widths = glyphs.map((glyph) => ctx.measureText(glyph).width)
  const total = widths.reduce((sum, width) => sum + width, 0) + tracking * Math.max(0, glyphs.length - 1)
  let cursor = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x
  glyphs.forEach((glyph, index) => {
    ctx.fillText(glyph, cursor + widths[index] / 2, y)
    cursor += widths[index] + tracking
  })
  ctx.restore()
}

function drawSeal(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; size: number },
  rand: () => number,
): void {
  const { x, y, size } = rect
  ctx.save()
  ctx.translate(x + size / 2, y + size / 2)
  ctx.rotate(-0.055)
  ctx.globalAlpha = 0.9
  ctx.fillStyle = '#a33b2e'

  // 略带毛边的朱印轮廓
  const steps = 32
  ctx.beginPath()
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2
    const radiusX = size / 2 + (rand() - 0.5) * 2.4
    const radiusY = size / 2 + (rand() - 0.5) * 2.4
    const px = Math.cos(angle) * radiusX
    const py = Math.sin(angle) * radiusY
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fill()

  ctx.strokeStyle = 'rgba(247, 239, 225, 0.5)'
  ctx.lineWidth = 1.6
  ctx.strokeRect(-size / 2 + 7, -size / 2 + 7, size - 14, size - 14)

  ctx.fillStyle = '#f5ecdc'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `500 ${Math.round(size * 0.54)}px ${FONT_STACK}`
  ctx.fillText('墨', 0, 1)

  // 印泥缺墨的斑点
  ctx.fillStyle = 'rgba(244, 239, 228, 0.32)'
  for (let i = 0; i < 18; i++) {
    ctx.fillRect((rand() - 0.5) * size * 0.82, (rand() - 0.5) * size * 0.82, 1 + rand() * 2.2, 1 + rand() * 2.2)
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ 合成 */

export function drawPostcard(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  index: number,
  date: Date = new Date(),
): PostcardLayout {
  const layout = layoutPostcard(index, date)
  const rand = mulberry32(20251225)

  paintPaper(ctx, layout.width, layout.height, rand)
  drawBorders(ctx, layout)
  drawScene(ctx, source, layout.scene)

  drawVertical(ctx, layout.title, '#211e19', 500)
  drawVertical(ctx, layout.subtitle, 'rgba(95, 87, 73, 0.62)', 400)

  ctx.save()
  const line = ctx.createLinearGradient(layout.divider.x1, 0, layout.divider.x2, 0)
  line.addColorStop(0, 'rgba(63, 51, 36, 0.32)')
  line.addColorStop(0.72, 'rgba(63, 51, 36, 0.16)')
  line.addColorStop(1, 'rgba(63, 51, 36, 0)')
  ctx.strokeStyle = line
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(layout.divider.x1, layout.divider.y)
  ctx.lineTo(layout.divider.x2, layout.divider.y)
  ctx.stroke()
  ctx.restore()

  drawVertical(ctx, layout.poem[0], '#2a251e', 500)
  drawVertical(ctx, layout.poem[1], '#2a251e', 500)

  drawTracked(ctx, layout.date.text, layout.date.x, layout.date.y, layout.date.size, 1.5, 'rgba(80, 71, 58, 0.78)', 'left', 400, FONT_STACK)
  drawTracked(ctx, layout.footer.text, layout.footer.x, layout.footer.y, layout.footer.size, 5, 'rgba(95, 87, 73, 0.5)')

  drawSeal(ctx, layout.seal, rand)

  drawTracked(
    ctx,
    layout.tagline.text,
    layout.tagline.x,
    layout.tagline.y,
    layout.tagline.size,
    5,
    'rgba(80, 71, 58, 0.62)',
    'left',
    400,
    FONT_STACK,
  )

  return layout
}

export function composePostcard(
  source: CanvasImageSource,
  index: number,
  date: Date = new Date(),
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = POSTCARD_WIDTH
  canvas.height = POSTCARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布，明信片生成失败')
  drawPostcard(ctx, source, index, date)
  return canvas
}
