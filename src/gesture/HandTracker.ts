import { isMobileDevice } from '../core/device'
import type { HandLandmarker } from '@mediapipe/tasks-vision'
import { classifyHand, smoothLandmarks, type HandObservation, type Landmark } from './classify'

/**
 * 资源全部优先走本地：模型与 wasm 随项目放在 public/ 下，
 * 这样断网、内网、评审机也能完成手势识别；CDN 仅作为缺失时的兜底。
 */
const CDN_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

function assetUrl(path: string): string {
  return new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href
}

const WASM_PATH = assetUrl('wasm')
const MODEL_URLS = [assetUrl('models/hand_landmarker.task'), CDN_MODEL_URL]

const DESKTOP_DETECT_INTERVAL_MS = 33
const MOBILE_DETECT_INTERVAL_MS = 50
const LOST_HAND_MS = 550

export function describeCameraError(error: unknown): string {
  const err = error as { name?: string; message?: string }
  if (!window.isSecureContext) {
    return '手机和平板需要通过受信任的 HTTPS 地址开启摄像头。请使用 HTTPS 链接，或先通过触屏游玩。'
  }
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '摄像头权限被拒绝。可在浏览器地址栏的权限图标里重新允许，或先使用鼠标 / 触屏操作。'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return '没有检测到可用的摄像头。'
    case 'NotReadableError':
    case 'TrackStartError':
      return '摄像头正被其它程序占用（会议软件、相机等），关掉后再试。'
    case 'OverconstrainedError':
      return '摄像头不支持请求的分辨率。'
    case 'AbortError':
      return '摄像头启动被中断，请重试。'
    default:
      return `摄像头启动失败：${err?.message || '未知错误'}`
  }
}

/**
 * 摄像头 + MediaPipe HandLandmarker 的薄封装。
 * 注意：只在本机浏览器内推理，视频帧不会上传。
 */
export class HandTracker {
  private readonly detectIntervalMs = isMobileDevice(navigator.userAgent, navigator.maxTouchPoints)
    ? MOBILE_DETECT_INTERVAL_MS
    : DESKTOP_DETECT_INTERVAL_MS
  private startGeneration = 0
  private landmarker: HandLandmarker | null = null
  private initializing: Promise<HandLandmarker> | null = null
  private stream: MediaStream | null = null
  private video: HTMLVideoElement | null = null
  private rafId = 0
  private running = false
  private starting = false
  private disposed = false
  private lastDetectAt = 0
  private lastVideoTime = -1
  private lastSeenAt = 0
  private smoothed: Landmark[] | null = null
  private smoothedAt = 0

  onFrame: ((observation: HandObservation | null, raw: Landmark[] | null) => void) | null = null
  onStatus: ((text: string) => void) | null = null

  private async ensureLandmarker(): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker
    if (this.initializing) return this.initializing

