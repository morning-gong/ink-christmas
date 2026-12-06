import * as THREE from 'three'

/**
 * 程序化宣纸纹理：米白底 + 极淡的晕染 + 纸纤维 + 细颗粒。
 * 用 Canvas 生成一次，作为场景背景，避免额外网络请求。
 */
export function createPaperTexture(size = 1024): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布，无法生成宣纸纹理')

  const base = ctx.createLinearGradient(0, 0, size, size)
  base.addColorStop(0, '#fbf8f0')
  base.addColorStop(0.5, '#f7f2e8')
  base.addColorStop(1, '#f2ecdd')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)

  // 大块水渍
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * size
    const y = Math.random() * size
    const r = 40 + Math.random() * 220
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r)
    const warm = Math.random() > 0.5
    grad.addColorStop(0, warm ? 'rgba(156, 132, 94, 0.045)' : 'rgba(120, 118, 108, 0.035)')
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // 纸纤维
  ctx.lineWidth = 1
  for (let i = 0; i < 1500; i++) {
    const x = Math.random() * size
    const y = Math.random() * size
    const len = 4 + Math.random() * 26
    const ang = Math.random() * Math.PI * 2
    ctx.strokeStyle = `rgba(94, 80, 56, ${0.015 + Math.random() * 0.03})`
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }

  // 细颗粒
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * size
    const y = Math.random() * size
    ctx.fillStyle = `rgba(76, 64, 44, ${0.02 + Math.random() * 0.05})`
    ctx.fillRect(x, y, 1, 1)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.needsUpdate = true
  return texture
}
