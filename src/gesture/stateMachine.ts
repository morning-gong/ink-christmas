import type { HandObservation, HandPose } from './classify'

/**
 * 交互状态机。
 *
 * 优先级（高 → 低）：
 *   1. 一指 / 二指 / 三指：龙卷风 / 姜饼人 / 雪花雨
 *   2. 拇指与食指捏合：连续推拉镜头；捏合期间不判滑动、不判聚散
 *   3. 手掌左右上下滑动：切正视 / 侧视 / 俯视
 *   4. 张掌（散墨） / 握拳（凝形）——只看场景的聚散目标，不看当前聚散值，
 *      因此在树形、龙卷风、姜饼人、雪花雨、旋转模式以及「先散墨再凝形」的
 *      过渡途中都随时可用；目标已经达成时不会重复触发。
 *   5. 旋转模式下手掌移动控制视角
 *
 * 所有离散手势都要求：置信度达标 + 稳定保持 HOLD_MS + 动作间冷却 COOLDOWN_MS，
 * 以免抖动或同一姿势连续触发。滑动手势不需要保持，但要有足够的位移与方向性，
 * 触发后会重置保持计时，避免“滑一下顺带散墨”；刚做完动作的 350ms 内也不判滑动，
 * 免得散墨之后手一抖就切视角。
 */

export const HOLD_MS = 260
export const COOLDOWN_MS = 420
export const MIN_CONFIDENCE = 0.4
/** 一次滑动至少要走过的手掌位移（归一化画面宽度） */
export const SWIPE_DISTANCE = 0.16
/** 位移的统计窗口：太慢的平移不算滑动 */
export const SWIPE_WINDOW_MS = 420
/** 两次滑动之间的间隔，避免一次滑动被拆成两次 */
export const SWIPE_COOLDOWN_MS = 320
/** 刚触发过离散动作后的一小段静默，避免散墨/凝形顺手带出切视角 */
export const SWIPE_AFTER_ACTION_MS = 350
/** 捏合进入缩放前的确认时长，滤掉分类器单帧抖动 */
export const PINCH_ENTER_MS = 80
/** 指距变化的死区（比例），小于它不产生缩放 */
export const PINCH_DEADZONE = 0.008

/** 单帧置信度抖动时的宽限，避免手一抖就把保持进度清零 */
const CONFIDENCE_GRACE_MS = 190
/** 手仍在画面里、只是某一两帧分类成 unknown 时，保留已累计的保持进度 */
const POSE_GRACE_MS = 240

export type GestureForm = 'tornado' | 'ginger' | 'snow'

/** 场景当前的聚散状态：目标比数值更权威 */
export interface MorphState {
  /** 当前实际聚散值，0 = 凝形，1 = 散墨 */
  morph: number
  /** 目标：0 = 凝形，1 = 散墨 */
  target: 0 | 1
  /** 是否正在「先散墨、再换形」的过渡中 */
  pending: boolean
}

export type GestureAction =
  | { type: 'none' }
  | { type: 'morph'; value: 0 | 1 }
  | { type: 'form'; form: GestureForm }
  | { type: 'viewShift'; axis: 'x' | 'y'; direction: 1 | -1 }
  | { type: 'rotate'; dTheta: number; dPhi: number }
  /** ratio 是相机半径的逐帧倍率；entered 只在刚捏合上时为首帧 true */
  | { type: 'zoom'; ratio: number; entered: boolean }

export interface MachineResult {
  action: GestureAction
  pose: HandPose
  /** 当前姿势已稳定保持的比例，0..1，可用于 UI 进度提示 */
  holdProgress: number
  stable: boolean
}

const EMPTY: MachineResult = {
  action: { type: 'none' },
  pose: 'unknown',
  holdProgress: 0,
  stable: false,
}

const FALLBACK_STATE: MorphState = { morph: 0, target: 0, pending: false }

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

interface PalmSample {
  t: number
  x: number
  y: number
}

export class GestureMachine {
  rotateMode = false
  enabled = true

  private candidate: HandPose = 'unknown'
  private candidateSince = 0
  private lastActionAt = Number.NEGATIVE_INFINITY
  private lastPalm: { x: number; y: number } | null = null
  private lastConfidentAt = 0
  /** 已触发过的墨形手势；手离开或换姿势前不重复触发同一形态 */
  private formLatch: GestureForm | null = null
  /** 最近的手掌轨迹，用来判断一次左右 / 上下滑动 */
  private palmHistory: PalmSample[] = []
  private lastSwipeAt = Number.NEGATIVE_INFINITY
  /** 捏合：进入计时、上一次指距、是否已经进入连续缩放 */
  private pinchSince = -1
  private lastPinchGap = 0
  private pinchActive = false