    this.initializing = (async () => {
      if (this.disposed) throw new Error('组件已卸载')
      const vision = await import('@mediapipe/tasks-vision')
      this.onStatus?.('加载手部模型与 wasm…')
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_PATH)
      let lastError: unknown = null

      for (const url of MODEL_URLS) {
        for (const delegate of ['GPU', 'CPU'] as const) {
          if (this.disposed) throw new Error('组件已卸载')
          try {
            this.onStatus?.(`启动手部识别（${delegate}）…`)
            const landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: url, delegate },
              runningMode: 'VIDEO',
              numHands: 1,
              minHandDetectionConfidence: 0.35,
              minHandPresenceConfidence: 0.35,
              minTrackingConfidence: 0.35,
            })
            if (this.disposed) {
              landmarker.close()
              throw new Error('组件已卸载')
            }
            this.landmarker = landmarker
            this.onStatus?.('手部模型就绪')
            return landmarker
          } catch (error) {
            lastError = error
          }
        }
      }
      throw lastError instanceof Error ? lastError : new Error('手部模型加载失败')
    })()

    try {
      return await this.initializing
    } finally {
      this.initializing = null
    }
  }

  async preload(): Promise<void> {
    if (this.disposed || this.running) return
    try {
      await this.ensureLandmarker()
    } catch {
      // 预加载失败不阻塞页面，开摄像头时会再试并给出错误提示
    }
  }

  async start(video: HTMLVideoElement): Promise<void> {
    if (this.disposed) throw new Error('组件已卸载')
    if (this.running || this.starting) return
    if (!window.isSecureContext) throw new Error('insecure-context')
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('media-devices-unavailable')

    const generation = ++this.startGeneration
    this.starting = true
    this.video = video
    this.onStatus?.('请求摄像头权限…')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
      })

      if (generation !== this.startGeneration) {
        stream.getTracks().forEach((track) => track.stop())
        throw new Error('摄像头启动已取消')
      }

      this.stream = stream
      video.muted = true
      video.playsInline = true
      video.srcObject = stream

      this.onStatus?.('等待摄像头画面…')
      let playbackTimeout = 0
      try {
        await Promise.race([
          video.play(),
          new Promise<never>((_, reject) => {
            playbackTimeout = window.setTimeout(() => {
              reject(new Error('摄像头没有返回画面，请关闭占用摄像头的应用后重试。'))
            }, 12000)
          }),
        ])
      } finally {
        window.clearTimeout(playbackTimeout)
      }
      await this.ensureLandmarker()
      if (generation !== this.startGeneration || !stream.active) {
        throw new Error('摄像头连接已中断，请重新开启摄像头。')
      }
      this.running = true
      this.lastSeenAt = performance.now()
      this.lastVideoTime = -1
      this.loop()
    } catch (error) {
      this.releaseMedia()
      throw error
    } finally {
      this.starting = false
    }
  }

  private loop = (): void => {
    if (!this.running || this.disposed) return
    this.rafId = requestAnimationFrame(this.loop)

    const video = this.video
    const landmarker = this.landmarker
    if (!video || !landmarker) return
    if (video.readyState < 2 || video.videoWidth === 0) return

    const now = performance.now()
    if (now - this.lastDetectAt < this.detectIntervalMs) return
    if (video.currentTime === this.lastVideoTime) return

    this.lastDetectAt = now
    this.lastVideoTime = video.currentTime

    try {
      const result = landmarker.detectForVideo(video, now)
      const hand = result.landmarks?.[0]
      if (hand && hand.length >= 21) {
        const points: Landmark[] = hand.map((point) => ({ x: point.x, y: point.y, z: point.z }))
        // 短暂丢失后重新出现时直接采用新帧，避免把手拖影带到新位置
        const continuous = this.smoothedAt > 0 && now - this.smoothedAt < 240
        const smoothed = smoothLandmarks(this.smoothed, points, continuous ? 0.62 : 1)
        this.smoothed = smoothed
        this.smoothedAt = now
        this.lastSeenAt = now
        this.onFrame?.(classifyHand(smoothed), smoothed)
      } else if (now - this.lastSeenAt > LOST_HAND_MS) {
        this.smoothed = null
        this.smoothedAt = 0
        this.onFrame?.(null, null)
      }
    } catch (error) {
      // 单帧失败不终止整个识别循环
      console.warn('[hand] detect failed', error)
    }
  }

  private releaseMedia(): void {
    this.startGeneration++
    this.running = false
    cancelAnimationFrame(this.rafId)
    this.rafId = 0
    this.lastVideoTime = -1
    this.lastDetectAt = 0
    this.lastSeenAt = 0
    this.smoothed = null
    this.smoothedAt = 0

    if (this.video) {
      this.video.srcObject = null
      this.video = null
    }
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
  }

  stop(): void {
    this.releaseMedia()
    this.onFrame?.(null, null)
  }

  dispose(): void {
    this.disposed = true
    this.releaseMedia()
    this.landmarker?.close()
    this.landmarker = null
    this.onFrame = null
    this.onStatus = null
  }
}
