import { createRoot } from 'react-dom/client'
import App from './ui/App'
import ErrorBoundary from './ui/ErrorBoundary'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 挂载点')

createRoot(container).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
)
