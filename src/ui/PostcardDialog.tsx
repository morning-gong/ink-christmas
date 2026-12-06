import { useEffect, useRef } from 'react'
import { COUPLETS, POSTCARD_HEIGHT, POSTCARD_WIDTH, coupletAt } from '../share/postcard'

interface PostcardDialogProps {
  open: boolean
  dataUrl: string
  filename: string
  couplet: number
  onClose: () => void
  onCycle: () => void
  onRecapture: () => void
}

export default function PostcardDialog({
  open,
  dataUrl,
  filename,
  couplet,
  onClose,
  onCycle,
  onRecapture,
}: PostcardDialogProps) {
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

  const current = coupletAt(couplet)
  const coupletLabel = `其${['一', '二', '三', '四'][couplet] ?? couplet + 1}`

  return (
    <div
      className="postcard-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className="postcard-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="postcard-title"
      >
        <header className="postcard-head">
          <div className="postcard-heading">
            <div className="postcard-kicker">落款成卷 · POSTCARD</div>
            <h2 id="postcard-title">题字落款</h2>
            <p className="postcard-couplet">
              {current.first} · {current.second}
              <span>{current.title}</span>
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="guide-close"
            onClick={onClose}
            aria-label="关闭明信片预览"
          >
            ×
          </button>
        </header>

        <figure className="postcard-figure">
          <img
            className="postcard-image"
            src={dataUrl}
            alt={`水墨圣诞明信片：${current.first}，${current.second}，${POSTCARD_WIDTH}乘${POSTCARD_HEIGHT}`}
            width={POSTCARD_WIDTH}
            height={POSTCARD_HEIGHT}
            decoding="async"
          />
          <figcaption>
            <span>
              {POSTCARD_WIDTH} × {POSTCARD_HEIGHT} · PNG
            </span>
            <span>
              {coupletLabel} / {COUPLETS.length} 题 · 本机合成
            </span>
          </figcaption>
        </figure>

        <footer className="postcard-actions">
          <button type="button" className="chip" onClick={onCycle} title="依次更换四副联语">
            换一题
          </button>
          <button type="button" className="chip" onClick={onRecapture} title="按当前视角与聚散状态重新取景">
            重取画面
          </button>
          <a className="chip primary postcard-save" href={dataUrl} download={filename}>
            存为 PNG
          </a>
          <button type="button" className="chip" onClick={onClose}>
            收卷
          </button>
        </footer>
      </section>
    </div>
  )
}
