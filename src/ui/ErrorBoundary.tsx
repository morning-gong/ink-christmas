import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/**
 * 最外层保险：即使某个渲染分支抛错，也用同一套纸墨语言给出可恢复页面。
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ink-christmas] render failed', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children

    return (
      <div className="app-crash">
        <div className="app-crash-inner">
          <span className="fallback-kicker">研墨中断 · RECOVERABLE ERROR</span>
          <h1>墨迹未干，纸已收卷</h1>
          <p>{this.state.error.message || '页面遇到未预期的错误。'}</p>
          <button type="button" className="chip primary" onClick={() => window.location.reload()}>
            重新展卷
          </button>
        </div>
      </div>
    )
  }
}
