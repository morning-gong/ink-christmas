import { isMobileDevice } from '../core/device'

export type Quality = 'high' | 'mid' | 'low'

export const PARTICLE_BUDGET: Record<Quality, number> = {
  // 散墨后每一颗粒子就是一笔，粒子数直接决定山水的分辨率：
  // 1.3 万笔摊在整幅上，只剩拳头大的墨团，塔檐与桥拱都会糊掉。
  high: 18000,
  mid: 12000,
  low: 7000,
}

/** 初始画质：移动端或核心数少的设备从低画质起步，桌面多核才给高画质 */
export function pickInitialQuality(): Quality {
  const cores = navigator.hardwareConcurrency || 4
  const mobile = isMobileDevice(navigator.userAgent, navigator.maxTouchPoints)
  if (mobile || cores <= 4) return 'low'
  if (cores <= 8) return 'mid'
  return 'high'
}
