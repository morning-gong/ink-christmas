import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  assetsInclude: ['**/landscape-points.bin'],
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5183,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 5184,
    strictPort: true,
  },
  build: {
    target: 'es2020',
    // 警告线按拆分后的实测体积设定：应用入口块约 497 kB、three 厂商块
    // 约 540 kB（three.js 本体不可再拆），上限取 550 kB——任何一块继续
    // 明显变大都会重新触发警告，而不是像以前那样调到 1400 把问题藏起来。
    chunkSizeWarningLimit: 550,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          // MediaPipe 只经动态 import 进入，单独成块并保持按需加载
          if (id.includes('@mediapipe/tasks-vision')) return 'vision'
          if (id.includes('/three/')) return 'three'
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/scheduler/')
          ) {
            return 'react'
          }
          return 'vendor'
        },
      },
    },
  },
})
