import * as THREE from 'three'
import { attachLandscapeTargets } from './inkLandscape'
import { isMobileDevice } from '../core/device'
import {
  DECOR_FRAGMENT,
  DECOR_VERTEX,
  GOLD_FRAGMENT,
  GOLD_VERTEX,
  GROUND_FRAGMENT,
  GROUND_VERTEX,
  INK_FRAGMENT,
  INK_VERTEX,
  MIST_FRAGMENT,
  MIST_VERTEX,
  MOUNTAIN_FRAGMENT,
  MOUNTAIN_VERTEX,
  SNOW_FRAGMENT,
  SNOW_VERTEX,
} from './glsl'
import { buildGold, buildInkTree } from './tree'
import { buildDecor, buildGifts } from './decor'
import { createPaperTexture } from './paper'

export type Quality = 'high' | 'mid' | 'low'

/** 墨形：树、姜饼人挂饰、雪花雨。龙卷风不改变墨形，只是把树卷起来 */
export type Form = 'tree' | 'ginger' | 'snow'

export interface SceneStatus {
  fps: number
  morph: number
  morphTarget: 0 | 1
  pending: boolean
  quality: Quality
  form: Form
  tornado: boolean
}

const FORM_VALUE: Record<Form, number> = { tree: 0, ginger: 1, snow: 2 }

const TREE_HEIGHT = 3.2
const TREE_RADIUS = 1.22

const PARTICLE_BUDGET: Record<Quality, number> = {
  // 散墨后每一颗粒子就是一笔，粒子数直接决定山水的分辨率：
  // 1.3 万笔摊在整幅上，只剩拳头大的墨团，塔檐与桥拱都会糊掉。
  high: 18000,
  mid: 12000,
  low: 7000,
}

const VIEWS = [
  { theta: 0, phi: 1.32, radius: 8.4 }, // 正视图
  { theta: Math.PI / 2, phi: 1.3, radius: 8.4 }, // 侧视图
  { theta: 0.36, phi: 0.38, radius: 9.3 }, // 俯视图
]

interface CameraState {
  theta: number
  phi: number
  radius: number
  targetTheta: number
  targetPhi: number
  targetRadius: number
}

export class InkScene {
  readonly renderer: THREE.WebGLRenderer

  private readonly host: HTMLElement
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.PerspectiveCamera
  private readonly clock = new THREE.Clock()
  private readonly lookAt = new THREE.Vector3(0, 1.6, 0)
  private readonly cameraState: CameraState = {
    theta: 0.3,
    phi: 1.32,
    radius: 8.6,
    targetTheta: 0.3,
    targetPhi: 1.32,
    targetRadius: 8.6,
  }

  private tree: THREE.Points | null = null
  private gold: THREE.Points | null = null
  private decor: THREE.Points | null = null
  private snow: THREE.Points | null = null
  private gifts: THREE.Group | null = null
  private ground: THREE.Mesh | null = null
  private mountains: THREE.Mesh | null = null
  private mist: THREE.Mesh | null = null
  private readonly environmentOpacity = { value: 1 }
  private landscapeTime = 0
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private backgroundTexture: THREE.Texture | null = null

  private inkUniforms: Record<string, THREE.IUniform> = {}
  private goldUniforms: Record<string, THREE.IUniform> = {}
  private decorUniforms: Record<string, THREE.IUniform> = {}

  private time = 0
  private morph = 0
  private morphTarget: 0 | 1 = 0
  private morphFrom = 0
  private morphStartedAt = 0
  private morphDuration = 1.6
  private form: Form = 'tree'
  private formFrom: Form = 'tree'
  private formTo: Form = 'tree'
  private formMix = 1
  private formStartedAt = 0
  private formDuration = 1.4
  private pendingForm: Form | null = null
  private tornado = 0
  private tornadoTarget = 0
  private snowFall = 0
  private quality: Quality = 'high'
  private autoQuality = true
  private pixelRatio = 1

  private rafId = 0
  private disposed = false
  private resizeObserver: ResizeObserver | null = null

