/**
 * 屏幕常亮的小封装：摄像头识别期间申请 Wake Lock，平板挂机演示不被锁屏。
 * 不支持、权限被拒或电量低时静默退化为普通屏幕行为，不向上抛错。
 */
export class WakeLockGuard {
  private sentinel: WakeLockSentinel | null = null

  /** 申请屏幕常亮；已有锁、页面不可见或浏览器不支持时直接跳过 */
  async request(): Promise<void> {
    if (this.sentinel) return
    if (document.visibilityState !== 'visible') return
    const wakeLock = (navigator as Navigator & {
      wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinel> }
    }).wakeLock
    if (!wakeLock?.request) return
    try {
      const sentinel = await wakeLock.request('screen')
      this.sentinel = sentinel
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null
      })
    } catch {
      // 电量低、权限策略或浏览器不支持时静默退化为普通屏幕行为
      this.sentinel = null
    }
  }

  /** 页面切到后台时浏览器会自动释放 Wake Lock，这里只同步清掉引用，回来再申请 */
  forget(): void {
    this.sentinel = null
  }

  /** 主动释放；已经释放或被浏览器回收时无需处理 */
  release(): void {
    const sentinel = this.sentinel
    this.sentinel = null
    try {
      void sentinel?.release()
    } catch {
      // 已经释放或浏览器回收，无需处理
    }
  }
}
