import * as THREE from 'three'

/**
 * 程序化生成水墨圣诞树的粒子目标位置。
 *
 * 五种粒子层共用同一个 Points 绘制调用，靠 aLayer 在片元着色器里区分笔法：
 *   0 主笔触（长条墨笔，带飞白）
 *   1 细针（松针意象的细密墨点）
 *   2 墨云（较大较淡的晕染团块）
 *   3 枝干（细而深的线条，撑起树的骨架）
 *   4 淡墨晕（最大最淡的湿墨铺底，给树身罩一层墨气）
 *
 * 生成顺序即绘制顺序：淡墨晕最先铺，枝干最后压住轮廓。
 *
 * 每颗粒子同时携带：
 *   position  聚形时的目标位置
 *   aScatter  散墨后的漂浮位置
 *   aSeed     随机数（决定错峰、扰动、笔触朝向）
 *   aSize/tone/layer/angle/opacity
 *
 * 除了树，粒子还要能凝成另外两种墨形（都由同一批粒子完成，不新增 draw call）：
 *   aCharm   姜饼人挂饰（金色饼干本体 + 糖霜 + 红蝴蝶结 + 金色挂环）的目标点（二指）
 *   aSnow    雪花的一片瓣的局部偏移（三指）
 *   aFlake   雪花中心与种子（三指下落与自旋）
 *   aTint    姜饼人形态下的墨色倾向：0 墨、1 朱、2 金、3 纸白、5 姜饼
 *   aPart    姜饼人形态下的部位：挂环 / 身体 / 手臂 / 腿 / 糖粉热气 / 吊绳
 */

export const TREE_LAYER = {
  stroke: 0,
  needle: 1,
  cloud: 2,
  branch: 3,
  wash: 4,
} as const

/** 墨形取色的倾向，供片元着色器选色 */
export const INK_TINT = {
  ink: 0,
  red: 1,
  gold: 2,
  paper: 3,
  /** 姜饼：烤过的暖黄饼干本体 */
  biscuit: 5,
} as const

/** 姜饼人形态的部位，顶点着色器据此做吊挂摆荡与糖粉升腾 */
export const INK_PART = {
  none: 0,
  /** 顶上的金色挂环（金属扣），不随身体摆动 */
  ring: 1,
  body: 2,
  arm: 3,
  leg: 4,
  /** 从饼身上升的暖金糖粉，飘到顶就化进纸里 */
  glow: 5,
  /** 穿过挂环的吊绳，跟身体一起走 */
  ribbon: 6,
} as const

export interface InkTreeOptions {
  count: number
  height: number
  radius: number
  seed?: number
}

export interface InkTreeGeometry {
  geometry: THREE.BufferGeometry
  count: number
}

