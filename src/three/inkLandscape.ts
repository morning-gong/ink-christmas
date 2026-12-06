import * as THREE from 'three'
import pointData from './art/landscape-points.bin?inline'

// Two normalized (x, y, packed brush shape, packed pigment and direction) records for each existing tree vertex.
// Vite embeds the small binary, so the first gesture never waits for an image download.
const bytes = Uint8Array.from(atob(pointData.slice(pointData.indexOf(',') + 1)), c => c.charCodeAt(0))
const samples = new Uint16Array(bytes.buffer)

export function attachLandscapeTargets(geometry: THREE.BufferGeometry) {
  const count = geometry.getAttribute('position').count
  if (count * 8 > samples.length) throw new Error('山水目标坐标少于树粒子数量')
  const buffer = new THREE.InterleavedBuffer(samples.subarray(0, count * 8), 8)
  geometry.setAttribute('aScroll', new THREE.InterleavedBufferAttribute(buffer, 4, 0, true))
  geometry.setAttribute('aLake', new THREE.InterleavedBufferAttribute(buffer, 4, 4, true))
}