  reset(): void {
    this.candidate = 'unknown'
    this.candidateSince = 0
    this.lastActionAt = Number.NEGATIVE_INFINITY
    this.lastPalm = null
    this.lastConfidentAt = 0
    this.formLatch = null
    this.palmHistory = []
    this.lastSwipeAt = Number.NEGATIVE_INFINITY
    this.pinchSince = -1
    this.lastPinchGap = 0
    this.pinchActive = false
  }

  setRotateMode(enabled: boolean): void {
    if (this.rotateMode === enabled) return
    this.rotateMode = enabled
    this.lastPalm = null
    this.palmHistory = []
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) this.reset()
  }

  update(
    observation: HandObservation | null,
    now: number,
    state: MorphState = FALLBACK_STATE,
  ): MachineResult {
    if (!this.enabled) return EMPTY
    if (!observation) {
      this.candidate = 'unknown'
      this.candidateSince = now
      this.lastPalm = null
      this.lastConfidentAt = 0
      this.formLatch = null
      this.palmHistory = []
      this.pinchSince = -1
      this.lastPinchGap = 0
      this.pinchActive = false
      return EMPTY
    }

    const confident = observation.confidence >= MIN_CONFIDENCE
    if (confident) this.lastConfidentAt = now

    if (observation.pose !== this.candidate) {
      // 分类器偶发 unknown 时不要立刻清零：自然张掌常在 open / unknown 之间抖动，
      // 保留一小段宽限，用户不必把姿势“定死”才触发。
      const keepCandidate =
        observation.pose === 'unknown' &&
        this.candidate !== 'unknown' &&
        now - this.lastConfidentAt <= POSE_GRACE_MS
      if (!keepCandidate) {
        this.candidate = observation.pose
        this.candidateSince = now
      }
    } else if (!confident && now - this.lastConfidentAt > CONFIDENCE_GRACE_MS) {
      // 持续低置信度才清零；单帧抖动保留已累计的保持时间
      this.candidateSince = now
    }

    const held = now - this.candidateSince
    const holdProgress = Math.min(1, held / HOLD_MS)
    // 保持到最后几帧偶尔掉置信度时，不把已经攒满的进度判废
    const trusted = confident || now - this.lastConfidentAt <= CONFIDENCE_GRACE_MS
    const stable = observation.pose !== 'unknown' && trusted && held >= HOLD_MS
    const cooled = now - this.lastActionAt >= COOLDOWN_MS

    let deltaX = 0
    let deltaY = 0
    if (this.lastPalm) {
      deltaX = observation.palm.x - this.lastPalm.x
      deltaY = observation.palm.y - this.lastPalm.y
    }
    this.lastPalm = observation.palm

    const form: GestureForm | null =
      observation.pose === 'index'
        ? 'tornado'
        : observation.pose === 'two'
          ? 'ginger'
          : observation.pose === 'three'
            ? 'snow'
            : null
    if (!form) this.formLatch = null

    // 1. 一指 / 二指 / 三指：龙卷风 / 姜饼人 / 雪花雨
    if (stable && cooled && form && this.formLatch !== form) {
      this.commit(now)
      this.formLatch = form
      return { action: { type: 'form', form }, pose: observation.pose, holdProgress: 1, stable: true }
    }

    // 2. 捏合推拉：连续手势，不参与滑动与聚散判定
    if (observation.pose === 'pinch') {
      this.palmHistory = []
      return this.updatePinch(observation, now, confident)
    }
    this.pinchSince = -1
    this.lastPinchGap = 0
    this.pinchActive = false

    // 3. 手掌滑动切视角：只在非墨形手势、非握拳时判定；
    //    旋转模式已经用连续移动控制镜头，此时不再叠加离散滑动。
    this.pushPalmSample(now, observation.palm)
    const swipe = this.detectSwipe(observation.palm, now)
    const swipeQuiet = now - this.lastActionAt >= SWIPE_AFTER_ACTION_MS
    if (swipe && swipeQuiet && !form && observation.pose !== 'fist' && !this.rotateMode) {
      this.lastSwipeAt = now
      this.palmHistory = []
      // 滑动是“经过”，不是“停住”：把保持计时归零，免得顺手散墨
      this.candidateSince = now
      return {
        action: { type: 'viewShift', axis: swipe.axis, direction: swipe.direction },
        pose: observation.pose,
        holdProgress: 0,
        stable: false,
      }
    }

    // 4. 张掌散墨 / 握拳凝形：以场景目标为准，任何墨形与过渡阶段都可用。
    //    捏合姿态不会被误当成拳头（分类器已区分），这里只看手势本身。
    if (stable && cooled) {
      if (observation.pose === 'fist' && state.target !== 0) {
        this.commit(now)
        return { action: { type: 'morph', value: 0 }, pose: 'fist', holdProgress: 1, stable: true }
      }
      if (observation.pose === 'open' && state.target !== 1) {
        this.commit(now)
        return { action: { type: 'morph', value: 1 }, pose: 'open', holdProgress: 1, stable: true }
      }
    }

    // 5. 旋转：仅在旋转模式，且当前不是墨形手势
    if (this.rotateMode && !form) {
      const deadzone = 0.0022
      if (Math.abs(deltaX) > deadzone || Math.abs(deltaY) > deadzone) {
        return {
          action: {
            type: 'rotate',
            dTheta: clamp(-deltaX * 3.6, -0.1, 0.1),
            dPhi: clamp(deltaY * 2.6, -0.08, 0.08),
          },
          pose: observation.pose,
          holdProgress,
          stable,
        }
      }
    }

    return { action: { type: 'none' }, pose: observation.pose, holdProgress, stable }
  }

  /**
   * 捏合缩放：确认 PINCH_ENTER_MS 后进入连续模式，
   * 每帧用「当前指距 / 上一帧指距」作为相机半径倍率。
   */
  private updatePinch(
    observation: HandObservation,
    now: number,
    confident: boolean,
  ): MachineResult {
    if (this.pinchSince < 0) this.pinchSince = now
    const entering = now - this.pinchSince < PINCH_ENTER_MS
    const progress = Math.min(1, (now - this.pinchSince) / PINCH_ENTER_MS)
    if (entering) {
      return { action: { type: 'none' }, pose: 'pinch', holdProgress: progress, stable: false }
    }
    if (!confident) {
      return { action: { type: 'none' }, pose: 'pinch', holdProgress: 1, stable: true }
    }

    const gap = observation.pinchGap
    const previous = this.lastPinchGap
    this.lastPinchGap = gap

    if (!this.pinchActive) {
      this.pinchActive = true
      return { action: { type: 'zoom', ratio: 1, entered: true }, pose: 'pinch', holdProgress: 1, stable: true }
    }

    if (previous > 0) {
      const ratio = gap / previous
      if (Math.abs(ratio - 1) >= PINCH_DEADZONE) {
        this.palmHistory = []
        return { action: { type: 'zoom', ratio, entered: false }, pose: 'pinch', holdProgress: 1, stable: true }
      }
    }

    return { action: { type: 'none' }, pose: 'pinch', holdProgress: 1, stable: true }
  }

  private pushPalmSample(now: number, palm: { x: number; y: number }): void {
    this.palmHistory.push({ t: now, x: palm.x, y: palm.y })
    if (this.palmHistory.length > 24) this.palmHistory.shift()
    while (this.palmHistory.length > 1 && now - this.palmHistory[0].t > SWIPE_WINDOW_MS) {
      this.palmHistory.shift()
    }
  }

  /**
   * 以窗口内最早的一帧为起点判断位移。
   * 横向位移占优才算左右滑动，纵向占优才算上下滑动；斜着划不会两边都触发。
   */
  private detectSwipe(
    palm: { x: number; y: number },
    now: number,
  ): { axis: 'x' | 'y'; direction: 1 | -1 } | null {
    if (this.palmHistory.length < 2) return null
    if (now - this.lastSwipeAt < SWIPE_COOLDOWN_MS) return null
    const start = this.palmHistory[0]
    if (now - start.t > SWIPE_WINDOW_MS) return null

    const dx = palm.x - start.x
    const dy = palm.y - start.y
    const ax = Math.abs(dx)
    const ay = Math.abs(dy)
    if (Math.max(ax, ay) < SWIPE_DISTANCE) return null

    if (ax >= ay * 1.25) return { axis: 'x', direction: dx > 0 ? 1 : -1 }
    if (ay >= ax * 1.25) return { axis: 'y', direction: dy > 0 ? 1 : -1 }
    return null
  }

  private commit(now: number): void {
    this.lastActionAt = now
    this.lastConfidentAt = now
    this.candidate = 'unknown'
    this.candidateSince = now
  }
}

const POSE_LABEL: Record<HandPose, string> = {
  open: '张掌',
  fist: '握拳',
  pinch: '捏合',
  index: '一指',
  two: '二指',
  three: '三指',
  unknown: '待识别',
}

export function poseLabel(pose: HandPose): string {
  return POSE_LABEL[pose]
}
