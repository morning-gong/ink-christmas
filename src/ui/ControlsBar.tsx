import type { Experience } from '../core/experience'
import type { UiState } from '../core/types'
import { QUALITY_LABEL, VIEW_LABEL } from './labels'

interface ControlsBarProps {
  ui: UiState
  guideOpen: boolean
  postcardOpen: boolean
  sceneReady: boolean
  sceneAvailable: boolean
  invoke: (action: (experience: Experience) => void) => void
  onOpenPostcard: () => void
  onOpenGuide: () => void
}

/** 顶部控制栏：摄像头开关、聚散、三视图、墨形、画质与全屏等全部场景控制 */
export default function ControlsBar({
  ui,
  guideOpen,
  postcardOpen,
  sceneReady,
  sceneAvailable,
  invoke,
  onOpenPostcard,
  onOpenGuide,
}: ControlsBarProps) {
  const qualityLabel = QUALITY_LABEL[ui.quality] ?? ui.quality

  return (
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
            aria-expanded={postcardOpen}
            aria-keyshortcuts="P"
            onClick={onOpenPostcard}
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
            onClick={onOpenGuide}
            title="打开手势和快捷键指南（快捷键 H）"
          >
            指南
          </button>
        </div>
      </div>
  )
}
