// Chamber geometry, static Physics2D walls, coordinate clamping, and Camera2D shake.

import { PHYSICS_CONSTANTS } from '../domain/constants'
import type { ChamberBounds } from './types'

const TOP_HUD_MARGIN_PX = 88
const BOTTOM_DOCK_MARGIN_PX = 108
const SIDE_MARGIN_PX = 18
const WALL_THICKNESS_PX = 48

export function computeChamberBounds(screenWidth: number, screenHeight: number): ChamberBounds {
  const safeW = Math.max(240, screenWidth || 390)
  const safeH = Math.max(420, screenHeight || 844)
  const width = safeW - SIDE_MARGIN_PX * 2
  const height = safeH - TOP_HUD_MARGIN_PX - BOTTOM_DOCK_MARGIN_PX

  const centerOffsetY = (BOTTOM_DOCK_MARGIN_PX - TOP_HUD_MARGIN_PX) * 0.5
  const halfW = width * 0.5
  const halfH = height * 0.5

  return {
    left: -halfW,
    right: halfW,
    bottom: centerOffsetY - halfH,
    top: centerOffsetY + halfH,
    width,
    height,
    wallThickness: WALL_THICKNESS_PX,
  }
}

export function createChamberWalls(scene: Scene2D, bounds: ChamberBounds): Node2D[] {
  const t = bounds.wallThickness
  const halfT = t * 0.5
  const centerY = (bounds.top + bounds.bottom) * 0.5
  const centerX = (bounds.left + bounds.right) * 0.5

  const specs: Array<{ pos: [number, number]; box: [number, number] }> = [
    { pos: [centerX, bounds.bottom - halfT], box: [bounds.width * 0.5 + t, halfT] },
    { pos: [centerX, bounds.top + halfT], box: [bounds.width * 0.5 + t, halfT] },
    { pos: [bounds.left - halfT, centerY], box: [halfT, bounds.height * 0.5 + t] },
    { pos: [bounds.right + halfT, centerY], box: [halfT, bounds.height * 0.5 + t] },
  ]

  const walls: Node2D[] = []
  for (const spec of specs) {
    // Shape2D must always be attached strictly before Physics2D.
    const wall = new Node2D()
    wall.position = spec.pos
    wall
      .aspect(Shape2D, { box: spec.box })
      .aspect(Physics2D, {
        motion: 'static',
        bounce: 0.72,
        friction: 0.12,
      })
    walls.push(wall)
  }

  const frame = Path2D.roundRect([bounds.width, bounds.height], 24, {
    position: [centerX, centerY],
    stroke: { width: 2, units: 'px', color: '#38BDF888' },
  })
  frame.z = 1

  scene.add(...walls, frame)
  return walls
}

export function clampBodyToChamber(node: Node2D, radius: number, bounds: ChamberBounds): void {
  const phys = node.get(Physics2D)
  if (!phys) return

  const pos = node.position
  const vel = phys.velocity

  const minX = bounds.left + radius + 1
  const maxX = bounds.right - radius - 1
  const minY = bounds.bottom + radius + 1
  const maxY = bounds.top - radius - 1

  let clampedX = pos.x
  let clampedY = pos.y
  let vx = vel.x
  let vy = vel.y
  let changed = false

  if (clampedX < minX) {
    clampedX = minX
    if (vx < 0) vx = -vx * 0.65
    changed = true
  } else if (clampedX > maxX) {
    clampedX = maxX
    if (vx > 0) vx = -vx * 0.65
    changed = true
  }

  if (clampedY < minY) {
    clampedY = minY
    if (vy < 0) vy = -vy * 0.65
    changed = true
  } else if (clampedY > maxY) {
    clampedY = maxY
    if (vy > 0) vy = -vy * 0.65
    changed = true
  }

  // Clamp velocity to V_MAX to protect sub-stepping solver on extreme impacts.
  const speedSq = vx * vx + vy * vy
  const maxSpeed = PHYSICS_CONSTANTS.V_MAX
  if (speedSq > maxSpeed * maxSpeed) {
    const scale = maxSpeed / Math.sqrt(speedSq)
    vx *= scale
    vy *= scale
    phys.velocity = [vx, vy]
  }

  if (changed) {
    node.position = [clampedX, clampedY]
    phys.velocity = [vx, vy]
    phys.awake = true
  }
}

export class CameraShakeController {
  private remainingSec = 0
  private durationSec = 0.28
  private intensityPx = 0
  private phase = 0
  private readonly baseY: number

  constructor(baseY = 0) {
    this.baseY = baseY
  }

  trigger(intensityPx = 10, durationSec = 0.28): void {
    this.intensityPx = Math.max(this.intensityPx, intensityPx)
    this.durationSec = Math.max(0.05, durationSec)
    this.remainingSec = this.durationSec
  }

  isActive(): boolean {
    return this.remainingSec > 0
  }

  update(camera: Camera2D, dt: number): void {
    if (this.remainingSec <= 0) {
      camera.position = [0, this.baseY]
      camera.rotation = 0
      this.intensityPx = 0
      return
    }

    this.remainingSec = Math.max(0, this.remainingSec - dt)
    this.phase += dt * 75
    const t = this.remainingSec / this.durationSec
    const amp = this.intensityPx * t * t

    const ox = Math.sin(this.phase * 1.37) * amp
    const oy = Math.cos(this.phase * 1.91) * amp
    const rot = Math.sin(this.phase * 2.3) * (amp * 0.08)

    camera.position = [ox, this.baseY + oy]
    camera.rotation = rot
  }
}