const TAU = Math.PI * 2
const TIERS = 9
const BASE_Y = 0.1

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function random() {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

export function buildInkTree(options: InkTreeOptions): InkTreeGeometry {
  const { count, height: H, radius: R } = options
  const rand = mulberry32(options.seed ?? 20251225)

  const positions = new Float32Array(count * 3)
  const scatter = new Float32Array(count * 3)
  const seeds = new Float32Array(count * 4)
  const sizes = new Float32Array(count)
  const tones = new Float32Array(count)
  const layers = new Float32Array(count)
  const angles = new Float32Array(count)
  const opacities = new Float32Array(count)

  const centerY = H * 0.52
  const radiusAt = (t: number) => R * Math.pow(Math.max(0, 1 - t), 0.86)
  // 每一层都像一笔由外向内收的松枝：层底外张、层顶收窄，于是轮廓出现阶梯
  const tierRadius = (tier: number, u: number) => radiusAt(tier / TIERS) * (1 - 0.5 * u)

  let index = 0

  const push = (
    x: number,
    y: number,
    z: number,
    size: number,
    tone: number,
    layer: number,
    angle: number,
    opacity: number,
  ) => {
    if (index >= count) return
    const i3 = index * 3
    positions[i3] = x
    positions[i3 + 1] = y
    positions[i3 + 2] = z

    // 散墨目标：绕树心的球壳，横向更铺开，整体略抬升；
    // 淡墨晕走得更远，散开后化成一团墨气而不是碎点。
    const u = rand() * 2 - 1
    const phi = rand() * TAU
    const sq = Math.sqrt(Math.max(0, 1 - u * u))
    const far = layer === TREE_LAYER.wash ? 1.45 : layer === TREE_LAYER.cloud ? 1.2 : 1
    const distance = (1.4 + Math.pow(rand(), 0.65) * 3.4) * far
    let sx = sq * Math.cos(phi) * 1.35
    let sy = u * 0.9 + 0.34
    let sz = sq * Math.sin(phi) * 1.35
    const len = Math.hypot(sx, sy, sz) || 1
    const k = distance / len
    sx *= k
    sy *= k
    sz *= k
    scatter[i3] = sx
    scatter[i3 + 1] = Math.max(0.14, centerY + sy)
    scatter[i3 + 2] = sz

    const s4 = index * 4
    seeds[s4] = rand()
    seeds[s4 + 1] = rand()
    seeds[s4 + 2] = rand()
    seeds[s4 + 3] = rand()

    sizes[index] = size
    tones[index] = clamp01(tone)
    layers[index] = layer
    angles[index] = angle
    opacities[index] = clamp01(opacity)
    index++
  }

  // 水量偏重：湿墨铺底与墨云占比提高，实墨笔触让位给洇开的水痕，
  // 观感从“一堆墨点”偏向“纸上一团还没干的水墨”。
  const shares: Array<[number, number]> = [
    [TREE_LAYER.wash, 0.075],
    [TREE_LAYER.cloud, 0.1],
    [TREE_LAYER.needle, 0.285],
    [TREE_LAYER.stroke, 0.37],
    [TREE_LAYER.branch, 0.17],
  ]

  for (let li = 0; li < shares.length; li++) {
    const [layer, share] = shares[li]
    const n = li === shares.length - 1 ? count - index : Math.floor(count * share)

    for (let k = 0; k < n; k++) {
      if (layer === TREE_LAYER.wash) {
        // 淡墨晕：沿树身铺一层大而极淡的湿墨，给轮廓后面罩上墨气
        const tier = Math.min(TIERS - 1, Math.floor(Math.pow(rand(), 0.85) * TIERS))
        const u = 0.04 + rand() * 0.92
        const t = Math.min(0.99, (tier + u) / TIERS)
        const rMax = radiusAt(t)
        const ang = rand() * TAU
        const rr = rMax * (0.35 + rand() * 0.9)
        push(
          Math.cos(ang) * rr,
          BASE_Y + t * (H - BASE_Y) - rand() * 0.16,
          Math.sin(ang) * rr,
          0.3 + rand() * 0.62,
          0.03 + rand() * 0.2,
          layer,
          rand() * TAU,
          0.032 + rand() * 0.05,
        )
      } else if (layer === TREE_LAYER.stroke) {
        const tier = Math.min(TIERS - 1, Math.floor(Math.pow(rand(), 1.3) * TIERS))
        const u = 0.08 + rand() * 0.84
        const t = Math.min(0.985, (tier + u) / TIERS)
        const rMax = tierRadius(tier, u) * (0.93 + rand() * 0.09)
        const ang = rand() * TAU
        const rr = rMax * (0.5 + 0.5 * Math.pow(rand(), 0.55))
        const droop = (rr / (rMax + 1e-4)) * (0.03 + rand() * 0.07)
        push(
          Math.cos(ang) * rr,
          BASE_Y + t * (H - BASE_Y) - droop,
          Math.sin(ang) * rr,
          0.058 + rand() * 0.12,
          0.34 + (1 - rr / (rMax + 1e-4)) * 0.34 + rand() * 0.18,
          layer,
          ang + (rand() - 0.5) * 1.6,
          0.18 + rand() * 0.26,
        )
      } else if (layer === TREE_LAYER.needle) {
        const tier = Math.min(TIERS - 1, Math.floor(Math.pow(rand(), 1.15) * TIERS))
        const u = 0.12 + rand() * 0.78
        const t = Math.min(0.985, (tier + u) / TIERS)
        const rMax = tierRadius(tier, u) * (0.95 + rand() * 0.1)
        const ang = rand() * TAU
        const rr = rMax * (0.68 + 0.32 * rand())
        push(
          Math.cos(ang) * rr,
          BASE_Y + t * (H - BASE_Y) - rand() * 0.08,
          Math.sin(ang) * rr,
          0.018 + rand() * 0.036,
          0.22 + rand() * 0.42,
          layer,
          rand() * TAU,
          0.13 + rand() * 0.24,
        )
      } else if (layer === TREE_LAYER.cloud) {
        const t = Math.pow(rand(), 0.8) * 0.95
        const rMax = radiusAt(t)
        const ang = rand() * TAU
        const rr = rMax * (0.85 + rand() * 0.5)
        push(
          Math.cos(ang) * rr,
          BASE_Y + t * (H - BASE_Y) - rand() * 0.12,
          Math.sin(ang) * rr,
          0.26 + rand() * 0.56,
          0.05 + rand() * 0.2,
          layer,
          rand() * TAU,
          0.024 + rand() * 0.044,
        )
      } else {
        const tier = Math.min(TIERS - 1, Math.floor(rand() * TIERS))
        const u = 0.18 + rand() * 0.56
        const t = Math.min(0.96, (tier + u) / TIERS)
        const ang = rand() * TAU
        const isTrunk = rand() < 0.28
        if (isTrunk) {
          const rr = rand() * 0.07
          push(
            Math.cos(ang) * rr,
            BASE_Y + rand() * (H - BASE_Y) * 0.78,
            Math.sin(ang) * rr,
            0.034 + rand() * 0.055,
            0.68 + rand() * 0.32,
            layer,
            ang + TAU / 2,
            0.4 + rand() * 0.26,
          )
        } else {
          const len = tierRadius(tier, u) * (0.8 + rand() * 0.55)
          const reach = rand()
          const rr = len * reach
          const droop = reach * reach * (0.08 + rand() * 0.16)
          push(
            Math.cos(ang) * rr,
            BASE_Y + t * (H - BASE_Y) - droop,
            Math.sin(ang) * rr,
            0.034 + rand() * 0.07,
            0.55 + rand() * 0.35,
            layer,
            ang + (rand() - 0.5) * 0.35,
            0.36 + rand() * 0.26,
          )
        }
      }
    }
  }

  // 极端情况下补满
  while (index < count) {
    push(0, BASE_Y + rand() * H, 0, 0.03, 0.5, TREE_LAYER.needle, rand() * TAU, 0.4)
  }

  const targets = buildFormTargets(count, options.seed ?? 20251225)

  const geometry = new THREE.BufferGeometry()
  // Pack the four brush properties into one vertex slot on mobile GPUs.
  const brushes = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    brushes[i * 4] = sizes[i]
    brushes[i * 4 + 1] = tones[i]
    brushes[i * 4 + 2] = angles[i]
    brushes[i * 4 + 3] = opacities[i]
  }
  geometry.setAttribute('aBrush', new THREE.BufferAttribute(brushes, 4))
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aScatter', new THREE.BufferAttribute(scatter, 3))
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.setAttribute('aTone', new THREE.BufferAttribute(tones, 1))
  geometry.setAttribute('aLayer', new THREE.BufferAttribute(layers, 1))
  geometry.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1))
  geometry.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1))
  geometry.setAttribute('aCharm', new THREE.BufferAttribute(targets.charm, 3))
  geometry.setAttribute('aTint', new THREE.BufferAttribute(targets.tint, 1))
  geometry.setAttribute('aPart', new THREE.BufferAttribute(targets.part, 1))
  geometry.setAttribute('aFlake', new THREE.BufferAttribute(targets.flake, 4))
  geometry.setAttribute('aSnow', new THREE.BufferAttribute(targets.snow, 3))
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, H * 0.55, 0), 12)

  return { geometry, count }
}

