import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Experience } from '../core/experience'
import { INITIAL_UI, type UiState } from '../core/types'
import CameraCard from './CameraCard'
import ControlsBar from './ControlsBar'
import InkFallback from './InkFallback'
import { QUALITY_LABEL, VIEW_LABEL } from './labels'
import { useKeyboardShortcuts } from './useKeyboardShortcuts'

// 指南与明信片对话框只在打开时才挂载，对应代码块也随之按需加载
const GuideDialog = lazy(() => import('./GuideDialog'))
const PostcardDialog = lazy(() => import('./PostcardDialog'))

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

  const openPostcard = useCallback(async () => {
    const experience = experienceRef.current
    if (!experience) return
    const canvas = await experience.capturePostcard(0)
    if (!canvas) return
    const dataUrl = canvasToPng(canvas)
    if (!dataUrl) return
    const { postcardFilename } = await import('../share/postcard')
    setPostcard({ dataUrl, filename: postcardFilename(new Date()), couplet: 0 })
  }, [])

  const cyclePostcard = useCallback(async () => {
    if (!postcard) return
    const { COUPLETS, postcardFilename } = await import('../share/postcard')
    const next = (postcard.couplet + 1) % COUPLETS.length
    const canvas = await experienceRef.current?.renderPostcard(next)
    const dataUrl = canvas ? canvasToPng(canvas) : null
    if (!dataUrl) return
    setPostcard({ ...postcard, couplet: next, dataUrl, filename: postcardFilename(new Date()) })
  }, [postcard])

  const recapturePostcard = useCallback(async () => {
    if (!postcard) return
    const canvas = await experienceRef.current?.capturePostcard(postcard.couplet)
    const dataUrl = canvas ? canvasToPng(canvas) : null
    if (!dataUrl) return
    const { postcardFilename } = await import('../share/postcard')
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

  const toggleGuide = useCallback(() => {
    setGuideOpen((open) => !open)
  }, [])

  useKeyboardShortcuts({
    guideOpen,
    postcardOpen: postcard !== null,
    sceneError: ui.sceneError !== null,
    experienceRef,
    onCloseGuide: closeGuide,
    onToggleGuide: toggleGuide,
    openPostcard,
  })

  const sceneAvailable = ui.sceneError === null
  const sceneReady = ui.ready && sceneAvailable
  const viewLabel = VIEW_LABEL[ui.view] ?? '自由视角'
  const qualityLabel = QUALITY_LABEL[ui.quality] ?? ui.quality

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

      <ControlsBar
        ui={ui}
        guideOpen={guideOpen}
        postcardOpen={postcard !== null}
        sceneReady={sceneReady}
        sceneAvailable={sceneAvailable}
        invoke={invoke}
        onOpenPostcard={openPostcard}
        onOpenGuide={() => setGuideOpen(true)}
      />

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

      <CameraCard
        ui={ui}
        videoRef={videoRef}
        overlayRef={overlayRef}
        viewLabel={viewLabel}
        qualityLabel={qualityLabel}
        onToggleDebug={() => invoke((experience) => experience.toggleDebug())}
        onTogglePreview={() => invoke((experience) => experience.togglePreview())}
      />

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

      {guideOpen && (
        <Suspense fallback={null}>
          <GuideDialog open onClose={closeGuide} />
        </Suspense>
      )}
      {postcard && (
        <Suspense fallback={null}>
          <PostcardDialog
            open
            dataUrl={postcard.dataUrl}
            filename={postcard.filename}
            couplet={postcard.couplet}
            onClose={closePostcard}
            onCycle={cyclePostcard}
            onRecapture={recapturePostcard}
          />
        </Suspense>
      )}
    </div>
  )
}
