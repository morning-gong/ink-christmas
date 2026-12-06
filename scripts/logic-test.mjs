/**
 * 轻量逻辑测试：不引入测试框架，直接把关键 TS 模块转译成 ESM 后运行。
 * 覆盖手势状态机（保持、冷却、三视图、旋转、置信度）与粒子几何生成。
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import ts from 'typescript'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempDir = path.join(root, '.tmp-tests')

async function transpile(relativePath, targetName) {
  const source = await readFile(path.join(root, relativePath), 'utf8')
  const output = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      verbatimModuleSyntax: false,
      isolatedModules: true,
    },
    fileName: relativePath,
  }).outputText
  await writeFile(path.join(tempDir, targetName), output, 'utf8')
}

function observation(pose, confidence = 0.9, palm = { x: 0.5, y: 0.5 }, pinchGap = pose === 'pinch' ? 0.2 : 1.1) {
  return {
    pose,
    confidence,
    palm: { ...palm },
    palmSize: 0.15,
    spread: 1.4,
    openness: pose === 'open' ? 0.9 : pose === 'fist' ? 0.1 : pose === 'pinch' ? 0.3 : 0.5,
    pinchGap,
    landmarks: [],
  }
}

/** 合成一个可用于分类器的 21 点手：只控制四指伸直，几何足够接近真实手 */
function syntheticHand(extended, extension = 1, spreadScale = 1) {
  const fingers = [
    {
      mcp: { x: 0.38, y: 0.62 },
      ext: { pip: { x: 0.33, y: 0.5 }, dip: { x: 0.3, y: 0.44 }, tip: { x: 0.26, y: 0.37 } },
      curl: { pip: { x: 0.37, y: 0.54 }, dip: { x: 0.39, y: 0.66 }, tip: { x: 0.4, y: 0.72 } },
    },
    {
      mcp: { x: 0.5, y: 0.61 },
      ext: { pip: { x: 0.5, y: 0.48 }, dip: { x: 0.5, y: 0.41 }, tip: { x: 0.5, y: 0.34 } },
      curl: { pip: { x: 0.5, y: 0.54 }, dip: { x: 0.5, y: 0.66 }, tip: { x: 0.5, y: 0.72 } },
    },
    {
      mcp: { x: 0.62, y: 0.62 },
      ext: { pip: { x: 0.66, y: 0.5 }, dip: { x: 0.69, y: 0.44 }, tip: { x: 0.73, y: 0.37 } },
      curl: { pip: { x: 0.63, y: 0.54 }, dip: { x: 0.61, y: 0.66 }, tip: { x: 0.6, y: 0.72 } },
    },
    {
      mcp: { x: 0.72, y: 0.64 },
      ext: { pip: { x: 0.77, y: 0.53 }, dip: { x: 0.8, y: 0.48 }, tip: { x: 0.83, y: 0.42 } },
      curl: { pip: { x: 0.73, y: 0.56 }, dip: { x: 0.71, y: 0.67 }, tip: { x: 0.7, y: 0.73 } },
    },
  ]

  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }))
  points[0] = { x: 0.5, y: 0.88, z: 0 }
  points[1] = { x: 0.45, y: 0.83, z: 0 }
  points[2] = { x: 0.41, y: 0.78, z: 0 }
  points[3] = { x: 0.37, y: 0.73, z: 0 }
  points[4] = { x: 0.32, y: 0.69, z: 0 }

  fingers.forEach((finger, index) => {
    const base = 5 + index * 4
    points[base] = { ...finger.mcp, z: 0 }
    // 把 curl → ext 的插值量作为“伸开程度”，用于模拟自然弯曲的张开手
    const amount = extended[index] ? extension : 0
    const blend = (key) => ({
      x: finger.mcp.x + (finger.curl[key].x + (finger.ext[key].x - finger.curl[key].x) * amount - finger.mcp.x) * spreadScale,
      y: finger.curl[key].y + (finger.ext[key].y - finger.curl[key].y) * amount,
      z: 0,
    })
    points[base + 1] = blend('pip')
    points[base + 2] = blend('dip')
    points[base + 3] = blend('tip')
  })
  return points
}

/** 合成一只捏合手：拇指尖贴近食指尖，食指 PIP 明显弯曲，其余三指收拢 */
function pinchHand() {
  const points = syntheticHand([false, false, false, false])
  // 拇指从腕侧伸向食指指尖
  points[1] = { x: 0.47, y: 0.84, z: 0 }
  points[2] = { x: 0.43, y: 0.8, z: 0 }
  points[3] = { x: 0.39, y: 0.76, z: 0 }
  points[4] = { x: 0.35, y: 0.73, z: 0 }
  // 食指：指根在外，PIP 折回，指尖与拇指相触
  points[5] = { x: 0.38, y: 0.62, z: 0 }
  points[6] = { x: 0.3, y: 0.62, z: 0 }
  points[7] = { x: 0.32, y: 0.68, z: 0 }
  points[8] = { x: 0.34, y: 0.72, z: 0 }
  return points
}

