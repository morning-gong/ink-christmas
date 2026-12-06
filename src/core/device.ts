/**
 * 设备与宿主环境判定。
 *
 * 只做纯字符串 / 数值判断，不碰 DOM，方便逻辑测试。
 * 这些判断决定两件影响手机体验的事：
 *   1. 是否在页面打开时就预取 37 MB 的手势模型（移动端不预取，点开摄像头再加载）；
 *   2. 是否在微信 / QQ 等内置浏览器里，需要提示用户换系统浏览器打开。
 */

export type InAppBrowser = '微信' | 'QQ' | '微博' | '支付宝' | '钉钉' | null

/** 手机 / 平板，包括伪装成桌面 Safari 的 iPadOS */
export function isMobileDevice(userAgent: string, maxTouchPoints = 0): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return true
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1
}

/** 识别常见内置浏览器；它们的 WebView 往往拿不到摄像头权限 */
export function inAppBrowserName(userAgent: string): InAppBrowser {
  if (/MicroMessenger/i.test(userAgent)) return '微信'
  if (/\bQQ\//i.test(userAgent) || /QQBrowser/i.test(userAgent)) return 'QQ'
  if (/Weibo/i.test(userAgent)) return '微博'
  if (/AlipayClient/i.test(userAgent)) return '支付宝'
  if (/DingTalk/i.test(userAgent)) return '钉钉'
  return null
}

export interface NetworkHints {
  online: boolean
  saveData?: boolean
  /** navigator.connection.effectiveType，如 '4g' / '3g' / '2g' */
  effectiveType?: string
  /** navigator.deviceMemory（GB） */
  deviceMemory?: number
  /** navigator.hardwareConcurrency */
  hardwareConcurrency?: number
}

/**
 * 只有桌面、在线、非省流、网络与内存都够好时才在空闲时预取手势模型。
 * 手机 / 平板、省流模式、3G 以下、低内存或双核设备一律按需加载：
 * 用户点「开启摄像头」时才下载，避免打开链接先花 37 MB 流量。
 */
export function shouldPreloadHandModel(
  userAgent: string,
  hints: NetworkHints,
  maxTouchPoints = 0,
): boolean {
  if (!hints.online || hints.saveData) return false
  if (isMobileDevice(userAgent, maxTouchPoints)) return false
  if (hints.effectiveType && hints.effectiveType !== '4g') return false
  if (typeof hints.deviceMemory === 'number' && hints.deviceMemory < 4) return false
  if (typeof hints.hardwareConcurrency === 'number' && hints.hardwareConcurrency <= 2) return false
  return true
}

/** 首次开启摄像头时的模型体积提示（模型 + wasm 合计约 37 MB） */
export const MODEL_DOWNLOAD_HINT =
  '首次开启摄像头需加载约 37 MB 手势模型（仅一次，之后会走浏览器缓存）。'