interface FormTargets {
  charm: Float32Array
  tint: Float32Array
  part: Float32Array
  flake: Float32Array
  snow: Float32Array
}

/**
 * 姜饼人挂饰的挂点。整只饼以这枚金色圆环为轴摆荡，
 * 位置放在树梢高度，看起来像从树枝上吊下来的一枚圣诞挂饰。
 */
const CHARM_ANCHOR = { x: 0, y: 2.36 } as const
/** 饼身所在的前后层：挂环在后、吊绳居中、饼身在前，吊挂关系才读得出来 */
const CHARM_Z = 0.16
const FLAKES = 84

/**
 * 第二 / 第三形态的目标点云。
 *
 * 姜饼人是「剪影粒子」：脑袋、身体、手脚各是一块形状，粒子按权重撒进去；
 * 金色圆环 + 红吊绳构成吊挂结构，白色糖霜（头顶花纹、笑口、袖口、脚口）与
 * 朱红蝴蝶结、三颗糖豆纽扣、彩色糖针负责把「烤饼干」的细节读出来。
 * 雪花是八十四片六角结晶，每颗粒子属于某一片花瓣，局部坐标先随机定向，
 * 下落与自旋交给顶点着色器。
 */
function buildFormTargets(count: number, seed: number): FormTargets {
  const rand = mulberry32((seed ^ 0x9e3779b9) >>> 0)
  const charm = new Float32Array(count * 3)
  const tint = new Float32Array(count)
  const part = new Float32Array(count)
  const flake = new Float32Array(count * 4)
  const snow = new Float32Array(count * 3)

  const TAU = Math.PI * 2

  const disc = (cx: number, cy: number, r: number): [number, number] => {
    const a = rand() * TAU
    const rr = r * Math.sqrt(rand())
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]
  }
  const ellipse = (cx: number, cy: number, rx: number, ry: number, lower = false): [number, number] => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const x = cx + (rand() * 2 - 1) * rx
      const y = cy + (rand() * 2 - 1) * ry
      const nx = (x - cx) / rx
      const ny = (y - cy) / ry
      if (nx * nx + ny * ny <= 1 && (!lower || y <= cy)) return [x, y]
    }
    return [cx, cy]
  }
  const band = (x0: number, x1: number, y0: number, y1: number): [number, number] => [
    x0 + rand() * (x1 - x0),
    y0 + rand() * (y1 - y0),
  ]
  const capsule = (ax: number, ay: number, bx: number, by: number, r: number): [number, number] => {
    const t = rand()
    const px = ax + (bx - ax) * t
    const py = ay + (by - ay) * t
    const a = rand() * TAU
    const rr = r * Math.sqrt(rand())
    return [px + Math.cos(a) * rr, py + Math.sin(a) * rr]
  }

  interface PartSampler {
    weight: number
    tint: number
    part: number
    sample: () => [number, number, number]
  }
  const parts: PartSampler[] = []
  const add = (
    weight: number,
    tintValue: number,
    partId: number,
    sample: () => [number, number, number],
  ): void => {
    parts.push({ weight, tint: tintValue, part: partId, sample })
  }

  /* ---- 吊挂结构：金色金属圆环 + 朱红吊绳 ---- */
  const ring = (): [number, number, number] => {
    // 圆环用一个细环带采样：半径固定、角度均匀，远看就是一枚扣在吊绳上的金环
    const a = rand() * TAU
    const rr = 0.105 + (rand() - 0.5) * 0.016
    return [
      CHARM_ANCHOR.x + Math.cos(a) * rr,
      CHARM_ANCHOR.y + Math.sin(a) * rr * 1.05,
      CHARM_Z - 0.15 + (rand() - 0.5) * 0.03,
    ]
  }
  const ribbon = (): [number, number, number] => {
    // 吊绳从圆环下沿垂到头顶，略微收窄，像一根打了结的细绸带
    const t = rand()
    const [x, y] = band(-0.022 - t * 0.006, 0.022 + t * 0.006, CHARM_ANCHOR.y - 0.26, CHARM_ANCHOR.y - 0.05)
    return [x, y, CHARM_Z - 0.06 + (rand() - 0.5) * 0.03]
  }
  const backdrop = (): [number, number, number] => [
    (rand() * 2 - 1) * 0.95,
    rand() * 2.6,
    -1.1 - rand() * 0.6,
  ]

  add(0.026, INK_TINT.gold, INK_PART.ring, ring)
  add(0.014, INK_TINT.red, INK_PART.ribbon, ribbon)
  add(0.025, INK_TINT.ink, INK_PART.none, backdrop)

  /* ---- 姜饼人：饼干剪影分块 ---- */
  // 一只正面朝镜头的小姜饼人：圆脑袋、圆身子、四根短粗的手脚。
  // 全部用椭圆 / 胶囊采样，边缘柔和，凝形后不会读成几何体。
  const head = (): [number, number, number] => {
    const [x, y] = disc(0, 1.94, 0.235)
    return [x, y, CHARM_Z + (rand() - 0.5) * 0.16]
  }
  /** 头顶的糖霜花纹：沿上半个圆压一道白糖霜，像挤出来的花边 */
  const icingHair = (): [number, number, number] => {
    const a = 0.42 + rand() * (Math.PI - 0.84)
    const r = 0.213 + (rand() - 0.5) * 0.062
    return [Math.cos(a) * r, 1.94 + Math.sin(a) * r, CHARM_Z + 0.06 + (rand() - 0.5) * 0.06]
  }
  /** 笑口：下半圆的一段弧，读起来是笑而不是一个圆圈 */
  const smile = (): [number, number, number] => {
    const a = -2.45 + rand() * 1.55
    const r = 0.126 + (rand() - 0.5) * 0.038
    return [Math.cos(a) * r, 1.935 + Math.sin(a) * r, CHARM_Z + 0.07 + (rand() - 0.5) * 0.05]
  }
  const eyes = (): [number, number, number] => {
    const side = rand() < 0.5 ? -1 : 1
    const [x, y] = disc(side * 0.09, 1.978, 0.034)
    return [x, y, CHARM_Z + 0.08 + (rand() - 0.5) * 0.04]
  }
  const torso = (): [number, number, number] => {
    const [x, y] = ellipse(0, 1.42, 0.245, 0.3)
    return [x, y, CHARM_Z + (rand() - 0.5) * 0.2]
  }
  /** 蝴蝶结：两片朱红饼角 + 中间一枚小结 */
  const bow = (): [number, number, number] => {
    const side = rand() < 0.5 ? -1 : 1
    const [x, y] = ellipse(side * 0.085, 1.7, 0.08, 0.058)
    return [x, y, CHARM_Z + 0.09 + (rand() - 0.5) * 0.06]
  }
  const bowKnot = (): [number, number, number] => {
    const [x, y] = band(-0.032, 0.032, 1.665, 1.735)
    return [x, y, CHARM_Z + 0.11 + (rand() - 0.5) * 0.04]
  }
  const armLeft = (): [number, number, number] => {
    const [x, y] = capsule(-0.21, 1.56, -0.54, 1.5, 0.075)
    return [x, y, CHARM_Z + (rand() - 0.5) * 0.16]
  }
  const armRight = (): [number, number, number] => {
    const [x, y] = capsule(0.21, 1.56, 0.54, 1.5, 0.075)
    return [x, y, CHARM_Z + (rand() - 0.5) * 0.16]
  }
  const legLeft = (): [number, number, number] => {
    const [x, y] = capsule(-0.105, 1.15, -0.29, 0.8, 0.085)
    return [x, y, CHARM_Z + (rand() - 0.5) * 0.18]
  }
  const legRight = (): [number, number, number] => {
    const [x, y] = capsule(0.105, 1.15, 0.29, 0.8, 0.085)
    return [x, y, CHARM_Z + (rand() - 0.5) * 0.18]
  }
  /** 手腕 / 脚腕上的白糖霜：饼干挂饰最典型的一圈白边 */
  const cuffLeft = (): [number, number, number] => {
    const [x, y] = disc(-0.545, 1.495, 0.058)
    return [x, y, CHARM_Z + 0.035 + (rand() - 0.5) * 0.1]
  }
  const cuffRight = (): [number, number, number] => {
    const [x, y] = disc(0.545, 1.495, 0.058)
    return [x, y, CHARM_Z + 0.035 + (rand() - 0.5) * 0.1]
  }
  const ankleLeft = (): [number, number, number] => {
    const [x, y] = disc(-0.3, 0.785, 0.066)
    return [x, y, CHARM_Z + 0.035 + (rand() - 0.5) * 0.1]
  }
  const ankleRight = (): [number, number, number] => {
    const [x, y] = disc(0.3, 0.785, 0.066)
    return [x, y, CHARM_Z + 0.035 + (rand() - 0.5) * 0.1]
  }
  /** 三颗糖豆纽扣：朱红 - 金 - 朱红，顺着前襟排下来 */
  const buttonTop = (): [number, number, number] => {
    const [x, y] = disc(0, 1.545, 0.036)
    return [x, y, CHARM_Z + 0.12 + (rand() - 0.5) * 0.04]
  }
  const buttonMid = (): [number, number, number] => {
    const [x, y] = disc(0, 1.445, 0.034)
    return [x, y, CHARM_Z + 0.12 + (rand() - 0.5) * 0.04]
  }
  const buttonLow = (): [number, number, number] => {
    const [x, y] = disc(0, 1.345, 0.032)
    return [x, y, CHARM_Z + 0.12 + (rand() - 0.5) * 0.04]
  }
  /** 彩色糖针：撒在饼身与脑袋表面的细碎小点 */
  const sprinkle = (): [number, number, number] => {
    const onHead = rand() < 0.38
    const [x, y] = onHead ? disc(0, 1.94, 0.2) : ellipse(0, 1.42, 0.215, 0.265)
    return [x, y, CHARM_Z + 0.125 + (rand() - 0.5) * 0.03]
  }
  /** 糖粉热气：暖金小点从饼身缓缓升起，飘到顶就化进纸里 */
  const glow = (): [number, number, number] => {
    const puff = Math.floor(rand() * 3)
    return [
      (rand() * 2 - 1) * (0.52 + puff * 0.12),
      0.72 + puff * 0.46 + rand() * 0.34,
      CHARM_Z + (rand() * 2 - 1) * 0.34,
    ]
  }

  add(0.05, INK_TINT.biscuit, INK_PART.body, head)
  add(0.082, INK_TINT.biscuit, INK_PART.body, torso)
  add(0.033, INK_TINT.biscuit, INK_PART.arm, armLeft)
  add(0.033, INK_TINT.biscuit, INK_PART.arm, armRight)
  add(0.035, INK_TINT.biscuit, INK_PART.leg, legLeft)
  add(0.035, INK_TINT.biscuit, INK_PART.leg, legRight)
  add(0.03, INK_TINT.paper, INK_PART.body, icingHair)
  add(0.016, INK_TINT.paper, INK_PART.body, smile)
  add(0.009, INK_TINT.paper, INK_PART.arm, cuffLeft)
  add(0.009, INK_TINT.paper, INK_PART.arm, cuffRight)
  add(0.01, INK_TINT.paper, INK_PART.leg, ankleLeft)
  add(0.01, INK_TINT.paper, INK_PART.leg, ankleRight)
  add(0.009, INK_TINT.ink, INK_PART.body, eyes)
  add(0.028, INK_TINT.red, INK_PART.body, bow)
  add(0.007, INK_TINT.red, INK_PART.body, bowKnot)
  add(0.008, INK_TINT.red, INK_PART.body, buttonTop)
  add(0.008, INK_TINT.gold, INK_PART.body, buttonMid)
  add(0.008, INK_TINT.red, INK_PART.body, buttonLow)
  add(0.018, INK_TINT.red, INK_PART.body, sprinkle)
  add(0.016, INK_TINT.gold, INK_PART.body, sprinkle)
  add(0.05, INK_TINT.gold, INK_PART.glow, glow)

  const totalWeight = parts.reduce((sum, item) => sum + item.weight, 0)

  // 挂饰的目标点直接按世界尺度生成，不再整体缩放：
  // 这样着色器里的摆荡轴心（挂环）能和几何位置一一对上。
  for (let i = 0; i < count; i++) {
    let roll = rand() * totalWeight
    let chosen = parts[parts.length - 1]
    for (const item of parts) {
      roll -= item.weight
      if (roll <= 0) {
        chosen = item
        break
      }
    }
    const [x, y, z] = chosen.sample()
    const i3 = i * 3
    charm[i3] = x
    charm[i3 + 1] = y
    charm[i3 + 2] = z
    tint[i] = chosen.tint
    part[i] = chosen.part
  }

  /* ---- 雪花：三十六片六角结晶，均匀铺满画面 ---- */
  const flakeRand = mulberry32((seed ^ 0x51ed270b) >>> 0)
  const centers: Array<{ x: number; y: number; z: number; seed: number; size: number }> = []
  const cols = 12
  for (let i = 0; i < FLAKES; i++) {
    const col = i % cols
    const row = Math.floor(i / cols)
    centers.push({
      x: -3.8 + col * 0.7 + (flakeRand() - 0.5) * 0.42,
      y: 0.75 + row * 0.78 + (flakeRand() - 0.5) * 0.42,
      z: (flakeRand() * 2 - 1) * 2.3,
      seed: flakeRand(),
      size: 0.4 + flakeRand() * 0.22,
    })
  }

  for (let i = 0; i < count; i++) {
    const center = centers[i % FLAKES]
    // 花瓣编号按“同一片雪花内轮转”分配，六条主枝的粒子数才均匀
    const arm = Math.floor(i / FLAKES) % 6
    const baseAngle = (arm / 6) * TAU + (rand() - 0.5) * 0.04
    const roll = rand()
    let lx = 0
    let ly = 0
    if (roll < 0.7) {
      const t = 0.1 + rand() * 0.9
      lx = Math.cos(baseAngle) * center.size * t
      ly = Math.sin(baseAngle) * center.size * t
    } else if (roll < 0.92) {
      // 侧枝：沿主枝固定几处向两侧斜伸，末端更短，像真正的六角结晶
      const stops = [0.38, 0.58, 0.76]
      const t = stops[Math.floor(rand() * stops.length)]
      const side = rand() < 0.5 ? 1 : -1
      const twigAngle = baseAngle + side * (Math.PI / 3) * (0.75 + rand() * 0.25)
      const len = center.size * (1 - t) * (0.42 + rand() * 0.3)
      lx = Math.cos(baseAngle) * center.size * t + Math.cos(twigAngle) * len
      ly = Math.sin(baseAngle) * center.size * t + Math.sin(twigAngle) * len
    } else {
      const t = 0.96 + rand() * 0.08
      const tipAngle = baseAngle + (rand() - 0.5) * 0.12
      lx = Math.cos(tipAngle) * center.size * t
      ly = Math.sin(tipAngle) * center.size * t
    }

    // 每片雪花整体一个朝向：先绕 X 倾，再绕 Y 转
    const tilt = (center.seed * 2 - 1) * 1.25
    const yaw = center.seed * TAU * 1.7
    const lz = (rand() - 0.5) * 0.02
    const ct = Math.cos(tilt)
    const st = Math.sin(tilt)
    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    const ry = ly * ct - lz * st
    const rz = ly * st + lz * ct
    const rx = lx * cy + rz * sy
    const rz2 = -lx * sy + rz * cy

    const i3 = i * 3
    snow[i3] = rx
    snow[i3 + 1] = ry
    snow[i3 + 2] = rz2

    const f4 = i * 4
    flake[f4] = center.x
    flake[f4 + 1] = center.y
    flake[f4 + 2] = center.z
    flake[f4 + 3] = center.seed
  }

  return { charm, tint, part, flake, snow }
}

