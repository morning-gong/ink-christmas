import { useCallback, useEffect, useRef, useState } from 'react'
import { Experience } from '../core/experience'
import { INITIAL_UI, type UiState } from '../core/types'
import { COUPLETS, postcardFilename } from '../share/postcard'
import GuideDialog from './GuideDialog'
import InkFallback from './InkFallback'
import PostcardDialog from './PostcardDialog'

const VIEW_LABEL = ['正视图', '侧视图', '俯视图']
const FORM_LABEL: Record<string, string> = { tree: '树形', ginger: '姜饼人', snow: '雪花雨' }
const QUALITY_LABEL: Record<string, string> = { high: '高', mid: '中', low: '低' }

const CAMERA_LABEL: Record<UiState['camera'], string> = {
  idle: '未开启',
  requesting: '启动中',
  live: '识别中',
  off: '已关闭',
  error: '不可用',
}

const HINTS: Array<{ glyph: string; gesture: string; action: string; optional?: boolean }> = [
  { glyph: '掌', gesture: '张掌', action: '散墨' },
  { glyph: '拳', gesture: '握拳', action: '凝形' },
  { glyph: '滑', gesture: '滑掌', action: '视角', optional: true },
  { glyph: '捏', gesture: '捏合', action: '远近', optional: true },
  { glyph: '一', gesture: '一指', action: '龙卷风', optional: true },
  { glyph: '二', gesture: '二指', action: '姜饼人', optional: true },
  { glyph: '三', gesture: '三指', action: '雪花雨', optional: true },
]

interface PostcardPreview {
  dataUrl: string
  filename: string
  couplet: number
}

