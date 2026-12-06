import { InkScene, type Form, type Quality } from '../three/scene'
import type { HandTracker } from '../gesture/HandTracker'
import { GestureMachine, poseLabel, type GestureAction } from '../gesture/stateMachine'
import { drawHandOverlay, type HandObservation, type Landmark } from '../gesture/classify'
import {
  MODEL_DOWNLOAD_HINT,
  inAppBrowserName,
  shouldPreloadHandModel,
} from './device'
import { IDLE_DEMO_STEP_MS, demoStepAt, shouldStartDemo, type DemoStep } from './idle'
import { WakeLockGuard } from './wakeLock'
import type { UiState } from './types'

type HandTrackerModule = typeof import('../gesture/HandTracker')
type PostcardModule = typeof import('../share/postcard')

export interface ExperienceOptions {
  host: HTMLElement
  video: HTMLVideoElement | null
  overlay: HTMLCanvasElement | null
  onPatch: (patch: Partial<UiState>) => void
}

const QUALITY_ORDER: Quality[] = ['high', 'mid', 'low']

/**
 * 把三维场景、手势识别、交互状态机和界面状态串起来。
 * React 只负责界面，不进入渲染循环。
 */
export class Experience {
  readonly scene: InkScene
  /** 手势模块按需动态加载：只有预取模型或开启摄像头时才创建 HandTracker */
  private tracker: HandTracker | null = null
  private trackerModule: HandTrackerModule | null = null
  private trackerLoading: Promise<HandTracker> | null = null
  private readonly machine = new GestureMachine()
  private readonly video: HTMLVideoElement | null
  private readonly overlay: HTMLCanvasElement | null
  private readonly onPatch: (patch: Partial<UiState>) => void

  private cameraLive = false
  private cameraRequesting = false
  private debug = false
  private previewHidden = false
  private disposed = false
  private lastGestureUi = 0
  private lastLandmarks: Landmark[] | null = null
  private toastTimer = 0
  private preloadTimer = 0
  private readyTimer = 0
  /** 最近一次交互时刻，空闲墨戏据此判断 */
  private lastActivityAt = performance.now()
  private idleTimer = 0
  private idlePaused = false
  private demoActive = false
  private demoEnabled = true
  private demoIndex = 0
  private demoNextAt = 0
  private actionTimer = 0
  /** 微信 / QQ 等内置浏览器：它们的 WebView 常常拿不到摄像头 */
  private readonly inAppBrowser: string | null
  /** 摄像头识别期间保持屏幕常亮，平板挂机演示不被锁屏 */
  private readonly wakeLock = new WakeLockGuard()
  private modelHintShown = false
  /** 手势模型是否已经载入：决定「首次识别要等模型」的提示是否还值得弹 */
  private modelReady = false
  /** 打开明信片时抓取的一帧，换题跋时复用，避免反复重渲染 */
  private postcardFrame: HTMLCanvasElement | null = null

  constructor(options: ExperienceOptions) {
    this.video = options.video
    this.overlay = options.overlay
    this.onPatch = options.onPatch
    this.inAppBrowser = inAppBrowserName(navigator.userAgent)

    this.scene = new InkScene(options.host)

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    this.demoEnabled = !reducedMotion

    this.scene.onStatus = (status) => {
      this.onPatch({
        fps: status.fps,
        morph: status.morph,
        morphTarget: status.morphTarget,
        pending: status.pending,
        quality: status.quality,
        form: status.form,
        tornado: status.tornado,
      })
    }
    this.scene.onFatal = (message) => {
      this.cameraLive = false
      this.tracker?.stop()
      this.releaseWakeLock()
      this.onPatch({
        ready: true,
        sceneError: message,
        camera: 'off',
        cameraError: null,
        cameraStatus: null,
        gesture: 'unknown',
        gestureLabel: '待识别',
        holdProgress: 0,
      })
    }

    this.onPatch({
      quality: this.scene.getQuality(),
      fps: 60,
      demoEnabled: this.demoEnabled,
      morphTarget: this.scene.getMorphTarget(),
      pending: this.scene.hasPendingForm(),
      inAppBrowser: this.inAppBrowser,
      cameraStatus: null,
      modelReady: false,
    })
  }

