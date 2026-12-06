import type { HandPose } from '../gesture/classify'
import type { Form, Quality } from '../three/scene'

export type CameraState = 'idle' | 'requesting' | 'live' | 'off' | 'error'

export interface UiState {
  ready: boolean
  /** WebGL / 渲染器初始化失败时的降级原因；null 表示三维场景可用 */
  sceneError: string | null
  camera: CameraState
  cameraError: string | null
  /** 摄像头 / 模型加载过程中的临时状态文案 */
  cameraStatus: string | null
  /** 手势模型是否已经载入（移动端按需加载，首屏为 false） */
  modelReady: boolean
  /** 微信 / QQ 等内置浏览器名称，null 表示普通浏览器 */
  inAppBrowser: string | null
  gesture: HandPose
  gestureLabel: string
  holdProgress: number
  fps: number
  quality: Quality
  rotateMode: boolean
  gestureEnabled: boolean
  debug: boolean
  previewHidden: boolean
  view: number
  /** 当前墨形：树 / 姜饼人 / 雪花雨 */
  form: Form
  /** 树是否在龙卷风里转 */
  tornado: boolean
  morph: number
  /** 目标形态：0 = 凝形，1 = 散墨；用于按钮文案即时反馈 */
  morphTarget: 0 | 1
  /** 是否正处于「先散墨、再换形」的过渡中 */
  pending: boolean
  /** 最近一次手势动作的文案，如「散墨」「凝形」「龙卷风」 */
  actionLabel: string | null
  /** 动作触发时刻，用作动画重播的 key */
  actionAt: number
  /** 空闲墨戏是否正在演示 */
  demo: boolean
  /** 用户是否允许空闲墨戏 */
  demoEnabled: boolean
  toast: string | null
  fullscreen: boolean
}

export const INITIAL_UI: UiState = {
  ready: false,
  sceneError: null,
  camera: 'idle',
  cameraError: null,
  cameraStatus: null,
  modelReady: false,
  inAppBrowser: null,
  gesture: 'unknown',
  gestureLabel: '待识别',
  holdProgress: 0,
  fps: 60,
  quality: 'high',
  rotateMode: false,
  gestureEnabled: true,
  debug: false,
  previewHidden: false,
  view: 0,
  form: 'tree',
  tornado: false,
  morph: 0,
  morphTarget: 0,
  pending: false,
  actionLabel: null,
  actionAt: 0,
  demo: false,
  demoEnabled: true,
  toast: null,
  fullscreen: false,
}
