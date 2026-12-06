import { useEffect, useRef } from 'react'

interface GuideDialogProps {
  open: boolean
  onClose: () => void
}

const GESTURES = [
  {
    glyph: '掌',
    name: '张开五指',
    action: '散墨',
    detail:
      '五指自然张开、掌心面向镜头，停约 0.26 秒；完全张开时必定触发散墨，指尖略微弯曲、手掌略侧对镜头也能识别。树形、龙卷风、姜饼人、雪花雨以及换形途中都有效。',
  },
  {
    glyph: '拳',
    name: '握拳',
    action: '凝形',
    detail:
      '四指回收成拳，停约 0.26 秒：散开的墨重新聚成当前界面高亮的墨形；正处在「先散墨、再凝形」的换形途中时，会立刻收拢到已经选中的那个墨形。',
  },
  {
    glyph: '捏',
    name: '拇指食指捏合',
    action: '推拉远近',
    detail:
      '拇指与食指尖捏在一起，其余三指收拢，前后移动手掌即可推近或拉远镜头；捏合期间不会误触散墨或切视角。',
  },
  {
    glyph: '滑',
    name: '手掌滑动',
    action: '观形',
    detail:
      '手掌快速左右滑动切换正视 / 侧视，向上滑俯视、向下滑回正视；一次滑完稍停，再滑下一次。开启旋转模式后改为连续环转。',
  },
  {
    glyph: '一',
    name: '伸出一指',
    action: '龙卷风',
    detail: '只伸出食指，停约 0.26 秒：整棵墨树与枝头挂饰卷成一道竖着的漩涡，再伸一指（或按 0）收回树形。',
  },
  {
    glyph: '二',
    name: '伸出二指',
    action: '姜饼人',
    detail: '食指与中指并伸，停约 0.26 秒：墨迹先散开，再凝成姜饼人挂饰吊在树梢上轻轻摆荡，白霜与糖针撒了一身。',
  },
  {
    glyph: '三',
    name: '伸出三指',
    action: '雪花雨',
    detail: '食指、中指、无名指并伸，停约 0.26 秒：整棵树化成八十四片六角雪花，凝住后开始纷纷落下。',
  },
]

