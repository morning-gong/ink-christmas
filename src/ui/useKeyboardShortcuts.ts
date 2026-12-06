import { useEffect, type RefObject } from 'react'
import type { Experience } from '../core/experience'

interface KeyboardShortcutOptions {
  guideOpen: boolean
  postcardOpen: boolean
  sceneError: boolean
  experienceRef: RefObject<Experience | null>
  onCloseGuide: () => void
  onToggleGuide: () => void
  openPostcard: () => void
}

/**
 * 主界面快捷键：H 开关指南，1/2/3 切视图，T/S/N 换墨形，空格聚散，
 * R 旋转模式，G 手势开关，C 摄像头，F 全屏，P 存明信片。
 * 指南打开时只处理 Esc / H；明信片打开时全部交给对话框自己处理。
 */
export function useKeyboardShortcuts({
  guideOpen,
  postcardOpen,
  sceneError,
  experienceRef,
  onCloseGuide,
  onToggleGuide,
  openPostcard,
}: KeyboardShortcutOptions): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return

      if (event.key === 'Escape' && guideOpen) {
        event.preventDefault()
        onCloseGuide()
        return
      }

      // 明信片对话框自己处理 Esc 与焦点，主界面不再响应其他快捷键
      if (postcardOpen) return

      if (event.key.toLowerCase() === 'h' || event.key === '?') {
        event.preventDefault()
        onToggleGuide()
        return
      }

      if (guideOpen) return
      if (sceneError) return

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
          void openPostcard()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [guideOpen, postcardOpen, sceneError, openPostcard, onCloseGuide, onToggleGuide, experienceRef])
}
