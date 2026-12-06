/**
 * 单手关键点 → 离散手势。
 *
 * 只做几何判断，不做任何平滑：稳定性、冷却、优先级交给 GestureMachine。
 * 关键点编号沿用 MediaPipe Hand Landmarker：
 *   0 腕  1-4 拇指  5-8 食指  9-12 中指  13-16 无名指  17-20 小指
 *
 * 张掌判定刻意做得“宽容”：
 *   - 不要求五指绷直，也不要求指尖张到最大；
 *   - 用 PIP / DIP 关节夹角、指尖相对掌根的距离、指根到指尖的伸展量多路投票；
 *   - 手掌略侧对镜头时，指尖的 z 深度也参与距离计算，避免透视缩短把张开手压成“半握”。
 * 真正需要严格区分的是「一指 / 二指 / 三指」，它们用更高的单指阈值，避免自然张开的手误触发三视图。
 *
 * 捏合（pinch）的优先级高于张掌：只要拇指尖与食指尖相触、且食指向掌心折回，
 * 就算其余三指伸得很开也只判捏合，否则「捏着推拉」会被误读成散墨。
 */

export interface Landmark {
  x: number
  y: number
  z: number
}

export type HandPose = 'open' | 'fist' | 'pinch' | 'index' | 'two' | 'three' | 'unknown'

export interface HandObservation {
  pose: HandPose
  /** 0..1，几何判定的置信度 */
  confidence: number
  /** 掌心位置（已按镜像显示转换，0..1） */
  palm: { x: number; y: number }
  /** 手部尺度（腕到中指根），用于阈值归一化 */
  palmSize: number
  /** 张开时指尖间距 / 掌宽 */
  spread: number
  /** 0..1，整只手的张开程度，用于 UI 与调试 */
  openness: number
  /** 拇指尖到食指尖的距离 / 掌长；越小越接近捏合 */
  pinchGap: number
  landmarks: Landmark[]
}

const TIPS = [8, 12, 16, 20]
const PIPS = [6, 10, 14, 18]
const DIPS = [7, 11, 15, 19]
const MCPS = [5, 9, 13, 17]

const EPS = 1e-5