/** 合成一只「捏着、但其余三指伸开」的手：真实玩家最常做出的推拉姿势 */
function pinchHandWithOpenFingers() {
  const points = pinchHand()
  const open = syntheticHand([true, true, true, true])
  for (const finger of [1, 2, 3]) {
    const base = 5 + finger * 4
    for (let offset = 1; offset <= 3; offset++) points[base + offset] = { ...open[base + offset] }
  }
  return points
}

function summarize(result) {
  return `${result.action.type}:${JSON.stringify(result.action)}`
}

/** 用手掌轨迹喂给状态机，模拟一次左右 / 上下滑动 */
function swipeAlong(machine, from, to, { steps = 4, startAt = 0, interval = 40, pose = 'open' } = {}) {
  const state = { morph: 0, target: 0, pending: false }
  let result = machine.update(observation(pose, 0.9, from), startAt, state)
  // 滑动可能在轨迹中途就触发；保留那一次动作，而不是只看最后一帧
  let fired = result.action.type === 'none' ? null : result
  for (let i = 1; i <= steps; i++) {
    const t = startAt + i * interval
    const k = i / steps
    result = machine.update(
      observation(pose, 0.9, {
        x: from.x + (to.x - from.x) * k,
        y: from.y + (to.y - from.y) * k,
      }),
      t,
      state,
    )
    if (result.action.type !== 'none' && !fired) fired = result
  }
  return fired ?? result
}

const checks = []
function check(name, fn) {
  try {
    fn()
    checks.push({ name, ok: true })
    console.log(`  ✓ ${name}`)
  } catch (error) {
    checks.push({ name, ok: false, error })
    console.error(`  ✗ ${name}\n    ${error?.message || error}`)
  }
}

await rm(tempDir, { recursive: true, force: true })
await mkdir(tempDir, { recursive: true })