function canvasToPng(canvas: HTMLCanvasElement): string | null {
  try {
    return canvas.toDataURL('image/png')
  } catch (error) {
    console.error('[ink-christmas] postcard encode failed', error)
    return null
  }
}

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const experienceRef = useRef<Experience | null>(null)
  const [ui, setUi] = useState<UiState>(INITIAL_UI)
  const [guideOpen, setGuideOpen] = useState(false)
  const [postcard, setPostcard] = useState<PostcardPreview | null>(null)

  const patch = useCallback((next: Partial<UiState>) => {
    setUi((previous) => ({ ...previous, ...next }))
  }, [])

  // 始终从 ref 取最新实例，避免闭包捕获到尚未挂载的 Experience
  const invoke = useCallback((action: (experience: Experience) => void) => {
    const experience = experienceRef.current
    if (experience) action(experience)
  }, [])
  const closeGuide = useCallback(() => setGuideOpen(false), [])
  const closePostcard = useCallback(() => setPostcard(null), [])

  const openPostcard = useCallback(() => {
    const experience = experienceRef.current
    if (!experience) return
    const canvas = experience.capturePostcard(0)
    if (!canvas) return
    const dataUrl = canvasToPng(canvas)
    if (!dataUrl) return
    setPostcard({ dataUrl, filename: postcardFilename(new Date()), couplet: 0 })
  }, [])

  const cyclePostcard = useCallback(() => {
    if (!postcard) return
    const next = (postcard.couplet + 1) % COUPLETS.length
    const canvas = experienceRef.current?.renderPostcard(next)
    const dataUrl = canvas ? canvasToPng(canvas) : null
    if (!dataUrl) return
    setPostcard({ ...postcard, couplet: next, dataUrl, filename: postcardFilename(new Date()) })
  }, [postcard])

  const recapturePostcard = useCallback(() => {
    if (!postcard) return
    const canvas = experienceRef.current?.capturePostcard(postcard.couplet)
    const dataUrl = canvas ? canvasToPng(canvas) : null
    if (!dataUrl) return
    setPostcard({ ...postcard, dataUrl, filename: postcardFilename(new Date()) })
  }, [postcard])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let experience: Experience | null = null
    try {
      experience = new Experience({
        host,
        video: videoRef.current,
        overlay: overlayRef.current,
        onPatch: patch,
      })
      experienceRef.current = experience
      experience.start()
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : '三维渲染器初始化失败，原因未知。'
      console.error('[ink-christmas] scene init failed', error)
      setUi((previous) => ({ ...previous, ready: true, sceneError: message }))
    }

    return () => {
      experience?.dispose()
      experienceRef.current = null
    }
  }, [patch])

  // 指南 / 明信片打开时暂停空闲墨戏，别在用户读说明时自己动起来
  useEffect(() => {
    experienceRef.current?.setIdlePaused(guideOpen || postcard !== null)
  }, [guideOpen, postcard])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return

      if (event.key === 'Escape' && guideOpen) {
        event.preventDefault()
        setGuideOpen(false)
        return
      }

      // 明信片对话框自己处理 Esc 与焦点，主界面不再响应其他快捷键
      if (postcard) return

      if (event.key.toLowerCase() === 'h' || event.key === '?') {
        event.preventDefault()
        setGuideOpen((open) => !open)
        return
      }

      if (guideOpen) return
      if (ui.sceneError) return

      const experience = experienceRef.current
      if (!experience) return

      switch (event.key.toLowerCase()) {
        case '1':
          experience.setView(0)
          break
        case '2':
          experience.setView(1)
          break
        case '3':
          experience.setView(2)
          break
        case 't':
          experience.toggleForm('tornado')
          break
        case 's':
          experience.toggleForm('ginger')
          break
        case 'n':
          experience.toggleForm('snow')
          break
        case '0':
          experience.returnToTree()
          break
        case ' ':
          event.preventDefault()
          experience.toggleMorph()
          break
        case 'r':
          experience.toggleRotate()
          break
        case 'g':
          experience.toggleGestures()
          break
        case 'c':
          void experience.toggleCamera()
          break
        case 'f':
          void experience.toggleFullscreen()
          break
        case 'p':
          openPostcard()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [guideOpen, postcard, ui.sceneError, openPostcard])

  const sceneAvailable = ui.sceneError === null
  const sceneReady = ui.ready && sceneAvailable
  const viewLabel = VIEW_LABEL[ui.view] ?? '自由视角'
  const qualityLabel = QUALITY_LABEL[ui.quality] ?? ui.quality
  const holdPercent = Math.round(ui.holdProgress * 100)
  const poseGlyph = ui.gesture === 'unknown' ? '待' : ui.gestureLabel.slice(0, 1)

  return (
    <div
      className={`stage ${ui.fullscreen ? 'immersive' : ''}`}
      data-scene={sceneAvailable ? 'webgl' : 'fallback'}
      data-morph={ui.morph.toFixed(3)}
      data-dispersed={ui.morph > 0.96 ? '1' : '0'}
      data-morph-target={ui.morphTarget}
      data-camera={ui.camera}
      data-morph-pending={ui.pending ? '1' : '0'}
      data-quality={ui.quality}
      data-form={ui.form}
      data-tornado={ui.tornado ? '1' : '0'}
      data-demo={ui.demo ? 'on' : 'off'}
      data-demo-enabled={ui.demoEnabled ? '1' : '0'}
      data-model-ready={ui.modelReady ? '1' : '0'}
      data-in-app={ui.inAppBrowser ?? 'none'}
    >
      <div
        className="canvas-host"
        ref={hostRef}
        role="img"
        aria-label="三维水墨圣诞树：粒子聚成松树，远山、宣纸与淡金星辰环绕"
      />
      {ui.sceneError && <InkFallback reason={ui.sceneError} onRetry={() => window.location.reload()} />}

      <div className="grain" aria-hidden />
      <div className="vignette" aria-hidden />

      <header className="masthead">
        <h1 className="title">墨境·圣诞</h1>
        <div className="rule" aria-hidden />
        <div className="subtitle">INK CHRISTMAS</div>
        <div className="poem">一念成形，一念成烟。</div>
        <div className={`demo-note ${ui.demo ? 'on' : ''}`} aria-live="polite">
          墨戏 · 空闲演示
        </div>
      </header>

      <div className="controls" role="toolbar" aria-label="场景控制">
        <button
          type="button"
          className={`chip camera-toggle ${ui.camera === 'live' ? 'on' : ''}`}
          onClick={() => invoke((experience) => void experience.toggleCamera())}
          disabled={!sceneReady || ui.camera === 'requesting'}
          aria-busy={ui.camera === 'requesting'}
          title="使用 MediaPipe 识别手势；需要摄像头权限（快捷键 C）"
        >
          {ui.camera === 'live' ? '关闭摄像头' : ui.camera === 'requesting' ? '启动中…' : '开启摄像头'}
        </button>
        <div className="control-group">
          <button
            type="button"
            className="chip primary"
            onClick={() => invoke((experience) => experience.toggleMorph())}
            disabled={!sceneReady}
            title="让墨迹散开，或重新聚成当前墨形（空格）"
          >
            {ui.morphTarget === 1 ? '凝形' : '散墨'}
          </button>
        </div>

        <div className="control-group view-group" role="group" aria-label="三视图">
          {VIEW_LABEL.map((label, index) => (
            <button
              key={label}
              type="button"
              className={`chip view ${ui.view === index ? 'on' : ''}`}
              aria-pressed={ui.view === index}
              data-view={index}
              onClick={() => invoke((experience) => experience.setView(index))}
              disabled={!sceneReady}
              title={`切换${label}（快捷键 ${index + 1}）`}
            >
              {label.replace('视图', '视')}
            </button>
          ))}
        </div>

        <div className="control-group form-group" role="group" aria-label="墨形">
          <button
            type="button"
            className={`chip form ${ui.tornado ? 'on' : ''}`}
            aria-pressed={ui.tornado}
            data-form="tornado"
            onClick={() => invoke((experience) => experience.toggleForm('tornado'))}
            disabled={!sceneReady}
            title="墨树卷成龙卷风，枝头挂饰一起转（手势：伸一指，快捷键 T）"
          >
            龙卷风
          </button>
          <button
            type="button"
            className={`chip form ${ui.form === 'ginger' ? 'on' : ''}`}
            aria-pressed={ui.form === 'ginger'}
            data-form="ginger"
            onClick={() => invoke((experience) => experience.toggleForm('ginger'))}
            disabled={!sceneReady}
            title="散墨凝成姜饼人挂饰（手势：伸二指，快捷键 S）"
          >
            姜饼人
          </button>
          <button
            type="button"
            className={`chip form ${ui.form === 'snow' ? 'on' : ''}`}
            aria-pressed={ui.form === 'snow'}
            data-form="snow"
            onClick={() => invoke((experience) => experience.toggleForm('snow'))}
            disabled={!sceneReady}
            title="散墨凝成雪花并下雪，替掉整棵树（手势：伸三指，快捷键 N）"
          >
            雪花雨
          </button>
        </div>

        <div className="control-group">
          <button
            type="button"
            className={`chip ${ui.rotateMode ? 'on' : ''}`}
            aria-pressed={ui.rotateMode}
            onClick={() => invoke((experience) => experience.toggleRotate())}
            disabled={!sceneReady}
            title="开启后，手掌移动才控制视角（快捷键 R）"
          >
            旋转模式
          </button>
          <button
            type="button"
            className={`chip ${ui.gestureEnabled ? 'on' : ''}`}
            aria-pressed={ui.gestureEnabled}
            onClick={() => invoke((experience) => experience.toggleGestures())}
            disabled={!sceneReady}
            title="临时忽略手势输入（快捷键 G）"
          >
            手势 {ui.gestureEnabled ? '开' : '关'}
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => invoke((experience) => experience.cycleQuality())}
            disabled={!sceneReady}
            title="循环切换画质；低帧率时也会自动降级"
          >
            画质 {qualityLabel}
          </button>
        </div>

        <div className="control-group">
          <button
            type="button"
            className="chip"
            onClick={() => invoke((experience) => experience.reset())}
            disabled={!sceneReady}
            title="回到默认聚形与正视视角"
          >
            重置
          </button>
          <button
            type="button"
            className={`chip ${ui.demoEnabled ? 'on' : ''}`}
            aria-pressed={ui.demoEnabled}
            onClick={() => invoke((experience) => experience.toggleDemo())}
            disabled={!sceneReady}
            title="空闲约 30 秒后自动演示聚散与三种墨形；任何操作立即停止"
          >
            墨戏 {ui.demoEnabled ? '开' : '关'}
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => invoke((experience) => void experience.toggleFullscreen())}
            disabled={!sceneAvailable}
            title="全屏沉浸（快捷键 F）"
          >
            {ui.fullscreen ? '退出全屏' : '全屏'}
          </button>
          <button
            type="button"
            className="chip"
            aria-haspopup="dialog"
            aria-expanded={postcard !== null}
            aria-keyshortcuts="P"
            onClick={openPostcard}
            disabled={!sceneReady}
            title="把当前画面题字落款，存为水墨明信片（快捷键 P）"
          >
            存卷
          </button>
          <button
            type="button"
            className="chip guide-toggle"
            aria-haspopup="dialog"
            aria-expanded={guideOpen}
            onClick={() => setGuideOpen(true)}
            title="打开手势和快捷键指南（快捷键 H）"
          >
            指南
          </button>
        </div>
      </div>

      <footer className="hints" aria-label="手势速查">
        {HINTS.map((hint) => (
          <span key={hint.glyph} className={`hint ${hint.optional ? 'optional' : ''}`}>
            <span className="hint-glyph" aria-hidden>
              {hint.glyph}
            </span>
            <span>
              <b>{hint.gesture}</b> · {hint.action}
            </span>
          </span>
        ))}
        <button type="button" className="hint-more" onClick={() => setGuideOpen(true)}>
          全部手势
        </button>
      </footer>

      <aside
        className={`camera-card ${ui.previewHidden ? 'collapsed' : ''} ${ui.camera === 'error' ? 'has-error' : ''}`}
        aria-label="摄像头手势预览"
      >
        <div className="camera-head">
          <span className={`live-dot ${ui.camera}`} aria-hidden />
          <span className="camera-name">手势镜</span>
          <span className="camera-state">{CAMERA_LABEL[ui.camera]}</span>
        </div>

        <div className="frame">
          <video ref={videoRef} autoPlay playsInline muted />
          <canvas ref={overlayRef} className="landmarks" hidden={!(ui.debug && ui.camera === 'live')} />
          {ui.camera !== 'live' && (
            <div className="fallback">
              {ui.camera === 'requesting' ? (
                <>正在启动摄像头与模型…</>
              ) : ui.camera === 'error' ? (
                <>摄像头不可用</>
              ) : (
                <>摄像头未开启</>
              )}
              <br />
              <span>
                {ui.camera === 'requesting'
                  ? (ui.cameraStatus ?? '首次开启需加载约 37 MB 模型')
                  : ui.camera === 'error'
                    ? '鼠标 / 触屏仍可操作'
                    : ui.modelReady
                      ? '鼠标 / 触屏仍可操作'
                      : '首次开启将加载约 37 MB 模型'}
              </span>
            </div>
          )}
          {ui.camera === 'live' && ui.gesture !== 'unknown' && (
            <div className="gesture-badge">{ui.gestureLabel}</div>
          )}
          {ui.camera === 'live' && ui.actionLabel && (
            <div className="action-flash" key={ui.actionAt} role="status">
              {ui.actionLabel}
            </div>
          )}
        </div>

        <div className="status">
          <div className="gesture-meter">
            <div
              className={`gesture-dial ${ui.camera === 'live' ? 'live' : ''}`}
              role="progressbar"
              aria-label="手势保持进度"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={ui.camera === 'live' ? holdPercent : 0}
            >
              <svg viewBox="0 0 44 44" aria-hidden>
                <circle className="dial-track" cx="22" cy="22" r="18" pathLength={100} />
                <circle
                  className="dial-ink"
                  cx="22"
                  cy="22"
                  r="18"
                  pathLength={100}
                  strokeDasharray={`${ui.camera === 'live' ? holdPercent : 0} 100`}
                />
              </svg>
              <span className="dial-glyph" aria-hidden>
                {poseGlyph}
              </span>
            </div>
            <div className="gesture-meter-copy">
              <span className="gesture-meter-label" aria-live="polite">
                {ui.gestureLabel}
              </span>
              <span className="gesture-meter-action">
                {ui.camera === 'live'
                  ? ui.actionLabel ?? `保持 ${holdPercent}%`
                  : CAMERA_LABEL[ui.camera]}
              </span>
            </div>
          </div>
          <div className="row">
            <span>模式</span>
            <span>
              {ui.rotateMode ? '旋转' : '聚散'} · {ui.tornado ? '龙卷风' : (FORM_LABEL[ui.form] ?? '树形')} · {viewLabel}
            </span>
          </div>
          <div className="row">
            <span>帧率</span>
            <span>
              {ui.fps} fps · 画质{qualityLabel}
            </span>
          </div>
          {ui.cameraError && (
            <p className="camera-error" title={ui.cameraError}>
              {ui.cameraError}
            </p>
          )}
          {ui.inAppBrowser && (
            <p className="in-app-tip">
              {ui.inAppBrowser}内可能无法调用摄像头 · 请用系统浏览器打开
            </p>
          )}
        </div>

        <div className="mini">
          <button
            type="button"
            onClick={() => invoke((experience) => experience.toggleDebug())}
            disabled={ui.camera !== 'live'}
            title="在手部预览上叠加 21 个关键点"
          >
            {ui.debug ? '隐藏骨骼' : '显示骨骼'}
          </button>
          <button type="button" onClick={() => invoke((experience) => experience.togglePreview())}>
            {ui.previewHidden ? '展开' : '收起'}
          </button>
        </div>
      </aside>

      <button
        type="button"
        className="seal"
        onClick={openPostcard}
        disabled={!sceneReady}
        aria-haspopup="dialog"
        aria-expanded={postcard !== null}
        aria-keyshortcuts="P"
        aria-label="题字落款，生成水墨明信片"
        title="落款 · 存为水墨明信片（P）"
      >
        <span>墨</span>
      </button>

      <div className={`loading ${ui.ready ? 'hidden' : ''}`} aria-live="polite">
        <div className="inner">
          <div className="ink-drop" />
          <div className="label">研墨中</div>
        </div>
      </div>

      {ui.toast && (
        <div className="toast" role="status">
          {ui.toast}
        </div>
      )}

      <GuideDialog open={guideOpen} onClose={closeGuide} />
      {postcard && (
        <PostcardDialog
          open
          dataUrl={postcard.dataUrl}
          filename={postcard.filename}
          couplet={postcard.couplet}
          onClose={closePostcard}
          onCycle={cyclePostcard}
          onRecapture={recapturePostcard}
        />
      )}
    </div>
  )
}