  start(): void {
    this.scene.start()
    requestAnimationFrame(() => {
      this.readyTimer = window.setTimeout(() => this.onPatch({ ready: true }), 260)
    })
    // 只在桌面端网络 / 内存条件都不错时预取 37 MB 手势模型；
    // 手机、平板、省流与慢网一律等用户点「开启摄像头」再加载。
    this.preloadTimer = window.setTimeout(() => {
      const navigatorHints = navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string }
        deviceMemory?: number
      }
      const shouldPreload = shouldPreloadHandModel(
        navigator.userAgent,
        {
          online: navigator.onLine,
          saveData: navigatorHints.connection?.saveData,
          effectiveType: navigatorHints.connection?.effectiveType,
          deviceMemory: navigatorHints.deviceMemory,
          hardwareConcurrency: navigator.hardwareConcurrency,
        },
        navigator.maxTouchPoints,
      )
      if (shouldPreload) {
        void this.ensureTracker()
          .then((tracker) => tracker.preload())
          .catch(() => {
            // 手势模块加载失败不阻塞页面，开摄像头时会再试并给出错误提示
          })
      }
    }, 3200)

    document.addEventListener('fullscreenchange', this.handleFullscreenChange)
    // 任何真实交互都算“醒着”：既刷新空闲计时，也立刻停掉墨戏
    window.addEventListener('pointerdown', this.handleActivity, { passive: true })
    window.addEventListener('keydown', this.handleActivity)
    window.addEventListener('wheel', this.handleActivity, { passive: true })
    window.addEventListener('touchstart', this.handleActivity, { passive: true })
    document.addEventListener('visibilitychange', this.handleVisibilityChange)
    this.lastActivityAt = performance.now()
    this.idleTimer = window.setInterval(this.tickIdle, 1000)
  }

  /* ------------------------------------------------------------- 手势 */

  /**
   * 动态加载手势模块并创建 HandTracker（只创建一次）。
   * 回调在这里统一接线，创建时机从构造期推迟到首次真正需要时。
   */
  private async ensureTracker(): Promise<HandTracker> {
    if (this.tracker) return this.tracker
    if (this.trackerLoading) return this.trackerLoading

    this.trackerLoading = (async () => {
      const module = await import('../gesture/HandTracker')
      this.trackerModule = module
      const tracker = new module.HandTracker()
      if (this.disposed) {
        tracker.dispose()
        throw new Error('组件已卸载')
      }
      tracker.onFrame = (observation, raw) => this.handleHand(observation, raw)
      tracker.onStatus = (text) => {
        // 模型 / 摄像头加载进度展示在镜头卡上；失败时再额外 Toast 一次
        this.onPatch({ cameraStatus: text })
        if (text.includes('就绪')) {
          this.modelReady = true
          this.onPatch({ modelReady: true })
        }
        if (text.includes('失败')) this.showToast(text)
      }
      this.tracker = tracker
      return tracker
    })()

    try {
      return await this.trackerLoading
    } finally {
      this.trackerLoading = null
    }
  }

  /** 按需加载明信片模块：合成逻辑只在用户点「存卷」时才用得上 */
  private async loadPostcardModule(): Promise<PostcardModule> {
    return import('../share/postcard')
  }

  private handleHand(observation: HandObservation | null, raw: Landmark[] | null): void {
    const now = performance.now()
    // 把场景的聚散目标交给状态机：张掌 / 握拳在任何墨形与过渡阶段都能生效
    const result = this.machine.update(observation, now, {
      morph: this.scene.getMorph(),
      target: this.scene.getMorphTarget(),
      pending: this.scene.hasPendingForm(),
    })

    switch (result.action.type) {
      case 'morph':
        this.applyMorph(result.action.value)
        break
      case 'form':
        this.applyForm(result.action.form)
        break
      case 'viewShift': {
        // 左右滑：右 → 侧视，左 → 正视；上下滑：上 → 俯视，下 → 正视
        const axis = result.action.axis
        const dir = result.action.direction
        const view = axis === 'x' ? (dir > 0 ? 1 : 0) : dir < 0 ? 2 : 0
        this.scene.setView(view)
        this.onPatch({ view })
        break
      }
      case 'zoom':
        if (result.action.ratio !== 1) {
          this.scene.zoomBy(Math.min(1.06, Math.max(0.94, result.action.ratio)))
        }
        break
      case 'rotate':
        this.scene.orbit(result.action.dTheta, result.action.dPhi)
        break
      default:
        break
    }

    if (result.action.type !== 'none') {
      this.noteActivity()
      const label = this.describeAction(result.action)
      if (label) this.flashAction(label, now)
    }

    if (this.debug && this.overlay) {
      this.lastLandmarks = raw
      this.drawOverlay(raw)
    }

    if (now - this.lastGestureUi > 120) {
      this.lastGestureUi = now
      this.onPatch({
        gesture: result.pose,
        gestureLabel: poseLabel(result.pose),
        holdProgress: result.holdProgress,
      })
    }
  }

  /** 最近一次手势动作的短文案，用于镜头卡上的浮标 */
  private describeAction(action: GestureAction): string | null {
    switch (action.type) {
      case 'morph':
        return action.value === 1 ? '散墨' : '凝形'
      case 'form':
        return action.form === 'tornado' ? '龙卷风' : action.form === 'ginger' ? '姜饼人' : '雪花雨'
      case 'viewShift':
        return '切视角'
      case 'zoom':
        return action.entered ? '捏合 · 推拉' : null
      default:
        return null
    }
  }

  private flashAction(label: string, at: number): void {
    this.onPatch({ actionLabel: label, actionAt: at })
    window.clearTimeout(this.actionTimer)
    this.actionTimer = window.setTimeout(() => this.onPatch({ actionLabel: null }), 1500)
  }

  /* ------------------------------------------------------- 空闲墨戏 */

  private handleActivity = (): void => {
    this.noteActivity()
  }

  private handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      this.lastActivityAt = performance.now()
      if (this.cameraLive) void this.requestWakeLock()
    } else {
      // 切到后台时浏览器会自动释放 Wake Lock；这里同步清掉引用，回来再申请
      this.wakeLock.forget()
    }
  }

  /** 任何交互都刷新空闲计时；墨戏进行中则立即停止并聚拢 */
  private noteActivity(): void {
    this.lastActivityAt = performance.now()
    if (this.demoActive) this.stopDemo()
  }

  private tickIdle = (): void => {
    if (this.disposed) return
    const now = performance.now()
    if (document.visibilityState === 'hidden') {
      if (this.demoActive) this.stopDemo()
      return
    }
    if (this.demoActive) {
      if (now >= this.demoNextAt) this.advanceDemo(now)
      return
    }
    const shouldStart = shouldStartDemo(now, this.lastActivityAt, {
      visible: true,
      cameraLive: this.cameraLive,
      paused: this.idlePaused,
      demoEnabled: this.demoEnabled,
    })
    if (shouldStart) this.startDemo(now)
  }

  private startDemo(now: number): void {
    this.demoActive = true
    this.demoIndex = 0
    this.onPatch({ demo: true })
    this.showToast('墨戏：空闲自动演示中，任何操作即停。')
    this.runDemoStep(demoStepAt(this.demoIndex))
    this.demoIndex += 1
    this.demoNextAt = now + IDLE_DEMO_STEP_MS
  }

  private advanceDemo(now: number): void {
    this.runDemoStep(demoStepAt(this.demoIndex))
    this.demoIndex += 1
    this.demoNextAt = now + IDLE_DEMO_STEP_MS
  }

  private runDemoStep(step: DemoStep): void {
    switch (step.kind) {
      case 'morph':
        this.applyMorph(step.value)
        break
      case 'form':
        if (step.form === 'tree') this.returnToTree()
        else this.setForm(step.form)
        break
      case 'tornado':
        if (step.on) this.setForm('tornado')
        else this.returnToTree()
        break
    }
  }

  private stopDemo(): void {
    if (!this.demoActive) return
    this.demoActive = false
    this.demoIndex = 0
    this.onPatch({ demo: false })
    // 退出时把墨收拢到当前（或切换中的）墨形，避免停在散墨中间
    this.scene.setMorphTarget(0)
    this.onPatch({ morphTarget: 0, pending: this.scene.hasPendingForm() })
  }

  toggleDemo(): void {
    this.demoEnabled = !this.demoEnabled
    // 重新开启时从「现在」重新计时，别刚打开就立刻开始演示
    this.lastActivityAt = performance.now()
    if (!this.demoEnabled) this.stopDemo()
    this.onPatch({ demoEnabled: this.demoEnabled })
    this.showToast(
      this.demoEnabled ? '墨戏已开启：空闲 30 秒后自动演示。' : '墨戏已关闭。',
    )
  }

  /** 指南、明信片等对话框打开时暂停空闲墨戏 */
  setIdlePaused(paused: boolean): void {
    this.idlePaused = paused
    if (paused) this.stopDemo()
  }

  private drawOverlay(raw: Landmark[] | null): void {
    const canvas = this.overlay
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.round(rect.height))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    drawHandOverlay(canvas, raw, {
      width: this.video?.videoWidth || width,
      height: this.video?.videoHeight || height,
    })
  }

  /* ------------------------------------------------------------- 摄像头 */

  async toggleCamera(): Promise<void> {
    if (this.cameraRequesting) return
    if (this.cameraLive) {
      this.stopCamera()
      return
    }
    if (!this.video) {
      this.showToast('视频元素尚未就绪，请刷新页面后重试。')
      return
    }

    this.cameraRequesting = true
    this.onPatch({
      camera: 'requesting',
      cameraError: null,
      cameraStatus: '正在启动摄像头与手势模型…',
    })
    if (!this.modelReady && !this.modelHintShown) {
      this.modelHintShown = true
      this.showToast(MODEL_DOWNLOAD_HINT)
    }
    try {
      const tracker = await this.ensureTracker()
      await tracker.start(this.video)
      if (this.disposed) return
      this.cameraLive = true
      this.machine.reset()
      this.stopDemo()
      void this.requestWakeLock()
      this.onPatch({
        camera: 'live',
        cameraError: null,
        cameraStatus: null,
        modelReady: true,
        gesture: 'unknown',
        gestureLabel: '待识别',
      })
      this.showToast('摄像头已就绪：张掌散墨、握拳凝形；一指卷成龙卷风，二指挂起姜饼人，三指落雪；手掌左右上下滑动切视角。')
      if (this.debug) this.drawOverlay(null)
    } catch (error) {
      if (this.disposed) return
      const describe = this.trackerModule?.describeCameraError
      const baseMessage = error instanceof Error && error.message === 'media-devices-unavailable'
        ? '当前浏览器未提供摄像头接口。请用 Safari 或 Chrome 打开，或先通过触屏游玩。'
        : describe
          ? describe(error)
          : `摄像头启动失败：${error instanceof Error ? error.message : '未知错误'}`
      const message = this.inAppBrowser
        ? `${this.inAppBrowser}内置浏览器通常无法调用摄像头。请点右上角「…」→ 在浏览器打开，或改用 Safari / Chrome。`
        : baseMessage
      this.cameraLive = false
      this.tracker?.stop()
      this.releaseWakeLock()
      this.onPatch({
        camera: 'error',
        cameraError: message,
        cameraStatus: null,
        gesture: 'unknown',
        gestureLabel: '待识别',
        holdProgress: 0,
      })
      this.showToast(message)
    } finally {
      this.cameraRequesting = false
    }
  }

  private stopCamera(): void {
    this.cameraLive = false
    this.tracker?.stop()
    this.releaseWakeLock()
    this.lastLandmarks = null
    if (this.overlay) {
      const ctx = this.overlay.getContext('2d')
      ctx?.clearRect(0, 0, this.overlay.width, this.overlay.height)
    }
    this.onPatch({
      camera: 'off',
      cameraError: null,
      cameraStatus: null,
      gesture: 'unknown',
      gestureLabel: '待识别',
      holdProgress: 0,
    })
  }

  /** 摄像头识别期间保持屏幕常亮；不支持或权限被拒时静默跳过 */
  private async requestWakeLock(): Promise<void> {
    if (this.disposed || !this.cameraLive) return
    await this.wakeLock.request()
  }

  private releaseWakeLock(): void {
    this.wakeLock.release()
  }

  /* ------------------------------------------------------------- 控制 */

  toggleRotate(): void {
    const next = !this.machine.rotateMode
    this.machine.setRotateMode(next)
    this.onPatch({ rotateMode: next })
  }

  toggleGestures(): void {
    const next = !this.machine.enabled
    this.machine.setEnabled(next)
    this.onPatch({ gestureEnabled: next })
  }

  cycleQuality(): void {
    const current = this.scene.getQuality()
    const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(current) + 1) % QUALITY_ORDER.length]
    this.scene.setQuality(next)
    this.onPatch({ quality: next })
  }

  setView(index: number): void {
    this.scene.setView(index)
    this.onPatch({ view: index })
  }

  /** 切换墨形：龙卷风（树）、姜饼人、雪花雨。走同一套「先散墨、再凝形」 */
  setForm(kind: 'tornado' | 'ginger' | 'snow'): void {
    this.machine.reset()
    if (kind === 'tornado') {
      this.scene.setForm('tree')
      this.scene.setTornado(true)
      this.onPatch({ form: 'tree', tornado: true })
    } else {
      this.scene.setTornado(false)
      this.scene.setForm(kind)
      this.onPatch({ form: kind, tornado: false })
    }
  }

  /** 再点一次同一个形态就回到树形 */
  toggleForm(kind: 'tornado' | 'ginger' | 'snow'): void {
    const active = kind === 'tornado' ? this.scene.isTornado() : this.scene.getForm() === kind
    if (active) this.returnToTree()
    else this.setForm(kind)
  }

  returnToTree(): void {
    this.machine.reset()
    this.scene.setTornado(false)
    this.scene.setForm('tree')
    this.onPatch({ form: 'tree', tornado: false })
  }

  reset(): void {
    this.machine.reset()
    this.scene.resetForm()
    this.scene.resetCamera()
    this.onPatch({
      view: 0,
      morph: 0,
      morphTarget: 0,
      pending: false,
      form: 'tree',
      tornado: false,
      gesture: 'unknown',
      gestureLabel: '待识别',
      holdProgress: 0,
      actionLabel: null,
    })
  }

  private applyForm(kind: 'tornado' | 'ginger' | 'snow'): void {
    if (kind === 'tornado') {
      this.scene.setForm('tree')
      this.scene.setTornado(true)
      this.onPatch({ form: 'tree', tornado: true })
      return
    }
    this.scene.setTornado(false)
    this.scene.setForm(kind)
    this.onPatch({ form: kind as Form, tornado: false })
  }

  toggleMorph(): void {
    this.machine.reset()
    this.applyMorph(this.scene.isAssembled() ? 1 : 0)
  }

  disperse(): void {
    this.machine.reset()
    this.applyMorph(1)
  }

  assemble(): void {
    this.machine.reset()
    this.applyMorph(0)
  }

  private applyMorph(value: 0 | 1): void {
    this.scene.setMorphTarget(value)
    // 立即反馈按钮文案；实际墨水形变由场景逐帧缓动
    this.onPatch({
      morphTarget: this.scene.getMorphTarget(),
      pending: this.scene.hasPendingForm(),
    })
  }

  toggleDebug(): void {
    this.debug = !this.debug
    this.onPatch({ debug: this.debug })
    if (!this.debug && this.overlay) {
      const ctx = this.overlay.getContext('2d')
      ctx?.clearRect(0, 0, this.overlay.width, this.overlay.height)
    }
  }

  togglePreview(): void {
    this.previewHidden = !this.previewHidden
    this.onPatch({ previewHidden: this.previewHidden })
  }

  /* ------------------------------------------------------------- 明信片 */

  /**
   * 按当前相机取一帧，连同题跋、日期与朱印合成 1800×1200 明信片。
   * 明信片模块按需动态加载；返回可转为 data URL 的画布，三维场景不可用时返回 null。
   */
  async capturePostcard(coupletIndex = 0): Promise<HTMLCanvasElement | null> {
    try {
      const { POSTCARD_SCENE, composePostcard } = await this.loadPostcardModule()
      this.postcardFrame = this.scene.captureFrame(POSTCARD_SCENE.width, POSTCARD_SCENE.height)
      return composePostcard(this.postcardFrame, coupletIndex, new Date())
    } catch (error) {
      console.error('[ink-christmas] postcard capture failed', error)
      this.showToast('明信片取景失败，请稍后再试。')
      return null
    }
  }

  /** 复用已取到的一帧，只更换题跋与日期 */
  async renderPostcard(coupletIndex: number): Promise<HTMLCanvasElement | null> {
    if (!this.postcardFrame) return this.capturePostcard(coupletIndex)
    try {
      const { composePostcard } = await this.loadPostcardModule()
      return composePostcard(this.postcardFrame, coupletIndex, new Date())
    } catch (error) {
      console.error('[ink-christmas] postcard compose failed', error)
      this.showToast('明信片合成失败，请重新取景。')
      return null
    }
  }

  async toggleFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch {
      this.showToast('当前浏览器拒绝了全屏请求。')
    }
  }

  private handleFullscreenChange = (): void => {
    this.onPatch({ fullscreen: Boolean(document.fullscreenElement) })
    // 全屏后画布尺寸变化，等一帧再校正
    window.setTimeout(() => this.scene.resizeNow(), 120)
  }

  showToast(message: string): void {
    this.onPatch({ toast: message })
    window.clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => this.onPatch({ toast: null }), 5600)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    window.clearTimeout(this.toastTimer)
    window.clearTimeout(this.preloadTimer)
    window.clearTimeout(this.readyTimer)
    window.clearTimeout(this.actionTimer)
    window.clearInterval(this.idleTimer)
    this.idleTimer = 0
    this.releaseWakeLock()
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange)
    document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    window.removeEventListener('pointerdown', this.handleActivity)
    window.removeEventListener('keydown', this.handleActivity)
    window.removeEventListener('wheel', this.handleActivity)
    window.removeEventListener('touchstart', this.handleActivity)
    if (this.tracker) {
      this.tracker.onFrame = null
      this.tracker.onStatus = null
      this.tracker.dispose()
      this.tracker = null
    }
    this.scene.onStatus = null
    this.scene.onFatal = null
    this.scene.dispose()
    this.postcardFrame = null
  }
}