try {
  await transpile('src/gesture/stateMachine.ts', 'stateMachine.mjs')
  await transpile('src/gesture/classify.ts', 'classify.mjs')
  await transpile('src/core/idle.ts', 'idle.mjs')
  await transpile('src/three/tree.ts', 'tree.mjs')
  await transpile('src/three/decor.ts', 'decor.mjs')
  await transpile('src/share/postcard.ts', 'postcard.mjs')

  const { GestureMachine, HOLD_MS, COOLDOWN_MS, MIN_CONFIDENCE, poseLabel } = await import(
    pathToFileURL(path.join(tempDir, 'stateMachine.mjs')).href
  )
  const { classifyHand, drawHandOverlay, smoothLandmarks } = await import(
    pathToFileURL(path.join(tempDir, 'classify.mjs')).href
  )
  const { DEMO_STEPS, IDLE_DEMO_AFTER_MS, IDLE_DEMO_STEP_MS, demoStepAt, shouldStartDemo } = await import(
    pathToFileURL(path.join(tempDir, 'idle.mjs')).href
  )
  const { buildInkTree, buildGold, TREE_LAYER, INK_TINT } = await import(
    pathToFileURL(path.join(tempDir, 'tree.mjs')).href
  )
  const { buildDecor, buildGifts, DECOR_KIND } = await import(
    pathToFileURL(path.join(tempDir, 'decor.mjs')).href
  )
  const {
    COUPLETS,
    coupletAt,
    normalizeCoupletIndex,
    chineseDate,
    postcardFilename,
    layoutPostcard,
    verticalGlyphs,
    POSTCARD_WIDTH,
    POSTCARD_HEIGHT,
  } = await import(pathToFileURL(path.join(tempDir, 'postcard.mjs')).href)

  console.log('\n[hand classifier]')

  check('五种手部姿势被正确分类', () => {
    const cases = [
      ['open', [true, true, true, true]],
      ['fist', [false, false, false, false]],
      ['index', [true, false, false, false]],
      ['two', [true, true, false, false]],
      ['three', [true, true, true, false]],
    ]
    for (const [expected, extended] of cases) {
      const result = classifyHand(syntheticHand(extended))
      assert.ok(result, `${expected}: classifyHand 返回空`)
      assert.equal(result.pose, expected, `${expected}: 实际 ${result.pose}`)
      assert.ok(result.confidence >= 0.52, `${expected}: confidence=${result.confidence}`)
    }
  })

  check('分类结果带镜像掌心与手部尺度', () => {
    const result = classifyHand(syntheticHand([true, true, true, true]))
    assert.ok(result)
    assert.ok(result.spread > 1.25)
    assert.ok(result.palmSize > 0.2)
    assert.ok(result.palm.x > 0 && result.palm.x < 1)
    assert.equal(typeof drawHandOverlay, 'function')
    assert.equal(classifyHand([]), null)
  })

  check('自然弯曲、未完全张开的五指也能识别为张掌', () => {
    for (const [extension, spreadScale] of [
      [0.72, 0.9],
      [0.62, 0.85],
      [0.6, 0.82],
    ]) {
      const result = classifyHand(syntheticHand([true, true, true, true], extension, spreadScale))
      assert.equal(result.pose, 'open', `伸开程度 ${extension} 被识别为 ${result.pose}`)
      assert.ok(
        result.confidence >= MIN_CONFIDENCE,
        `伸开程度 ${extension} 置信度 ${result.confidence.toFixed(3)}`,
      )
      assert.ok(result.spread > 1.04)
      assert.ok(result.openness > 0.6, `openness=${result.openness.toFixed(2)}`)
    }
  })

  check('手掌侧对镜头、指尖朝前时仍能识别张掌', () => {
    const hand = syntheticHand([true, true, true, true], 0.8, 0.9)
    const wrist = hand[0]
    // 手掌绕横轴倾斜：二维 y 被压缩，指尖同时带一点朝向镜头的负深度
    for (const point of hand) point.y = wrist.y + (point.y - wrist.y) * 0.72
    for (const index of [7, 11, 15, 19]) hand[index].z = -0.025
    for (const index of [8, 12, 16, 20]) hand[index].z = -0.055
    const result = classifyHand(hand)
    assert.equal(result.pose, 'open', `侧对镜头被识别为 ${result.pose}`)
    assert.ok(result.confidence >= MIN_CONFIDENCE, `置信度 ${result.confidence.toFixed(3)}`)
  })

  check('半握与拳头不会被误判为张掌，也不会误触发凝形', () => {
    const looseFist = classifyHand(syntheticHand([true, true, true, true], 0.3, 1))
    assert.equal(looseFist.pose, 'fist')
    const halfOpen = classifyHand(syntheticHand([true, true, true, true], 0.5, 0.9))
    assert.notEqual(halfOpen.pose, 'open', `半握被误判为 ${halfOpen.pose}`)
    assert.notEqual(halfOpen.pose, 'fist', `半握被误判为 ${halfOpen.pose}`)
    const curled = classifyHand(syntheticHand([false, false, false, false], 1, 1))
    assert.equal(curled.pose, 'fist')
  })

  check('完全张开的手掌必定判为张掌，且有较高置信度', () => {
    const full = classifyHand(syntheticHand([true, true, true, true], 1, 1.25))
    assert.equal(full.pose, 'open', `完全张开被识别为 ${full.pose}`)
    assert.ok(full.confidence >= 0.7, `confidence=${full.confidence.toFixed(3)}`)
    assert.ok(full.openness > 0.7, `openness=${full.openness.toFixed(3)}`)
  })

  check('拇指食指捏合识别为 pinch，不与张掌 / 一指 / 二指 / 拳头混淆', () => {
    const pinch = classifyHand(pinchHand())
    assert.equal(pinch.pose, 'pinch', `捏合被识别为 ${pinch.pose}`)
    assert.ok(pinch.pinchGap < 0.3, `pinchGap=${pinch.pinchGap.toFixed(3)}`)
    assert.ok(pinch.confidence >= MIN_CONFIDENCE, `confidence=${pinch.confidence.toFixed(3)}`)

    const others = [
      ['张掌', syntheticHand([true, true, true, true])],
      ['一指', syntheticHand([true, false, false, false])],
      ['二指', syntheticHand([true, true, false, false])],
      ['拳头', syntheticHand([false, false, false, false])],
    ]
    for (const [label, hand] of others) {
      assert.notEqual(classifyHand(hand).pose, 'pinch', `${label} 被误判为捏合`)
    }
  })

  check('捏合时其余三指伸开，仍判捏合而不是张掌', () => {
    const result = classifyHand(pinchHandWithOpenFingers())
    assert.equal(result.pose, 'pinch', `捏合 + 三指伸开被识别为 ${result.pose}`)
    assert.ok(result.confidence >= MIN_CONFIDENCE, `confidence=${result.confidence.toFixed(3)}`)
    assert.ok(result.spread > 0.9, `三指确实伸开了，spread=${result.spread.toFixed(2)}`)
  })

  check('捏合与张掌交替时不会来回颠倒', () => {
    // 同一只手里，指尖距离决定是否捏合；张掌时拇指外张，尖端距离必须拉开
    const pinch = classifyHand(pinchHandWithOpenFingers())
    const open = classifyHand(syntheticHand([true, true, true, true], 0.85, 1))
    assert.equal(pinch.pose, 'pinch')
    assert.equal(open.pose, 'open')
    assert.ok(pinch.pinchGap < 0.3 && open.pinchGap > 0.8,
      `pinchGap: 捏合 ${pinch.pinchGap.toFixed(2)} / 张掌 ${open.pinchGap.toFixed(2)}`)
  })

  check('关键点平滑介于前后两帧之间', () => {
    const previous = syntheticHand([true, true, true, true], 1, 1)
    const next = syntheticHand([true, true, true, true], 0.7, 0.8)
    const smoothed = smoothLandmarks(previous, next, 0.62)
    assert.equal(smoothed.length, 21)
    const moved = Math.hypot(smoothed[8].x - next[8].x, smoothed[8].y - next[8].y)
    const direct = Math.hypot(previous[8].x - next[8].x, previous[8].y - next[8].y)
    assert.ok(moved > 0 && moved < direct, `平滑距离 ${moved.toFixed(4)} / 原始 ${direct.toFixed(4)}`)
    assert.deepEqual(smoothLandmarks(null, next), next)
  })

  console.log('\n[gesture state machine]')

  /** 场景聚散状态：morph 是实际值，target 是目标，pending 表示正在换形 */
  const state = (morph = 0, target = morph > 0.5 ? 1 : 0, pending = false) => ({ morph, target, pending })

  check('HOLD_MS 前不触发，保持后张掌散墨', () => {
    const machine = new GestureMachine()
    const atStart = machine.update(observation('open'), 0, state(0))
    assert.equal(atStart.action.type, 'none', summarize(atStart))
    const halfway = machine.update(observation('open'), HOLD_MS - 50, state(0))
    assert.equal(halfway.action.type, 'none', summarize(halfway))
    const fired = machine.update(observation('open'), HOLD_MS + 10, state(0))
    assert.deepEqual(fired.action, { type: 'morph', value: 1 })
  })

  check('冷却期内不重复触发，冷却后握拳凝形', () => {
    const machine = new GestureMachine()
    machine.update(observation('open'), 0, state(0))
    const first = machine.update(observation('open'), HOLD_MS + 1, state(0))
    assert.equal(first.action.type, 'morph')

    // 场景已把目标改成散墨：继续张掌不再重复
    machine.update(observation('open'), HOLD_MS + 300, state(0.4, 1))
    const repeated = machine.update(observation('open'), HOLD_MS + 1 + COOLDOWN_MS + 50, state(0.4, 1))
    assert.equal(repeated.action.type, 'none', summarize(repeated))

    // 换握拳：保持时间未到不触发
    machine.update(observation('fist'), 1200, state(0.4, 1))
    const tooSoon = machine.update(observation('fist'), 1200 + HOLD_MS - 60, state(0.4, 1))
    assert.equal(tooSoon.action.type, 'none', summarize(tooSoon))

    const later = machine.update(observation('fist'), 1200 + HOLD_MS + 20, state(0.4, 1))
    assert.deepEqual(later.action, { type: 'morph', value: 0 })
  })

  check('张掌 / 握拳在任何墨形、过渡与外部改动后都生效', () => {
    // 树、姜饼人、雪花雨的实际聚散值各不相同；只要目标仍是凝形，张掌就该散墨
    for (const morph of [0, 0.35, 0.8]) {
      const machine = new GestureMachine()
      machine.update(observation('open'), 0, state(morph, 0))
      const fired = machine.update(observation('open'), HOLD_MS + 1, state(morph, 0))
      assert.deepEqual(fired.action, { type: 'morph', value: 1 }, `morph=${morph} 未散墨`)
    }

    // 已散墨：保持张掌不重复触发
    const dispersed = new GestureMachine()
    dispersed.update(observation('open'), 0, state(1, 1))
    assert.equal(dispersed.update(observation('open'), HOLD_MS + 1, state(1, 1)).action.type, 'none')

    // 键盘 / 按钮把墨聚回后，同一只张掌仍能再次散墨（旧的 morphLatch 会吞掉）
    const retry = new GestureMachine()
    retry.update(observation('open'), 0, state(1, 1))
    retry.update(observation('open'), 400, state(1, 1))
    const refired = retry.update(observation('open'), 900, state(0, 0))
    assert.deepEqual(refired.action, { type: 'morph', value: 1 })

    // 「先散墨、再换形」途中握拳：目标仍是散墨，应立即聚形
    const pendingMachine = new GestureMachine()
    pendingMachine.update(observation('fist'), 0, state(1, 1, true))
    const commit = pendingMachine.update(observation('fist'), HOLD_MS + 1, state(1, 1, true))
    assert.deepEqual(commit.action, { type: 'morph', value: 0 })

    // 已经凝形：握拳不重复
    const assembled = new GestureMachine()
    assembled.update(observation('fist'), 0, state(0, 0))
    assert.equal(assembled.update(observation('fist'), HOLD_MS + 1, state(0, 0)).action.type, 'none')
  })

  check('捏合输出连续缩放，且不误触散墨与切视角', () => {
    const machine = new GestureMachine()
    const pinch = (gap, palm = { x: 0.5, y: 0.5 }) => observation('pinch', 0.9, palm, gap)
    assert.equal(machine.update(pinch(0.2), 0, state(0)).action.type, 'none')
    const enter = machine.update(pinch(0.2), 100, state(0))
    assert.deepEqual(enter.action, { type: 'zoom', ratio: 1, entered: true })

    const out = machine.update(pinch(0.24), 140, state(0))
    assert.equal(out.action.type, 'zoom')
    assert.ok(out.action.ratio > 1, `ratio=${out.action.ratio}`)
    assert.equal(out.action.entered, false)

    const back = machine.update(pinch(0.2), 180, state(0))
    assert.equal(back.action.type, 'zoom')
    assert.ok(back.action.ratio < 1)

    // 捏合时手在画面里移动：不应切视角，也不该在保持后散墨
    const moved = machine.update(pinch(0.2, { x: 0.8, y: 0.5 }), 220, state(0))
    assert.notEqual(moved.action.type, 'viewShift')
    const held = machine.update(pinch(0.2), 220 + HOLD_MS + 10, state(0))
    assert.notEqual(held.action.type, 'morph')
  })

  check('一指 / 二指 / 三指触发龙卷风 / 姜饼人 / 雪花雨，并抑制同姿势重复', () => {
    const machine = new GestureMachine()
    machine.update(observation('index'), 0, state(0))
    const tornado = machine.update(observation('index'), HOLD_MS + 1, state(0))
    assert.deepEqual(tornado.action, { type: 'form', form: 'tornado' })

    machine.update(observation('index'), 700, state(0))
    const repeat = machine.update(observation('index'), 700 + HOLD_MS + 300, state(0))
    assert.equal(repeat.action.type, 'none', '同一姿势保持时不应反复触发')

    machine.update(null, 2000, state(0))
    machine.update(observation('two'), 2100, state(0))
    const ginger = machine.update(observation('two'), 2100 + HOLD_MS + 10, state(0))
    assert.deepEqual(ginger.action, { type: 'form', form: 'ginger' })

    machine.update(null, 3000, state(0))
    machine.update(observation('three'), 3100, state(0))
    const snow = machine.update(observation('three'), 3100 + HOLD_MS + 10, state(0))
    assert.deepEqual(snow.action, { type: 'form', form: 'snow' })
  })

  check('手掌左右上下滑动切换视角', () => {
    const right = swipeAlong(new GestureMachine(), { x: 0.3, y: 0.5 }, { x: 0.5, y: 0.5 })
    assert.deepEqual(right.action, { type: 'viewShift', axis: 'x', direction: 1 })

    const left = swipeAlong(new GestureMachine(), { x: 0.7, y: 0.5 }, { x: 0.5, y: 0.5 })
    assert.deepEqual(left.action, { type: 'viewShift', axis: 'x', direction: -1 })

    const up = swipeAlong(new GestureMachine(), { x: 0.5, y: 0.62 }, { x: 0.5, y: 0.4 })
    assert.deepEqual(up.action, { type: 'viewShift', axis: 'y', direction: -1 })

    const down = swipeAlong(new GestureMachine(), { x: 0.5, y: 0.4 }, { x: 0.5, y: 0.62 })
    assert.deepEqual(down.action, { type: 'viewShift', axis: 'y', direction: 1 })

    // 幅度不够的平移只是“手在动”，不该切视角
    const small = swipeAlong(new GestureMachine(), { x: 0.5, y: 0.5 }, { x: 0.55, y: 0.52 })
    assert.equal(small.action.type, 'none', summarize(small))

    // 斜向滑动没有占优轴时不切视角，避免左右上下同时被触发
    const diagonal = swipeAlong(new GestureMachine(), { x: 0.3, y: 0.45 }, { x: 0.47, y: 0.6 })
    assert.equal(diagonal.action.type, 'none', summarize(diagonal))
  })

  check('滑动不会顺手触发散墨，旋转模式下也不叠加切视角', () => {
    const machine = new GestureMachine()
    const swipe = swipeAlong(machine, { x: 0.3, y: 0.5 }, { x: 0.5, y: 0.5 })
    assert.equal(swipe.action.type, 'viewShift')
    // 滑动后手停住继续张掌：保持计时已归零，不会立刻触发散墨
    const still = machine.update(observation('open', 0.9, { x: 0.5, y: 0.5 }), 200, state(0))
    assert.equal(still.action.type, 'none', summarize(still))

    const rotating = new GestureMachine()
    rotating.setRotateMode(true)
    const moved = swipeAlong(rotating, { x: 0.3, y: 0.5 }, { x: 0.6, y: 0.5 })
    assert.notEqual(moved.action.type, 'viewShift')
  })

  check('旋转模式输出受限的环转角，墨形手势不参与旋转', () => {
    const machine = new GestureMachine()
    machine.setRotateMode(true)
    machine.update(observation('open', 0.9, { x: 0.5, y: 0.5 }), 0, state(0))
    const moved = machine.update(observation('open', 0.9, { x: 0.6, y: 0.52 }), 16, state(0))
    assert.equal(moved.action.type, 'rotate')
    assert.ok(moved.action.dTheta < 0)
    assert.ok(Math.abs(moved.action.dTheta) <= 0.1)
    assert.ok(Math.abs(moved.action.dPhi) <= 0.08)

    const viewMachine = new GestureMachine()
    viewMachine.setRotateMode(true)
    viewMachine.update(observation('index', 0.9, { x: 0.4, y: 0.5 }), 0, state(0))
    const viewMoved = viewMachine.update(observation('index', 0.9, { x: 0.8, y: 0.8 }), 16, state(0))
    assert.notEqual(viewMoved.action.type, 'rotate')
  })

  check('持续低置信度会重置保持进度；禁用后不输出动作', () => {
    const machine = new GestureMachine()
    machine.update(observation('open', 0.9), 0, state(0))
    machine.update(observation('open', 0.3), 300, state(0))
    machine.update(observation('open', 0.9), 500, state(0))
    const notYet = machine.update(observation('open', 0.9), 550, state(0))
    assert.equal(notYet.action.type, 'none')
    const fired = machine.update(observation('open', 1), 500 + HOLD_MS + 1, state(0))
    assert.deepEqual(fired.action, { type: 'morph', value: 1 })

    machine.setEnabled(false)
    const disabled = machine.update(observation('open'), 5000, state(0))
    assert.equal(disabled.action.type, 'none')
    assert.equal(poseLabel('three'), '三指')
    assert.equal(poseLabel('pinch'), '捏合')
  })

  check('分类器偶发 unknown 不会打断张掌保持', () => {
    const machine = new GestureMachine()
    machine.update(observation('open', 0.9), 0, state(0))
    machine.update(observation('open', 0.9), HOLD_MS - 80, state(0))
    machine.update(observation('unknown', 0.1), HOLD_MS - 40, state(0))
    const fired = machine.update(observation('open', 0.9), HOLD_MS + 10, state(0))
    assert.deepEqual(fired.action, { type: 'morph', value: 1 })
  })

  check('单帧置信度抖动不会打断手势保持', () => {
    const machine = new GestureMachine()
    machine.update(observation('open', 0.9), 0, state(0))
    machine.update(observation('open', 0.9), HOLD_MS - 100, state(0))
    machine.update(observation('open', 0.3), HOLD_MS - 40, state(0))
    const fired = machine.update(observation('open', 0.9), HOLD_MS + 1, state(0))
    assert.deepEqual(fired.action, { type: 'morph', value: 1 })
  })

  check('空闲墨戏的步骤循环与启动条件', () => {
    assert.equal(IDLE_DEMO_STEP_MS, 7500)
    assert.equal(IDLE_DEMO_AFTER_MS, 30000)
    assert.equal(DEMO_STEPS.length, 7)
    assert.deepEqual(demoStepAt(0), { kind: 'morph', value: 1 })
    assert.deepEqual(demoStepAt(2), { kind: 'form', form: 'ginger' })
    assert.deepEqual(demoStepAt(3), { kind: 'form', form: 'snow' })
    assert.deepEqual(demoStepAt(5), { kind: 'tornado', on: true })
    assert.deepEqual(demoStepAt(7), demoStepAt(0))
    assert.deepEqual(demoStepAt(-3), demoStepAt(0))

    const ready = { visible: true, cameraLive: false, paused: false, demoEnabled: true }
    assert.equal(shouldStartDemo(29_999, 0, ready), false)
    assert.equal(shouldStartDemo(30_000, 0, ready), true)
    assert.equal(shouldStartDemo(30_000, 0, { ...ready, visible: false }), false)
    assert.equal(shouldStartDemo(30_000, 0, { ...ready, cameraLive: true }), false)
    assert.equal(shouldStartDemo(30_000, 0, { ...ready, paused: true }), false)
    assert.equal(shouldStartDemo(30_000, 0, { ...ready, demoEnabled: false }), false)
    assert.equal(shouldStartDemo(40_000, 20_000, ready), false)
  })

  console.log('\n[procedural ink tree]')

  check('粒子数量、属性与包围范围正确', () => {
    const result = buildInkTree({ count: 1000, height: 3.2, radius: 1.22 })
    assert.equal(result.count, 1000)
    assert.equal(result.geometry.attributes.position.count, 1000)
    assert.equal(result.geometry.attributes.aScatter.count, 1000)
    assert.equal(result.geometry.attributes.aSeed.itemSize, 4)
    assert.equal(result.geometry.attributes.aLayer.count, 1000)

    const positions = result.geometry.attributes.position.array
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 1; i < positions.length; i += 3) {
      minY = Math.min(minY, positions[i])
      maxY = Math.max(maxY, positions[i])
    }
    assert.ok(minY > -0.2 && minY < 0.25, `unexpected minY=${minY}`)
    assert.ok(maxY > 3 && maxY < 3.4, `unexpected maxY=${maxY}`)
    result.geometry.dispose()
  })

  check('同一随机种子可复现，不同种子产生不同墨迹', () => {
    const first = buildInkTree({ count: 512, height: 3.2, radius: 1.22, seed: 20251225 })
    const second = buildInkTree({ count: 512, height: 3.2, radius: 1.22, seed: 20251225 })
    const other = buildInkTree({ count: 512, height: 3.2, radius: 1.22, seed: 1 })
    assert.deepEqual(Array.from(first.geometry.attributes.position.array), Array.from(second.geometry.attributes.position.array))
    assert.notDeepEqual(Array.from(first.geometry.attributes.position.array), Array.from(other.geometry.attributes.position.array))
    first.geometry.dispose()
    second.geometry.dispose()
    other.geometry.dispose()
    assert.equal(TREE_LAYER.cloud, 2)
  })

  check('五种墨法都存在，淡墨晕与墨云占比提高（更水润）', () => {
    const result = buildInkTree({ count: 1000, height: 3.2, radius: 1.22 })
    const layers = Array.from(result.geometry.attributes.aLayer.array)
    const countLayer = (layer) => layers.filter((value) => value === layer).length
    assert.equal(TREE_LAYER.stroke, 0)
    assert.equal(TREE_LAYER.needle, 1)
    assert.equal(TREE_LAYER.cloud, 2)
    assert.equal(TREE_LAYER.branch, 3)
    assert.equal(TREE_LAYER.wash, 4)
    for (const layer of [0, 1, 2, 3, 4]) {
      assert.ok(countLayer(layer) > 0, `第 ${layer} 层没有粒子`)
    }
    assert.ok(countLayer(TREE_LAYER.wash) >= 65 && countLayer(TREE_LAYER.wash) <= 85, `wash=${countLayer(TREE_LAYER.wash)}`)
    assert.ok(countLayer(TREE_LAYER.cloud) >= 90 && countLayer(TREE_LAYER.cloud) <= 110, `cloud=${countLayer(TREE_LAYER.cloud)}`)
    // 淡墨晕必须排在缓冲区最前，才会被其他笔法压住
    assert.equal(layers[0], TREE_LAYER.wash)
    result.geometry.dispose()
  })

  check('姜饼人挂饰与雪花的目标点云可用', () => {
    const result = buildInkTree({ count: 1600, height: 3.2, radius: 1.22 })
    const attributes = result.geometry.attributes
    for (const name of ['aCharm', 'aTint', 'aPart', 'aFlake', 'aSnow']) {
      assert.ok(attributes[name], `缺少 ${name} 属性`)
      assert.equal(attributes[name].count, 1600, `${name} 数量不对`)
    }

    // 整只饼挂在树梢高度、落在画面中央，才不会被树高读出「站在地上」
    const charm = attributes.aCharm.array
    const tints = attributes.aTint.array
    const parts = attributes.aPart.array
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < charm.length; i += 3) {
      minX = Math.min(minX, charm[i])
      maxX = Math.max(maxX, charm[i])
      minY = Math.min(minY, charm[i + 1])
      maxY = Math.max(maxY, charm[i + 1])
    }
    // 整块点云含身后那层远景墨气，范围放宽；人形本体（身体 / 手臂 / 腿）单独收紧
    assert.ok(minX > -1.05 && maxX < 1.05, `姜饼人 x 范围异常：${minX}..${maxX}`)
    assert.ok(minY >= 0 && maxY < 2.8, `姜饼人 y 范围异常：${minY}..${maxY}`)
    let bodyMinX = Infinity
    let bodyMaxX = -Infinity
    let bodyMinY = Infinity
    let bodyMaxY = -Infinity
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] < 2 || parts[i] > 4) continue
      const x = charm[i * 3]
      const y = charm[i * 3 + 1]
      bodyMinX = Math.min(bodyMinX, x)
      bodyMaxX = Math.max(bodyMaxX, x)
      bodyMinY = Math.min(bodyMinY, y)
      bodyMaxY = Math.max(bodyMaxY, y)
    }
    assert.ok(bodyMinX > -0.72 && bodyMaxX < 0.72, `饼身 x 范围异常：${bodyMinX}..${bodyMaxX}`)
    assert.ok(bodyMinY > 0.68 && bodyMaxY < 2.25, `饼身 y 范围异常：${bodyMinY}..${bodyMaxY}`)
    assert.ok(bodyMaxY - bodyMinY > 1.3, `姜饼人太矮，读不出人形：${(bodyMaxY - bodyMinY).toFixed(2)}`)

    const tintSet = new Set(Array.from(tints))
    assert.ok(tintSet.has(INK_TINT.biscuit), '缺少姜饼本体')
    assert.ok(tintSet.has(INK_TINT.red), '缺少朱红（蝴蝶结 / 糖豆 / 吊绳）')
    assert.ok(tintSet.has(INK_TINT.gold), '缺少金色（挂环 / 金糖豆）')
    assert.ok(tintSet.has(INK_TINT.paper), '缺少纸白（糖霜 / 笑口）')
    assert.ok(tintSet.has(INK_TINT.ink), '缺少墨色（眼睛 / 远景墨气）')
    // 姜黄必须是主色：饼干本体要压得住画面，不能只剩一圈装饰
    const biscuitShare = Array.from(tints).filter((value) => value === INK_TINT.biscuit).length / tints.length
    assert.ok(biscuitShare > 0.4, `姜饼本体占比过低：${(biscuitShare * 100).toFixed(1)}%`)
    // 朱红要够明显，端到端截图里才检得出「红」
    const redShare = Array.from(tints).filter((value) => value === INK_TINT.red).length / tints.length
    assert.ok(redShare > 0.04, `朱红占比过低：${(redShare * 100).toFixed(1)}%`)

    // 挂环、身体、手臂、腿、糖粉、吊绳都要有粒子，摆荡动画才有意义
    const partSet = new Set(Array.from(parts))
    for (const id of [1, 2, 3, 4, 5, 6]) assert.ok(partSet.has(id), `部位 ${id} 没有粒子`)

    // 雪花局部坐标不能离雪花中心太远，否则整片会散开
    const snow = attributes.aSnow.array
    let maxLocal = 0
    for (let i = 0; i < snow.length; i += 3) {
      maxLocal = Math.max(maxLocal, Math.hypot(snow[i], snow[i + 1], snow[i + 2]))
    }
    assert.ok(maxLocal > 0.1 && maxLocal < 0.78, `雪花局部半径 ${maxLocal}`)
    result.geometry.dispose()
  })

  check('金星、金点与树顶金晕数量稳定', () => {
    const gold = buildGold(3.2, 1.22)
    assert.equal(gold.count, 340)
    assert.equal(gold.geometry.attributes.position.count, 340)
    gold.geometry.dispose()
  })

  check('朱果、灯串、雪团、彩带、蜡烛与礼物盒数量正确', () => {
    const decor = buildDecor(3.2, 1.22)
    assert.equal(decor.count, 347)
    assert.equal(decor.geometry.attributes.position.count, 347)
    assert.equal(decor.geometry.attributes.aScatter.count, 347)
    assert.equal(decor.geometry.attributes.aKind.count, 347)

    const kinds = decor.geometry.attributes.aKind.array
    const countKind = (kind) => Array.from(kinds).filter((value) => value === kind).length
    assert.equal(countKind(DECOR_KIND.bauble), 40)
    assert.equal(countKind(DECOR_KIND.bead), 210)
    assert.equal(countKind(DECOR_KIND.snow), 56)
    assert.equal(countKind(DECOR_KIND.ribbon), 34)
    assert.equal(countKind(DECOR_KIND.candle), 7)
    assert.deepEqual(decor.counts, { bauble: 40, bead: 210, snow: 56, ribbon: 34, candle: 7 })

    const positions = decor.geometry.attributes.position.array
    let minY = Infinity
    let maxY = -Infinity
    let maxR = 0
    for (let i = 0; i < positions.length; i += 3) {
      minY = Math.min(minY, positions[i + 1])
      maxY = Math.max(maxY, positions[i + 1])
      maxR = Math.max(maxR, Math.hypot(positions[i], positions[i + 2]))
    }
    assert.ok(minY > 0 && minY < 0.5, `decor minY=${minY}`)
    assert.ok(maxY > 2.8 && maxY < 3.3, `decor maxY=${maxY}`)
    assert.ok(maxR < 1.35, `decor maxR=${maxR}`)
    decor.geometry.dispose()

    const gifts = buildGifts()
    assert.equal(gifts.children.length, 5)
    let maxRenderOrder = 0
    gifts.traverse((child) => {
      maxRenderOrder = Math.max(maxRenderOrder, child.renderOrder)
    })
    assert.ok(maxRenderOrder >= 6, '礼物盒应绘制在水墨粒子之后')
    gifts.traverse((child) => {
      child.geometry?.dispose?.()
      const material = child.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material?.dispose?.()
    })
  })

  console.log('\n[postcard]')

  check('四副五言联语可循环，竖排逐字拆分', () => {
    assert.equal(COUPLETS.length, 4)
    for (const couplet of COUPLETS) {
      assert.equal(couplet.first.length, 5, `上联不是五言：${couplet.first}`)
      assert.equal(couplet.second.length, 5, `下联不是五言：${couplet.second}`)
    }
    assert.equal(coupletAt(-1).title, COUPLETS[3].title)
    assert.equal(coupletAt(4).title, COUPLETS[0].title)
    assert.equal(coupletAt(1).first, '墨染寒林瘦')
    assert.equal(normalizeCoupletIndex(Number.NaN), 0)
    assert.deepEqual(verticalGlyphs('墨境·圣诞'), ['墨', '境', '·', '圣', '诞'])
  })

  check('中文日期与明信片文件名正确', () => {
    const date = new Date(2026, 10, 22, 9, 30)
    assert.equal(chineseDate(date), '二〇二六年十一月二十二日')
    assert.equal(chineseDate(new Date(2025, 0, 1)), '二〇二五年一月一日')
    assert.equal(chineseDate(new Date(2024, 8, 10)), '二〇二四年九月十日')
    assert.equal(postcardFilename(date), 'ink-christmas-20261122.png')
  })

  check('版式落在纸内，题跋与画心不相犯', () => {
    const layout = layoutPostcard(0, new Date(2026, 10, 22))
    assert.equal(layout.width, POSTCARD_WIDTH)
    assert.equal(layout.height, POSTCARD_HEIGHT)
    assert.ok(layout.scene.x > layout.inner && layout.scene.y > layout.inner)
    assert.ok(layout.scene.x + layout.scene.width < layout.poem[1].x - 20, '画心压到了题跋栏')
    assert.ok(layout.scene.y + layout.scene.height < layout.height - layout.inner)

    const title = layout.title
    const titleBottom = title.y + title.leading * (verticalGlyphs(title.text).length - 1) + title.size / 2
    assert.ok(titleBottom < layout.poem[0].y - layout.poem[0].size / 2, '标题压到了联语')
    assert.ok(layout.poem[0].x > layout.poem[1].x, '竖排应从右向左')

    const poemBottom = layout.poem[0].y + layout.poem[0].leading * 4 + layout.poem[0].size / 2
    assert.ok(poemBottom < layout.date.y - 20, '联语压到了日期')

    const seal = layout.seal
    assert.ok(seal.x > layout.inner && seal.x + seal.size < layout.width - layout.inner)
    assert.ok(seal.y > layout.inner && seal.y + seal.size < layout.height - layout.inner)

    const tagline = layout.tagline
    assert.ok(tagline.x > layout.inner && tagline.y < layout.height - layout.inner)
    assert.ok(layout.date.text.includes('二〇二六'))
  })
} finally {
  await rm(tempDir, { recursive: true, force: true })
}

const failed = checks.filter((item) => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} logic checks passed`)
if (failed.length > 0) {
  process.exitCode = 1
}
