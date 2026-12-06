/**
 * 空闲墨戏：无操作一段时间后自动轮播聚散与三种墨形。
 *
 * 这里只放纯数据与判定，方便逻辑测试；真正执行由 Experience 负责。
 * 摄像头开启、页面隐藏、对话框打开或用户关闭墨戏时都不启动；
 * 任何指针 / 键盘 / 滚轮 / 手势输入都会让 Experience 立即停止墨戏。
 */

export const IDLE_DEMO_AFTER_MS = 30_000
export const IDLE_DEMO_STEP_MS = 7_500

export type DemoStep =
  | { kind: 'morph'; value: 0 | 1 }
  | { kind: 'form'; form: 'tree' | 'ginger' | 'snow' }
  | { kind: 'tornado'; on: boolean }

/** 一巡七个动作：先散后聚，再依次看姜饼人、雪花雨、龙卷风，最后归树 */
export const DEMO_STEPS: DemoStep[] = [
  { kind: 'morph', value: 1 },
  { kind: 'form', form: 'tree' },
  { kind: 'form', form: 'ginger' },
  { kind: 'form', form: 'snow' },
  { kind: 'form', form: 'tree' },
  { kind: 'tornado', on: true },
  { kind: 'tornado', on: false },
]

export function demoStepAt(index: number): DemoStep {
  const safe = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0
  return DEMO_STEPS[safe % DEMO_STEPS.length]
}

export interface DemoGuard {
  /** 页面是否可见 */
  visible: boolean
  /** 摄像头是否正在识别：识别时交给真实手势，不抢戏 */
  cameraLive: boolean
  /** 指南 / 明信片等对话框打开时暂停 */
  paused: boolean
  /** 用户是否允许空闲墨戏 */
  demoEnabled: boolean
}

export function shouldStartDemo(now: number, lastActivityAt: number, guard: DemoGuard): boolean {
  if (!guard.demoEnabled || !guard.visible || guard.cameraLive || guard.paused) return false
  return now - lastActivityAt >= IDLE_DEMO_AFTER_MS
}
