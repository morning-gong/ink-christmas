import * as THREE from 'three'

export interface ViewPose {
  theta: number
  phi: number
  radius: number
}

export const VIEWS: ViewPose[] = [
  { theta: 0, phi: 1.32, radius: 8.4 }, // 正视图
  { theta: Math.PI / 2, phi: 1.3, radius: 8.4 }, // 侧视图
  { theta: 0.36, phi: 0.38, radius: 9.3 }, // 俯视图
]

const MIN_RADIUS = 4.2
const MAX_RADIUS = 12

/**
 * 球面轨道相机：同时保存当前值与目标值，每帧按指数缓动逼近目标，
 * 再把相机摆到以注视点为心的球面上。输入（拖拽 / 捏合 / 滚轮 / 手势）
 * 只改目标值，缓动与摆位都收在这里。
 */
export class CameraRig {
  private theta = 0.3
  private phi = 1.32
  private radius = 8.6
  private targetTheta = 0.3
  private targetPhi = 1.32
  private targetRadius = 8.6

  /** 当前（已缓动）方位角，供山水视差等效果读取 */
  get currentTheta(): number {
    return this.theta
  }

  get currentPhi(): number {
    return this.phi
  }

  get currentRadius(): number {
    return this.radius
  }

  orbit(deltaTheta: number, deltaPhi: number): void {
    this.targetTheta += deltaTheta
    this.targetPhi = THREE.MathUtils.clamp(this.targetPhi + deltaPhi, 0.22, 1.6)
  }

  setView(index: number): void {
    const view = VIEWS[index] ?? VIEWS[0]
    this.targetTheta = view.theta
    this.targetPhi = view.phi
    this.targetRadius = view.radius
  }

  reset(): void {
    this.targetTheta = 0.3
    this.targetPhi = 1.32
    this.targetRadius = 8.6
  }

  /** 按比例推拉目标半径，范围与滚轮 / 捏合一致（4.2–12） */
  zoomBy(ratio: number): void {
    if (!Number.isFinite(ratio) || ratio <= 0) return
    this.targetRadius = THREE.MathUtils.clamp(this.targetRadius * ratio, MIN_RADIUS, MAX_RADIUS)
  }

  /** 捏合推拉：两指距离变化率先夹到 0.85–1.15，避免跳变 */
  pinchBy(distanceRatio: number): void {
    this.zoomBy(1 / Math.max(0.85, Math.min(1.15, distanceRatio)))
  }

  /** 滚轮推拉：一格约 ±8% */
  wheelBy(deltaY: number): void {
    this.zoomBy(1 + Math.sign(deltaY) * 0.08)
  }

  /** 推进一帧缓动，并把相机摆到球面上看向注视点 */
  update(dt: number, camera: THREE.PerspectiveCamera, lookAt: THREE.Vector3): void {
    const k = 1 - Math.exp(-dt * 4.2)
    this.theta += (this.targetTheta - this.theta) * k
    this.phi += (this.targetPhi - this.phi) * k
    this.radius += (this.targetRadius - this.radius) * k

    const sinPhi = Math.sin(this.phi)
    camera.position.set(
      lookAt.x + this.radius * sinPhi * Math.sin(this.theta),
      lookAt.y + this.radius * Math.cos(this.phi),
      lookAt.z + this.radius * sinPhi * Math.cos(this.theta),
    )
    camera.lookAt(lookAt)
  }
}
