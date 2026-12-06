import type { RefObject } from 'react'
import type { UiState } from '../core/types'
import { CAMERA_LABEL, FORM_LABEL } from './labels'

interface CameraCardProps {
  ui: UiState
  videoRef: RefObject<HTMLVideoElement | null>
  overlayRef: RefObject<HTMLCanvasElement | null>
  viewLabel: string
  qualityLabel: string
  onToggleDebug: () => void
  onTogglePreview: () => void
}

/** 摄像头卡片：手势镜预览、保持进度表盘与当前模式 / 帧率状态 */
export default function CameraCard({
  ui,
  videoRef,
  overlayRef,
  viewLabel,
  qualityLabel,
  onToggleDebug,
  onTogglePreview,
}: CameraCardProps) {
  const holdPercent = Math.round(ui.holdProgress * 100)
  const poseGlyph = ui.gesture === 'unknown' ? '待' : ui.gestureLabel.slice(0, 1)

  return (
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
            onClick={onToggleDebug}
            disabled={ui.camera !== 'live'}
            title="在手部预览上叠加 21 个关键点"
          >
            {ui.debug ? '隐藏骨骼' : '显示骨骼'}
          </button>
          <button type="button" onClick={onTogglePreview}>
            {ui.previewHidden ? '展开' : '收起'}
          </button>
        </div>
      </aside>
  )
}