export interface GoldGeometry {
  geometry: THREE.BufferGeometry
  count: number
}

/**
 * 树顶的淡金星辰 + 飘浮金点。
 * 星辰是五芒的两臂笔触，用拉长的金点拼出来，避免塑料感。
 */
export function buildGold(height: number, radius: number): GoldGeometry {
  const rand = mulberry32(990131)
  const starCount = 240
  const moteCount = 84
  const haloCount = 16
  const count = starCount + moteCount + haloCount

  const positions = new Float32Array(count * 3)
  const seeds = new Float32Array(count * 4)
  const sizes = new Float32Array(count)

  const starY = height + 0.16
  const starR = 0.34

  for (let i = 0; i < starCount; i++) {
    const arm = Math.floor(rand() * 5)
    const base = (arm / 5) * TAU - Math.PI / 2
    const t = Math.pow(rand(), 0.8)
    const width = (1 - t) * 0.055
    const jitterA = (rand() - 0.5) * width
    const jitterR = (rand() - 0.5) * 0.024
    const a = base + jitterA * 6
    const r = t * starR + jitterR
    const i3 = i * 3
    positions[i3] = Math.cos(a) * r
    positions[i3 + 1] = starY + Math.sin(a) * r
    positions[i3 + 2] = (rand() - 0.5) * 0.1

    const s4 = i * 4
    seeds[s4] = rand()
    seeds[s4 + 1] = rand()
    seeds[s4 + 2] = rand()
    seeds[s4 + 3] = rand()
    sizes[i] = 0.03 + rand() * 0.055
  }

  for (let j = 0; j < moteCount; j++) {
    const i = starCount + j
    const t = rand()
    const ang = rand() * TAU
    const r = radius * (0.15 + rand() * 0.75) * (1 - t * 0.7)
    const i3 = i * 3
    positions[i3] = Math.cos(ang) * r
    positions[i3 + 1] = BASE_Y + t * (height - BASE_Y) * 0.94
    positions[i3 + 2] = Math.sin(ang) * r

    const s4 = i * 4
    seeds[s4] = rand()
    seeds[s4 + 1] = rand()
    seeds[s4 + 2] = rand()
    seeds[s4 + 3] = rand()
    sizes[i] = 0.018 + rand() * 0.03
  }

  // 星星外圈的一层淡金晕，让树顶在纸上“亮”起来，而不是一枚硬邦邦的图形
  for (let k = 0; k < haloCount; k++) {
    const i = starCount + moteCount + k
    const ang = (k / haloCount) * TAU + rand() * 0.3
    const r = starR * (0.55 + rand() * 0.5)
    const i3 = i * 3
    positions[i3] = Math.cos(ang) * r
    positions[i3 + 1] = starY + Math.sin(ang) * r * 0.9
    positions[i3 + 2] = (rand() - 0.5) * 0.14

    const s4 = i * 4
    seeds[s4] = rand()
    seeds[s4 + 1] = rand()
    seeds[s4 + 2] = rand()
    seeds[s4 + 3] = rand()
    sizes[i] = 0.22 + rand() * 0.3
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height * 0.6, 0), 10)

  return { geometry, count }
}