function distance(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** 指尖稍微朝向镜头时，二维距离会被透视压短；给 z 一点权重可把长度找回来 */
function distance3(a: Landmark, b: Landmark): number {
  const dz = (a.z - b.z) * 0.72
  return Math.hypot(a.x - b.x, a.y - b.y, dz)
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function smooth01(value: number): number {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

/** 两个向量的夹角（0..π） */
function angleBetween(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const la = Math.hypot(ax, ay)
  const lb = Math.hypot(bx, by)
  if (la < EPS || lb < EPS) return 0
  const cos = (ax * bx + ay * by) / (la * lb)
  return Math.acos(cos < -1 ? -1 : cos > 1 ? 1 : cos)
}

interface FingerMetrics {
  /** 0..1，综合伸直程度 */
  extension: number
  /** PIP 关节的原始夹角（0..π）：π 为完全伸直 */
  pipAngle: number
  /** 关节是否伸直（PIP 夹角） */
  bend: number
  /** 指尖离指根距离 / 掌长：真正“手指伸出去”的硬指标 */
  tipReach: number
  /** 指尖相对掌心的径向伸展 */
  radial: number
}

function fingerMetrics(
  lm: Landmark[],
  tip: number,
  dip: number,
  pip: number,
  mcp: number,
  wrist: Landmark,
  palmCenter: Landmark,
  palmSize: number,
): FingerMetrics {
  // PIP 关节：伸直时两根指节几乎共线（夹角接近 π），弯曲时折回（夹角接近 0）
  const bend = angleBetween(
    lm[mcp].x - lm[pip].x,
    lm[mcp].y - lm[pip].y,
    lm[tip].x - lm[pip].x,
    lm[tip].y - lm[pip].y,
  )
  const bendScore = smooth01((bend - 1.02) / 1.18)

  // DIP 关节只作辅助：既不能主导，也能识别“近端伸直、末端勾回”的半握
  const dipBend = angleBetween(
    lm[pip].x - lm[dip].x,
    lm[pip].y - lm[dip].y,
    lm[tip].x - lm[dip].x,
    lm[tip].y - lm[dip].y,
  )
  const dipScore = smooth01((dipBend - 0.98) / 1.22)

  const tipDist = distance3(lm[tip], wrist)
  const pipDist = distance3(lm[pip], wrist)
  const stretch = tipDist / Math.max(pipDist, EPS)
  const stretchScore = smooth01((stretch - 0.99) / 0.3)

  // 自然张开时指尖离指根接近一整节手指；半握时指尖折回掌心，比例会掉到 0.3 以下。
  // 这是区分“真的张开”与“手指没绷直”的关键指标。
  const tipReach = distance3(lm[tip], lm[mcp]) / Math.max(palmSize, EPS)
  const tipReachScore = smooth01((tipReach - 0.3) / 0.36)

  const tipRadial = distance3(lm[tip], palmCenter)
  const mcpRadial = distance3(lm[mcp], palmCenter)
  const radial = (tipRadial - mcpRadial) / Math.max(palmSize, EPS)
  const radialScore = smooth01((radial + 0.05) / 0.55)

  const extension = clamp01(
    bendScore * 0.4 +
      dipScore * 0.06 +
      stretchScore * 0.18 +
      tipReachScore * 0.18 +
      radialScore * 0.1,
  )

  return { extension, pipAngle: bend, bend: bendScore, tipReach, radial: radialScore }
}

function thumbExtended(lm: Landmark[], palmSize: number): number {
  const toIndexBase = distance(lm[4], lm[5]) / Math.max(palmSize, EPS)
  const stretch = distance3(lm[4], lm[0]) / (distance3(lm[2], lm[0]) + EPS)
  const ipBend = angleBetween(
    lm[2].x - lm[3].x,
    lm[2].y - lm[3].y,
    lm[4].x - lm[3].x,
    lm[4].y - lm[3].y,
  )
  const ipScore = smooth01((ipBend - 1.1) / 1.0)
  return clamp01(
    0.42 * smooth01((toIndexBase - 0.24) / 0.5) +
      0.32 * smooth01((stretch - 0.98) / 0.34) +
      0.26 * ipScore,
  )
}

export function classifyHand(raw: Landmark[]): HandObservation | null {
  if (!raw || raw.length < 21) return null
  const lm = raw
  const wrist = lm[0]

  const palmIndices = [0, 5, 9, 13, 17]
  let px = 0
  let py = 0
  for (const index of palmIndices) {
    px += lm[index].x
    py += lm[index].y
  }
  px /= palmIndices.length
  py /= palmIndices.length

  // 掌长取「腕 → 中指根」，掌宽用作侧对镜头时的兜底；取较大值可避免手掌倾斜时阈值陡增
  const palmLength = distance(lm[0], lm[9])
  const palmWidth = distance(lm[5], lm[17])
  const palmSize = Math.max(palmLength, palmWidth * 0.74, 1e-4)
  const palmCenter = { x: px, y: py, z: 0 }

  const metrics = TIPS.map((tip, i) =>
    fingerMetrics(lm, tip, DIPS[i], PIPS[i], MCPS[i], wrist, palmCenter, palmSize),
  )
  const thumb = thumbExtended(lm, palmSize)

  const extension = metrics.map((item) => item.extension)
  const mean = extension.reduce((sum, value) => sum + value, 0) / extension.length

  // 真正“伸出去”的手指数量：自然张开时四指都远，半握 / 拳头则接近 0
  const reached = metrics.filter((item) => item.tipReach >= 0.42).length
  const bent = metrics.filter((item) => item.bend >= 0.5).length
  const midExtended = metrics.filter((item) => item.extension >= 0.34).length
  const curled = metrics.map((item) => item.extension < 0.34)

  const indexExtended = extension[0] >= 0.6
  const middleExtended = extension[1] >= 0.6
  const ringExtended = extension[2] >= 0.6

  // 取最宽的三对手指间距，手掌侧转或透视缩短时仍能测到“张开”
  const spread =
    Math.max(distance(lm[8], lm[20]), distance(lm[8], lm[16]), distance(lm[12], lm[20])) /
    Math.max(palmSize, EPS)

  /** 拇指尖到食指尖的距离（按掌长归一化）：捏合时明显变小 */
  const pinchGap = distance3(lm[4], lm[8]) / Math.max(palmSize, EPS)

  const spreadScore = smooth01((spread - 0.82) / 0.95)
  const reachShare = reached / 4
  const openness = clamp01(0.34 * mean + 0.36 * reachShare + 0.2 * spreadScore + 0.1 * thumb)

  let pose: HandPose = 'unknown'
  let confidence = 0

  const describe = (expected: boolean[]): number => {
    const values = metrics.map((item, i) => (expected[i] ? item.extension : 1 - item.extension))
    return values.reduce((sum, value) => sum + value, 0) / values.length
  }

  // 张开手掌：四指中至少三指真的伸出去，PIP 关节基本伸直，小指也不勾回。
  // 不要求五指绷直、不要求张到最大；略微弯曲、掌心侧对镜头仍可触发。
  // 半握的手指尖折回掌心，tipReach 会明显变小，因此不会误判成张掌。
  const pinkyOpen = metrics[3].extension >= 0.3 && metrics[3].tipReach >= 0.28
  const openByReach = reached >= 3 && bent >= 3 && pinkyOpen && spread >= 0.95 && mean >= 0.32
  // 侧对镜头时 z 仍不稳定，用大张角兜底；四指都必须离掌，避免一指 / 二指 / 三指误判
  const openByFan = spread >= 1.28 && midExtended === 4 && bent >= 3 && mean >= 0.44
  // 完全张开：四指都真正伸出去、关节伸直、张幅充足。
  // 这条快速通道保证“手掌完全打开”必定触发散墨，半开的手仍回到上面的宽容兜底。
  const fullyOpen =
    reached === 4 && bent === 4 && spread >= 1.12 && mean >= 0.46 && metrics[3].tipReach >= 0.4

  // ---- 捏合 ----
  // 拇指尖与食指尖相触、且食指向掌心折回（PIP 明显弯曲）时，一律判为捏合。
  //
  // 玩家的真实姿势常常是「拇指食指捏着推拉，其余三指不自觉伸开」：旧逻辑要求
  // 「其余三指都收拢」，于是中指 / 无名指 / 小指一伸，上面几条张掌通道就会抢先命中，
  // 画面在「推拉镜头」和「散墨」之间来回跳。现在做两件事：
  //   1. 捏合判定提到张掌之前，指尖相触的姿势不再被张掌抢走；
  //   2. 「指尖相触」只看拇指尖到食指尖的距离 + 食指折回 + 食指尖离指根仍有一段距离
  //      （最后一条把「握拳时指尖并拢在掌心」排除掉），与其余三指是否伸展无关。
  const othersCurled = metrics.slice(1).every((item) => item.extension < 0.42)
  const othersMean = (extension[1] + extension[2] + extension[3]) / 3
  /** 指尖几乎贴上：张掌时拇指外张，这个距离不可能这么小 */
  const contactPinch =
    pinchGap < 0.3 && metrics[0].tipReach > 0.32 && metrics[0].pipAngle < 2.45
  /** 稍松的捏合（拇指略离开食指）：此时仍要求其余三指收拢，避免与二指 / 三指混淆 */
  const loosePinch =
    pinchGap < 0.26 && metrics[0].tipReach > 0.34 && metrics[0].pipAngle < 2.55 && othersCurled
  const pinching = contactPinch || loosePinch

  if (pinching) {
    pose = 'pinch'
    // 指距越小、其余三指越收拢，越确信是捏合；contactPinch 不依赖其余三指
    confidence = clamp01(0.56 + (0.3 - pinchGap) * 1.15 + (1 - othersMean) * 0.12)
  } else if (openByReach || openByFan || fullyOpen) {
    const openConfidence = clamp01(0.46 + mean * 0.3 + spreadScore * 0.18 + thumb * 0.06)
    const fullConfidence = clamp01(0.82 + Math.min(0.15, Math.max(0, spread - 1) * 0.08))
    pose = 'open'
    confidence = fullyOpen ? Math.max(openConfidence, fullConfidence) : openConfidence
  } else if (
    extension.every((value) => value < 0.34) &&
    metrics.every((item) => item.bend < 0.5) &&
    spread < 1.48
  ) {
    pose = 'fist'
    confidence = clamp01(describe([false, false, false, false]) * 0.84 + (1 - thumb) * 0.16)
  } else if (indexExtended && curled[1] && curled[2] && curled[3]) {
    pose = 'index'
    confidence = clamp01(describe([true, false, false, false]) * 0.9 + (thumb < 0.5 ? 0.1 : 0))
  } else if (indexExtended && middleExtended && curled[2] && curled[3]) {
    pose = 'two'
    confidence = clamp01(describe([true, true, false, false]) * 0.9 + (spread > 1.0 ? 0.1 : 0))
  } else if (indexExtended && middleExtended && ringExtended && curled[3]) {
    pose = 'three'
    confidence = clamp01(describe([true, true, true, false]) * 0.9)
  }

  return {
    pose,
    confidence: clamp01(confidence),
    // 预览画面是镜像的，这里同步镜像，手势方向与用户直觉一致
    palm: { x: 1 - px, y: py },
    palmSize,
    spread,
    openness,
    pinchGap,
    landmarks: lm,
  }
}

/**
 * 指数平滑 21 个关键点，抑制单帧抖动。
 * alpha 是新帧权重：0.68 大约相当于一帧多的惯性，比 0.62 更跟手，
 * 让自然张开的手不必“定住”太久才被识别。
 */
export function smoothLandmarks(
  previous: Landmark[] | null,
  next: Landmark[],
  alpha = 0.68,
): Landmark[] {
  if (!previous || previous.length !== next.length) {
    return next.map((point) => ({ x: point.x, y: point.y, z: point.z }))
  }
  const k = Math.max(0.05, Math.min(1, alpha))
  return next.map((point, index) => {
    const old = previous[index]
    return {
      x: old.x + (point.x - old.x) * k,
      y: old.y + (point.y - old.y) * k,
      z: old.z + (point.z - old.z) * k,
    }
  })
}

export const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
]

export function drawHandOverlay(
  canvas: HTMLCanvasElement,
  landmarks: Landmark[] | null,
  sourceSize: { width: number; height: number },
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  if (!landmarks || landmarks.length < 21) return

  // 关键点是原始（未镜像）坐标：预览视频被 CSS 镜像，所以这里同步镜像
  // 与取景框的 object-fit: contain 保持一致，兼容竖屏画面两侧的留白。
  const scale = Math.min(width / sourceSize.width, height / sourceSize.height)
  const videoWidth = sourceSize.width * scale
  const videoHeight = sourceSize.height * scale
  const toX = (lm: Landmark) => (width - videoWidth) / 2 + (1 - lm.x) * videoWidth
  const toY = (lm: Landmark) => (height - videoHeight) / 2 + lm.y * videoHeight

  const color = 'rgba(35, 32, 28, 0.55)'
  ctx.strokeStyle = color
  ctx.lineWidth = 1.2
  ctx.beginPath()
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.moveTo(toX(landmarks[a]), toY(landmarks[a]))
    ctx.lineTo(toX(landmarks[b]), toY(landmarks[b]))
  }
  ctx.stroke()

  ctx.fillStyle = color
  for (let i = 0; i < landmarks.length; i++) {
    const isTip = TIPS.includes(i) || i === 4
    ctx.beginPath()
    ctx.arc(toX(landmarks[i]), toY(landmarks[i]), isTip ? 2.4 : 1.4, 0, Math.PI * 2)
    ctx.fill()
  }
}
