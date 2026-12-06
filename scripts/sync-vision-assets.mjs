import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const source = resolve('node_modules/@mediapipe/tasks-vision/wasm')
const target = resolve('public/wasm')
const files = (await readdir(source, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && /^vision_wasm_.*\.(?:js|wasm)$/.test(entry.name))
if (!files.some(({ name }) => name.endsWith('.wasm')) || !files.some(({ name }) => name.endsWith('.js'))) {
  throw new Error('MediaPipe WASM assets not found; run npm ci first.')
}
await mkdir(target, { recursive: true })
for (const { name } of files) await copyFile(resolve(source, name), resolve(target, name))
if (process.argv.includes('--with-model')) {
  const url = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error('MediaPipe model download failed: ' + response.status)
  const model = Buffer.from(await response.arrayBuffer())
  if (model.length < 1000000) throw new Error('Unexpected MediaPipe model response.')
  await mkdir('public/models', { recursive: true })
  await writeFile('public/models/hand_landmarker.task', model)
}