  private fps = 60
  private fpsFrames = 0
  private fpsTime = 0
  private lowFpsSeconds = 0
  private lastStatusAt = 0
  private readonly pointers = new Map<number, { x: number; y: number }>()
  private lastPointer: { x: number; y: number } | null = null
  private pinchDistance = 0
  private dragging = false

  onStatus: ((status: SceneStatus) => void) | null = null
  /** 渲染上下文不可恢复时的回调，用于切换到静态水墨卷轴 */
  onFatal: ((message: string) => void) | null = null

  constructor(host: HTMLElement) {
    this.host = host

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`当前浏览器无法创建 WebGL 上下文。${detail}`, { cause: error })
    }

    this.renderer = renderer
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
    this.renderer.setPixelRatio(this.pixelRatio)
    this.renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight, false)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.setClearColor(0xf4efe4, 1)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.renderer.domElement.setAttribute('aria-hidden', 'true')
    host.appendChild(this.renderer.domElement)

    this.quality = this.pickInitialQuality()
    if (this.quality === 'low') {
      this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25)
      this.renderer.setPixelRatio(this.pixelRatio)
    }
    this.camera = new THREE.PerspectiveCamera(34, this.aspect(), 0.1, 200)

    this.buildEnvironment()
    this.buildTree()
    this.bindInput()
    this.bindResize()
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost)
    this.updateCamera(1)
  }

  /* ---------------------------------------------------------------- 构建 */

  private pickInitialQuality(): Quality {
    const cores = navigator.hardwareConcurrency || 4
    const mobile = isMobileDevice(navigator.userAgent, navigator.maxTouchPoints)
    if (mobile || cores <= 4) return 'low'
    if (cores <= 8) return 'mid'
    return 'high'
  }

  private buildEnvironment(): void {
    this.backgroundTexture = createPaperTexture(1024)
    this.scene.background = this.backgroundTexture

    const mountainGeometry = new THREE.PlaneGeometry(90, 36)
    const mountainMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnvironment: this.environmentOpacity,
        uInkSoft: { value: new THREE.Color('#6c665a') },
        uPaper: { value: new THREE.Color('#f4efe4') },
      },
      vertexShader: MOUNTAIN_VERTEX,
      fragmentShader: MOUNTAIN_FRAGMENT,
      transparent: true,
      depthWrite: false,
    })
    const mountains = new THREE.Mesh(mountainGeometry, mountainMaterial)
    mountains.position.set(0, 11, -22)
    mountains.renderOrder = -3
    this.scene.add(mountains)
    this.mountains = mountains

    const groundGeometry = new THREE.PlaneGeometry(70, 70)
    const groundMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnvironment: this.environmentOpacity,
        uInk: { value: new THREE.Color('#26231e') },
        uWarm: { value: new THREE.Color('#7a6a52') },
      },
      vertexShader: GROUND_VERTEX,
      fragmentShader: GROUND_FRAGMENT,
      transparent: true,
      depthWrite: false,
    })
    const ground = new THREE.Mesh(groundGeometry, groundMaterial)
    ground.rotation.x = -Math.PI / 2
    ground.position.y = 0.002
    ground.renderOrder = -2
    this.scene.add(ground)
    this.ground = ground

    this.buildMist()

    this.gifts = buildGifts()
    this.scene.add(this.gifts)

    this.buildSnow()
  }

  /** 树后的一层淡墨墨气：把树、山与纸面连成一幅湿墨画 */
  private buildMist(): void {
    const geometry = new THREE.PlaneGeometry(10.5, 7.6)
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnvironment: this.environmentOpacity,
        uInk: { value: new THREE.Color('#5b554a') },
        uWarm: { value: new THREE.Color('#8a7a63') },
      },
      vertexShader: MIST_VERTEX,
      fragmentShader: MIST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })
    const mist = new THREE.Mesh(geometry, material)
    mist.position.set(0, 2.15, -4.2)
    mist.renderOrder = -1
    this.scene.add(mist)
    this.mist = mist
  }

  private buildTree(): void {
    if (this.tree) {
      this.scene.remove(this.tree)
      this.tree.geometry.dispose()
      ;(this.tree.material as THREE.Material).dispose()
      this.tree = null
    }
    if (this.gold) {
      this.scene.remove(this.gold)
      this.gold.geometry.dispose()
      ;(this.gold.material as THREE.Material).dispose()
      this.gold = null
    }
    if (this.decor) {
      this.scene.remove(this.decor)
      this.decor.geometry.dispose()
      ;(this.decor.material as THREE.Material).dispose()
      this.decor = null
    }

    const count = PARTICLE_BUDGET[this.quality]
    const { geometry } = buildInkTree({
      count,
      height: TREE_HEIGHT,
      radius: TREE_RADIUS,
    })

    attachLandscapeTargets(geometry)
    this.inkUniforms = {
      uLandscapeTime: { value: this.landscapeTime },
      uLandscapeView: { value: new THREE.Vector3(0, 0, 1) },
      uTime: { value: this.time },
      uProgress: { value: this.morph },
      uProj: { value: this.projectionScale() },
      uSize: { value: 1.1 },
      // 树是一团墨：粒子越多，同一棵树就越黑。按 1.3 万笔的基准折算回去，
      // 加了粒子只为把山水画细，不该顺手把树也画重。
      uOpacity: { value: 0.9 * Math.min(1, 13000 / count) },
      uFormFrom: { value: FORM_VALUE[this.formFrom] },
      uFormTo: { value: FORM_VALUE[this.formTo] },
      uFormMix: { value: this.formMix },
      uSwirl: { value: this.tornado },
      uSnowFall: { value: this.snowFall },
      uInk: { value: new THREE.Color('#120f0b') },
      uWarm: { value: new THREE.Color('#6b563d') },
      uRed: { value: new THREE.Color('#a33b2e') },
      uGold: { value: new THREE.Color('#a9853c') },
      uPaper: { value: new THREE.Color('#f4eddd') },
      // 姜饼的烤色：偏暖的姜黄，比金珠更「饼干」一点
      uGinger: { value: new THREE.Color('#cf9433') },
    }

    const material = new THREE.ShaderMaterial({
      uniforms: this.inkUniforms,
      vertexShader: INK_VERTEX,
      fragmentShader: INK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    })

    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    points.renderOrder = 2
    this.scene.add(points)
    this.tree = points

    const goldBuild = buildGold(TREE_HEIGHT, TREE_RADIUS)
    this.goldUniforms = {
      uTime: { value: this.time },
      uProgress: { value: this.morph },
      uProj: { value: this.projectionScale() },
      uSize: { value: 1 },
      uOpacity: { value: 0.95 },
      uSwirl: { value: this.tornado },
      uGold: { value: new THREE.Color('#a9853c') },
      uGlow: { value: new THREE.Color('#e6c98f') },
    }
    const goldMaterial = new THREE.ShaderMaterial({
      uniforms: this.goldUniforms,
      vertexShader: GOLD_VERTEX,
      fragmentShader: GOLD_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    })
    const gold = new THREE.Points(goldBuild.geometry, goldMaterial)
    gold.frustumCulled = false
    gold.renderOrder = 3
    this.scene.add(gold)
    this.gold = gold

    const decorBuild = buildDecor(TREE_HEIGHT, TREE_RADIUS)
    this.decorUniforms = {
      uTime: { value: this.time },
      uProgress: { value: this.morph },
      uProj: { value: this.projectionScale() },
      uSize: { value: 1 },
      uOpacity: { value: 0.96 },
      uSwirl: { value: this.tornado },
      uInk: { value: new THREE.Color('#120f0b') },
      uRed: { value: new THREE.Color('#a33b2e') },
      uGold: { value: new THREE.Color('#a9853c') },
      uGlow: { value: new THREE.Color('#e6c98f') },
      uPaper: { value: new THREE.Color('#f4eddd') },
    }
    const decorMaterial = new THREE.ShaderMaterial({
      uniforms: this.decorUniforms,
      vertexShader: DECOR_VERTEX,
      fragmentShader: DECOR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    })
    const decor = new THREE.Points(decorBuild.geometry, decorMaterial)
    decor.frustumCulled = false
    decor.renderOrder = 4
    this.scene.add(decor)
    this.decor = decor
  }

  private buildSnow(): void {
    const count = 520
    const positions = new Float32Array(count * 3)
    const speeds = new Float32Array(count)
    const seeds = new Float32Array(count)
    const sizes = new Float32Array(count)

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 18
      positions[i * 3 + 1] = Math.random() * 9
      positions[i * 3 + 2] = -6 + Math.random() * 10
      speeds[i] = Math.random()
      seeds[i] = Math.random()
      sizes[i] = 0.018 + Math.random() * 0.03
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1))
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uProj: { value: this.projectionScale() },
        uSize: { value: 1 },
        uOpacity: { value: 0.55 },
        uAmount: { value: 0 },
        uSnow: { value: new THREE.Color('#5c5a55') },
      },
      vertexShader: SNOW_VERTEX,
      fragmentShader: SNOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
    })

    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    points.renderOrder = 5
    this.scene.add(points)
    this.snow = points
  }

  /* ---------------------------------------------------------------- 输入 */

  private bindInput(): void {
    const el = this.renderer.domElement

    el.addEventListener('pointerdown', this.handlePointerDown)
    el.addEventListener('pointermove', this.handlePointerMove)
    el.addEventListener('pointerup', this.handlePointerUp)
    el.addEventListener('pointercancel', this.handlePointerUp)
    el.addEventListener('pointerleave', this.handlePointerUp)
    el.addEventListener('wheel', this.handleWheel, { passive: false })
  }

  private handlePointerDown = (event: PointerEvent): void => {
    this.dragging = true
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    this.lastPointer = { x: event.clientX, y: event.clientY }
    this.pinchDistance = 0
    this.renderer.domElement.setPointerCapture?.(event.pointerId)
  }

  private handlePointerMove = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      if (this.pinchDistance > 0) {
        const ratio = distance / this.pinchDistance
        this.cameraState.targetRadius = THREE.MathUtils.clamp(
          this.cameraState.targetRadius / Math.max(0.85, Math.min(1.15, ratio)),
          4.2,
          12,
        )
      }
      this.pinchDistance = distance
      return
    }

    if (!this.dragging || !this.lastPointer) return
    const dx = event.clientX - this.lastPointer.x
    const dy = event.clientY - this.lastPointer.y
    this.lastPointer = { x: event.clientX, y: event.clientY }
    this.orbit(-dx * 0.006, -dy * 0.004)
  }

  private handlePointerUp = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId)
    if (this.pointers.size === 0) {
      this.dragging = false
      this.lastPointer = null
      this.pinchDistance = 0
    }
  }

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault()
    const factor = 1 + Math.sign(event.deltaY) * 0.08
    this.cameraState.targetRadius = THREE.MathUtils.clamp(this.cameraState.targetRadius * factor, 4.2, 12)
  }

  private handleContextLost = (event: Event): void => {
    event.preventDefault()
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    this.rafId = 0
    this.onFatal?.('WebGL 渲染上下文已丢失。当前设备可能显存不足，或浏览器强制回收了 GPU 资源。')
  }

  private bindResize(): void {
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.host)
    window.addEventListener('orientationchange', this.resize)
  }

  private resize = (): void => {
    if (this.disposed) return
    const width = this.host.clientWidth || window.innerWidth
    const height = this.host.clientHeight || window.innerHeight
    this.renderer.setSize(width, height, false)
    this.camera.aspect = this.aspect()
    this.camera.updateProjectionMatrix()
    this.updateProjectionUniforms()
  }

  private aspect(): number {
    const width = this.host.clientWidth || window.innerWidth
    const height = this.host.clientHeight || window.innerHeight
    return width / Math.max(1, height)
  }

  private projectionScale(): number {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    return size.y / (2 * Math.tan((this.camera.fov * Math.PI) / 360))
  }

  private updateProjectionUniforms(): void {
    const scale = this.projectionScale()
    if (this.inkUniforms.uProj) this.inkUniforms.uProj.value = scale
    if (this.goldUniforms.uProj) this.goldUniforms.uProj.value = scale
    if (this.decorUniforms.uProj) this.decorUniforms.uProj.value = scale
    const snowMaterial = this.snow?.material as THREE.ShaderMaterial | undefined
    if (snowMaterial?.uniforms.uProj) snowMaterial.uniforms.uProj.value = scale
  }

  /* ---------------------------------------------------------------- 相机 */

  orbit(deltaTheta: number, deltaPhi: number): void {
    this.cameraState.targetTheta += deltaTheta
    this.cameraState.targetPhi = THREE.MathUtils.clamp(this.cameraState.targetPhi + deltaPhi, 0.22, 1.6)
  }

  setView(index: number): void {
    const view = VIEWS[index] ?? VIEWS[0]
    this.cameraState.targetTheta = view.theta
    this.cameraState.targetPhi = view.phi
    this.cameraState.targetRadius = view.radius
  }

  resetCamera(): void {
    this.cameraState.targetTheta = 0.3
    this.cameraState.targetPhi = 1.32
    this.cameraState.targetRadius = 8.6
  }

  private updateCamera(dt: number): void {
    const k = 1 - Math.exp(-dt * 4.2)
    this.cameraState.theta += (this.cameraState.targetTheta - this.cameraState.theta) * k
    this.cameraState.phi += (this.cameraState.targetPhi - this.cameraState.phi) * k
    this.cameraState.radius += (this.cameraState.targetRadius - this.cameraState.radius) * k

    const { theta, phi, radius } = this.cameraState
    const sinPhi = Math.sin(phi)
    this.camera.position.set(
      this.lookAt.x + radius * sinPhi * Math.sin(theta),
      this.lookAt.y + radius * Math.cos(phi),
      this.lookAt.z + radius * sinPhi * Math.cos(theta),
    )
    this.camera.lookAt(this.lookAt)
  }

  /* ---------------------------------------------------------------- 状态 */

  setMorphTarget(value: 0 | 1): void {
    // 形态切换途中握拳：直接把已选墨形定下来再聚拢，避免 pendingForm 一直挂着，
    // 墨永远等不到「散开到 0.9」而卡在半空。
    if (value === 0 && this.pendingForm) {
      const next = this.pendingForm
      this.pendingForm = null
      this.beginForm(next)
      return
    }
    if (this.morphTarget === value) return
    this.morphFrom = this.morph
    this.morphTarget = value
    this.morphStartedAt = performance.now()
    // 散墨略慢、凝形略快，像墨在纸上散开和收拢的不同手感
    this.morphDuration = value === 1 ? 1.9 : 1.5
  }

  /**
   * 换一种墨形。永远是「先散墨、再凝形」：等墨真正散开后才切换目标点，
   * 粒子在一团墨烟里重新收拢成姜饼人或雪花，切口不会跳。
   */
  setForm(form: Form): void {
    if (this.disposed) return
    const settled = this.pendingForm === null && this.formTo === form && this.formMix >= 0.999 && this.morphTarget === 0
    if (settled) return
    this.pendingForm = form
    this.setMorphTarget(1)
  }

  /** 一指龙卷风：只卷树形，其他墨形先回到树 */
  setTornado(enabled: boolean): void {
    this.tornadoTarget = enabled ? 1 : 0
    if (enabled && (this.formTo !== 'tree' || this.pendingForm !== null)) this.setForm('tree')
  }

  getForm(): Form {
    return this.form
  }

  getMorphTarget(): 0 | 1 {
    return this.morphTarget
  }

  /** 是否正处于「先散墨、再换形」的过渡中 */
  hasPendingForm(): boolean {
    return this.pendingForm !== null
  }

  /** 捏合推拉：按比例缩放相机目标半径，范围与滚轮一致 */
  zoomBy(ratio: number): void {
    if (!Number.isFinite(ratio) || ratio <= 0) return
    this.cameraState.targetRadius = THREE.MathUtils.clamp(
      this.cameraState.targetRadius * ratio,
      4.2,
      12,
    )
  }

  isTornado(): boolean {
    return this.tornadoTarget === 1
  }

  /** 墨已经散开，这一刻把目标点从旧墨形换成新墨形，并开始凝形 */
  private beginForm(next: Form): void {
    this.formFrom = this.formTo
    this.formTo = next
    this.form = next
    this.formMix = 0
    this.formStartedAt = performance.now()
    this.formDuration = next === 'tree' ? 1.1 : 1.5
    this.setMorphTarget(0)
  }

  /** 重置时直接回到凝好的树形，不再走一遍散墨 */
  resetForm(): void {
    this.pendingForm = null
    this.form = 'tree'
    this.formFrom = 'tree'
    this.formTo = 'tree'
    this.formMix = 1
    this.tornado = 0
    this.tornadoTarget = 0
    this.snowFall = 0
    this.setMorphTarget(0)
  }

  getMorph(): number {
    return this.morph
  }

  isAssembled(): boolean {
    return this.morphTarget === 0
  }

  setQuality(quality: Quality): void {
    if (this.quality === quality) return
    this.quality = quality
    this.autoQuality = false
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1.25 : 2)
    this.renderer.setPixelRatio(this.pixelRatio)
    this.buildTree()
    this.updateProjectionUniforms()
  }

  getQuality(): Quality {
    return this.quality
  }

  setAutoQuality(enabled: boolean): void {
    this.autoQuality = enabled
  }

  resizeNow(): void {
    this.resize()
  }

  /**
   * 以指定像素尺寸重新取景并渲染一帧，复制到 2D Canvas 后立刻还原。
   *
   * 不开启 preserveDrawingBuffer：在同一个任务里 render 后立刻 drawImage，
   * 绘制缓冲区尚未被合成器清空，因此可以安全读出。临时改尺寸会同步触发
   * ResizeObserver，但还原也发生在同一任务内，观察者只会看到最终尺寸。
   */
  captureFrame(width: number, height: number): HTMLCanvasElement {
    if (this.disposed) throw new Error('三维场景已释放，无法取景')

    const output = document.createElement('canvas')
    output.width = width
    output.height = height
    const ctx = output.getContext('2d')
    if (!ctx) throw new Error('无法创建 2D 画布，无法取景')

    const previousSize = this.renderer.getSize(new THREE.Vector2())
    const previousRatio = this.renderer.getPixelRatio()

    try {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(width, height, false)
      this.camera.aspect = width / height
      this.camera.updateProjectionMatrix()
      this.updateProjectionUniforms()
      this.renderer.render(this.scene, this.camera)
      ctx.drawImage(this.renderer.domElement, 0, 0, width, height)
    } finally {
      this.renderer.setPixelRatio(previousRatio)
      this.renderer.setSize(previousSize.x, previousSize.y, false)
      this.camera.aspect = this.aspect()
      this.camera.updateProjectionMatrix()
      this.updateProjectionUniforms()
      this.renderer.render(this.scene, this.camera)
    }

    return output
  }

  /* ---------------------------------------------------------------- 循环 */

  start(): void {
    if (this.rafId !== 0) return
    this.clock.start()
    const tick = (): void => {
      if (this.disposed) return
      this.rafId = requestAnimationFrame(tick)
      this.frame()
    }
    this.rafId = requestAnimationFrame(tick)
  }

  private frame(): void {
    const rawDt = this.clock.getDelta()
    const dt = Math.min(rawDt, 0.05)
    this.time += dt

    // 聚散按真实时间推进：即使帧率很低，动画也不会被拖成慢动作
    const elapsed = (performance.now() - this.morphStartedAt) / 1000
    const progress = Math.min(1, Math.max(0, elapsed / this.morphDuration))
    const eased = 1 - Math.pow(1 - progress, 3)
    this.morph = this.morphFrom + (this.morphTarget - this.morphFrom) * eased
    if (progress >= 1) this.morph = this.morphTarget

    // 墨散开后，换形才真正开始
    if (this.pendingForm && this.morph >= 0.9) {
      const next = this.pendingForm
      this.pendingForm = null
      this.beginForm(next)
    }

    if (this.formMix < 1) {
      const t = Math.min(1, (performance.now() - this.formStartedAt) / 1000 / this.formDuration)
      this.formMix = 1 - Math.pow(1 - t, 3)
      if (t >= 1) {
        this.formMix = 1
        this.formFrom = this.formTo
      }
    }

    // 视角与形态的缓动按真实时间推进：低帧率下不会变成“慢动作”
    const smoothing = Math.min(1, rawDt * 2.4)
    this.tornado += (this.tornadoTarget - this.tornado) * smoothing
    // 等雪花凝住之后才放开下落，观感是“凝成雪花 → 下雪”
    const snowTarget = this.formTo === 'snow' && this.formMix > 0.5 && this.morph < 0.55 ? 1 : 0
    this.snowFall += (snowTarget - this.snowFall) * Math.min(1, rawDt * 1.8)

    const fromTree = this.formFrom === 'tree' ? 1 : 0
    const toTree = this.formTo === 'tree' ? 1 : 0
    const treeWeight = fromTree + (toTree - fromTree) * this.formMix

    if (this.inkUniforms.uTime) this.inkUniforms.uTime.value = this.time
    if (this.inkUniforms.uProgress) this.inkUniforms.uProgress.value = this.morph
    if (this.inkUniforms.uFormFrom) this.inkUniforms.uFormFrom.value = FORM_VALUE[this.formFrom]
    if (this.inkUniforms.uFormTo) this.inkUniforms.uFormTo.value = FORM_VALUE[this.formTo]
    if (this.inkUniforms.uFormMix) this.inkUniforms.uFormMix.value = this.formMix
    if (this.inkUniforms.uSwirl) this.inkUniforms.uSwirl.value = this.tornado
    if (this.inkUniforms.uSnowFall) this.inkUniforms.uSnowFall.value = this.snowFall
    if (this.goldUniforms.uTime) this.goldUniforms.uTime.value = this.time
    if (this.goldUniforms.uProgress) this.goldUniforms.uProgress.value = this.morph
    if (this.goldUniforms.uSwirl) this.goldUniforms.uSwirl.value = this.tornado
    // 树化成别的墨形时，枝头的金、朱果、灯串一起淡出，不留一树挂饰悬在空里
    if (this.goldUniforms.uOpacity) this.goldUniforms.uOpacity.value = 0.95 * treeWeight * (1 - this.morph)
    if (this.decorUniforms.uTime) this.decorUniforms.uTime.value = this.time
    if (this.decorUniforms.uProgress) this.decorUniforms.uProgress.value = this.morph
    if (this.decorUniforms.uSwirl) this.decorUniforms.uSwirl.value = this.tornado
    if (this.decorUniforms.uOpacity) this.decorUniforms.uOpacity.value = 0.96 * treeWeight * (1 - this.morph)

    const snowMaterial = this.snow?.material as THREE.ShaderMaterial | undefined
    if (snowMaterial?.uniforms.uTime) snowMaterial.uniforms.uTime.value = this.time
    if (snowMaterial?.uniforms.uAmount) snowMaterial.uniforms.uAmount.value = this.snowFall

    const mountainMaterial = this.mountains?.material as THREE.ShaderMaterial | undefined
    if (mountainMaterial?.uniforms.uTime) mountainMaterial.uniforms.uTime.value = this.time
    const groundMaterial = this.ground?.material as THREE.ShaderMaterial | undefined
    if (groundMaterial?.uniforms.uTime) groundMaterial.uniforms.uTime.value = this.time
    const mistMaterial = this.mist?.material as THREE.ShaderMaterial | undefined
    if (mistMaterial?.uniforms.uTime) mistMaterial.uniforms.uTime.value = this.time

    const remaining = 1 - THREE.MathUtils.smoothstep(this.morph, 0.1, 0.96)
    this.environmentOpacity.value = remaining
    // 前景雪点属于圣诞树那一层：墨散成山水之后，纸面上不该还浮着一层与画无关的灰点
    if (snowMaterial?.uniforms.uOpacity) {
      const snowForm = this.formTo === 'snow' ? this.snowFall : 0
      snowMaterial.uniforms.uOpacity.value = 0.55 * Math.max(remaining, snowForm)
    }
    if (this.ground) this.ground.visible = remaining > 0
    if (this.mountains) this.mountains.visible = remaining > 0
    if (this.mist) this.mist.visible = remaining > 0
    if (this.gifts) {
      this.gifts.visible = remaining > 0
      for (const gift of this.gifts.children) gift.scale.setScalar(remaining)
    }
    if (this.morph === 0) this.landscapeTime = 0
    else if (!this.reducedMotion.matches) this.landscapeTime += Math.min(rawDt, 0.35)
    this.inkUniforms.uLandscapeTime.value = this.landscapeTime
    this.inkUniforms.uLandscapeView.value.set(
      Math.sin(this.cameraState.theta) * 0.16,
      Math.cos(this.cameraState.phi) * 0.11,
      8.6 / this.cameraState.radius,
    )
    this.updateCamera(dt)
    this.renderer.render(this.scene, this.camera)

    this.measure(rawDt)
  }

  private measure(dt: number): void {
    this.fpsFrames++
    this.fpsTime += dt
    if (this.fpsTime < 0.5) return

    const instant = this.fpsFrames / this.fpsTime
    this.fps = this.fps === 0 ? instant : this.fps * 0.6 + instant * 0.4
    this.fpsFrames = 0
    this.fpsTime = 0

    if (this.autoQuality && this.time > 3) {
      // 只在明显卡顿（22fps 以下且持续 3 秒）时降级。普通核显 26–45fps 属于正常区间，
      // 不应因为短暂掉帧就把满树粒子换成中画质，否则静止画面会突然变稀。
      if (this.fps < 22) this.lowFpsSeconds += 0.5
      else this.lowFpsSeconds = Math.max(0, this.lowFpsSeconds - 0.25)

      if (this.lowFpsSeconds >= 3) {
        this.lowFpsSeconds = 0
        if (this.quality === 'high') {
          this.quality = 'mid'
          this.buildTree()
          this.updateProjectionUniforms()
        } else if (this.quality === 'mid') {
          this.quality = 'low'
          this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25)
          this.renderer.setPixelRatio(this.pixelRatio)
          this.buildTree()
          this.updateProjectionUniforms()
        } else if (this.pixelRatio > 1.1) {
          this.pixelRatio = 1
          this.renderer.setPixelRatio(1)
        }
      }
    }

    const now = performance.now()
    if (now - this.lastStatusAt > 400) {
      this.lastStatusAt = now
      this.onStatus?.({
        fps: Math.round(this.fps),
        morph: this.morph,
        morphTarget: this.morphTarget,
        pending: this.pendingForm !== null,
        quality: this.quality,
        form: this.formTo,
        tornado: this.tornadoTarget === 1,
      })
    }
  }

  /* ---------------------------------------------------------------- 释放 */

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    this.rafId = 0

    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.handlePointerDown)
    el.removeEventListener('pointermove', this.handlePointerMove)
    el.removeEventListener('pointerup', this.handlePointerUp)
    el.removeEventListener('pointercancel', this.handlePointerUp)
    el.removeEventListener('pointerleave', this.handlePointerUp)
    el.removeEventListener('wheel', this.handleWheel)
    el.removeEventListener('webglcontextlost', this.handleContextLost)
    window.removeEventListener('orientationchange', this.resize)
    this.resizeObserver?.disconnect()
    this.resizeObserver = null

    for (const object of [this.tree, this.gold, this.decor, this.snow]) {
      if (!object) continue
      this.scene.remove(object)
      object.geometry.dispose()
      ;(object.material as THREE.Material).dispose()
    }
    if (this.gifts) {
      this.scene.remove(this.gifts)
      this.gifts.traverse((child) => {
        const mesh = child as THREE.Mesh & { material?: THREE.Material | THREE.Material[] }
        mesh.geometry?.dispose()
        if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose())
        else mesh.material?.dispose()
      })
      this.gifts = null
    }
    for (const mesh of [this.ground, this.mountains, this.mist]) {
      if (!mesh) continue
      this.scene.remove(mesh)
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    }
    this.mist = null

    this.backgroundTexture?.dispose()
    this.backgroundTexture = null
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    el.remove()
  }
}

export { TREE_HEIGHT, TREE_RADIUS, VIEWS }