export default function GuideDialog({ open, onClose }: GuideDialogProps) {
  const dialogRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return

      const focusable = [
        ...dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ]
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      previousFocus.current?.focus()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="guide-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className="guide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
      >
        <header className="guide-head">
          <div>
            <div className="guide-kicker">隔空运墨 · GESTURE GUIDE</div>
            <h2 id="guide-title">手势与操作</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="guide-close"
            onClick={onClose}
            aria-label="关闭操作指南"
          >
            ×
          </button>
        </header>

        <div className="guide-body">
          <section className="guide-section" aria-labelledby="guide-gesture-title">
            <div className="guide-section-head">
              <h3 id="guide-gesture-title">摄像头手势</h3>
              <span>掌心正对镜头 · 距镜头 40–90 cm · 保持约 0.26 秒</span>
            </div>
            <div className="gesture-list">
              {GESTURES.map((gesture) => (
                <div className="gesture-row" key={gesture.glyph}>
                  <span className="gesture-glyph" aria-hidden>
                    {gesture.glyph}
                  </span>
                  <div className="gesture-copy">
                    <div className="gesture-name">
                      {gesture.name}
                      <i>→</i>
                      <b>{gesture.action}</b>
                    </div>
                    <p>{gesture.detail}</p>
                  </div>
                </div>
              ))}
            </div>
            <p className="guide-note">
              手势需保持约 0.26 秒，两次动作之间约 0.42 秒冷却；单帧抖动、偶发识别失败都不会打断保持进度。
              张掌与握拳在任何墨形下都有效：完全张开的手优先触发散墨，半开的手走宽容兜底；握拳总能把墨聚回当前墨形。
              镜头卡上的表盘显示保持进度，动作生效时会浮出「散墨 / 凝形」等提示。
              摄像头只在 localhost / HTTPS 页面可用，视频帧不会离开本机。
            </p>
          </section>

          <section className="guide-section" aria-labelledby="guide-fallback-title">
            <div className="guide-section-head">
              <h3 id="guide-fallback-title">不用摄像头也可以</h3>
              <span>完整的降级路径</span>
            </div>
            <dl className="shortcut-list">
              <div>
                <dt>拖拽画面</dt>
                <dd>环转视角</dd>
              </div>
              <div>
                <dt>滚轮 / 双指捏合</dt>
                <dd>推拉远近</dd>
              </div>
              <div>
                <dt>
                  <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>
                </dt>
                <dd>正 / 侧 / 俯视</dd>
              </div>
              <div>
                <dt>
                  <kbd>T</kbd> <kbd>S</kbd> <kbd>N</kbd> <kbd>0</kbd>
                </dt>
                <dd>龙卷风 / 姜饼人 / 雪花雨 / 归树</dd>
              </div>
              <div>
                <dt>
                  <kbd>Space</kbd>
                </dt>
                <dd>散墨 / 凝形</dd>
              </div>
              <div>
                <dt>
                  <kbd>R</kbd> <kbd>G</kbd> <kbd>C</kbd> <kbd>F</kbd>
                </dt>
                <dd>旋转 / 手势 / 摄像头 / 全屏</dd>
              </div>
              <div>
                <dt>
                  <kbd>H</kbd>
                </dt>
                <dd>打开本指南</dd>
              </div>
              <div>
                <dt>
                  <kbd>P</kbd>
                </dt>
                <dd>题字落款</dd>
              </div>
            </dl>
            <p className="guide-note">
              没有 WebGL、摄像头或模型时，页面会逐级降级：静态水墨画卷、鼠标操控、本地模型加载失败时再尝试 CDN；
              低帧率时自动降低粒子数量与渲染分辨率。
            </p>
          </section>

          <section className="guide-section" aria-labelledby="guide-postcard-title">
            <div className="guide-section-head">
              <h3 id="guide-postcard-title">落款成卷</h3>
              <span>本机合成 · 1800 × 1200 PNG</span>
            </div>
            <p className="guide-note">
              点左下朱印，或按 <kbd>P</kbd>
              ，把当前视角与聚散状态，连同一副联语、当日日期和朱印裱成水墨明信片。
              「换一题」切换四副联语，「重取画面」按当前镜头重新取景，「存为 PNG」下载到本机。
            </p>
            <p className="guide-note">
              纸纹、题字与印章都由浏览器 Canvas 现场生成，不需要联网；生成的画面同样不会离开本机。
            </p>
          </section>

          <section className="guide-section" aria-labelledby="guide-demo-title">
            <div className="guide-section-head">
              <h3 id="guide-demo-title">墨戏 · 空闲演示</h3>
              <span>约 30 秒无操作自动开始</span>
            </div>
            <p className="guide-note">
              长时间没有操作时，页面会自己演示一巡「散墨 → 归树 → 姜饼人 → 雪花雨 → 龙卷风」，
              每步约 7.5 秒；任意指针、键盘、滚轮或手势输入都会立刻停止，并把墨聚回当前墨形。
            </p>
            <p className="guide-note">
              摄像头识别中、页面切到后台、打开本指南或明信片时都不会启动；控制栏的「墨戏 开 / 关」可随时停用。
              系统开启「减少动态效果」时默认关闭。
            </p>
          </section>

          <section className="guide-section privacy" aria-labelledby="guide-privacy-title">
            <div className="guide-section-head">
              <h3 id="guide-privacy-title">隐私</h3>
            </div>
            <p>
              摄像头视频仅在本机浏览器内交给 MediaPipe WASM 推理，用于计算 21 个手部关键点；
              视频帧与关键点不会上传服务器。所有水墨、宣纸与山峦纹理均由代码程序化生成，
              明信片也在本机 Canvas 合成。
            </p>
          </section>
        </div>

        <footer className="guide-foot">
          <span>墨境 · 圣诞</span>
          <button type="button" className="chip" onClick={onClose}>
            收卷
          </button>
        </footer>
      </section>
    </div>
  )
}
