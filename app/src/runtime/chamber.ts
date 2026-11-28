// Chamber geometry, static Physics2D walls, coordinate clamping, Camera2D shake, and HitStop.

import { PHYSICS_CONSTANTS } from '../domain/constants'
import type { ChamberBounds } from './types'

const TOP_HUD_MARGIN_PX = 104
const BOTTOM_DOCK_MARGIN_PX = 132
const SIDE_MARGIN_PX = 16
const WALL_THICKNESS_PX = 48

// Extra inner padding so Text2D name labels (below the orb) and glow sprites stay inside the blue frame.
const INNER_BOTTOM_PAD_PX = 16
const INNER_TOP_PAD_PX = 4
const INNER_SIDE_PAD_PX = 4

export function clampElementRadius(radius: number): number {
  return Math.max(16, Math.min(34, radius))
}

export function computeChamberBounds(screenWidth: number, screenHeight: number): ChamberBounds {
  const safeW = Math.max(280, screenWidth || 390)
  const safeH = Math.max(480, screenHeight || 844)
  const width = safeW - SIDE_MARGIN_PX * 2
  const height = safeH - TOP_HUD_MARGIN_PX - BOTTOM_DOCK_MARGIN_PX

  // In Y-up world coordinates, a larger bottom dock shifts the chamber center upward (+Y).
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
    innerBottomPad: INNER_BOTTOM_PAD_PX,
    innerSidePad: INNER_SIDE_PAD_PX,
    innerTopPad: INNER_TOP_PAD_PX,
  }
}

export function createChamberWalls(scene: Scene2D, bounds: ChamberBounds): Node2D[] {
  const centerY = (bounds.top + bounds.bottom) * 0.5
  const centerX = (bounds.left + bounds.right) * 0.5

  const innerBottom = bounds.bottom + bounds.innerBottomPad
  const innerTop = bounds.top - bounds.innerTopPad
  const innerLeft = bounds.left + bounds.innerSidePad
  const innerRight = bounds.right - bounds.innerSidePad

  // Counter-clockwise closed chain with flip: true puts the solid normal pointing inward.
  // Shape2D must always be attached strictly before Physics2D.
  const perimeter = new Node2D()
  perimeter.name = 'chamber_perimeter'
  perimeter
    .aspect(Shape2D, {
      chain: [
        [innerLeft, innerBottom],
        [innerRight, innerBottom],
        [innerRight, innerTop],
        [innerLeft, innerTop],
      ],
      loop: true,
      flip: true,
    })
    .aspect(Physics2D, {
      motion: 'static',
      bounce: 0.72,
      friction: 0.12,
    })

  const frame = Path2D.roundRect([bounds.width, bounds.height], 24, {
    position: [centerX, centerY],
    stroke: { width: 2, units: 'px', color: '#38BDF888' },
  })
  frame.z = 1

  scene.add(perimeter, frame)
  return [perimeter]
}

export function clampPointToChamber(
  x: number,
  y: number,
  radius: number,
  bounds: ChamberBounds,
): [number, number] {
  const minX = bounds.left + bounds.innerSidePad + radius + 1
  const maxX = bounds.right - bounds.innerSidePad - radius - 1
  const minY = bounds.bottom + bounds.innerBottomPad + radius + 1
  const maxY = bounds.top - bounds.innerTopPad - radius - 1
  return [
    Math.max(minX, Math.min(maxX, x)),
    Math.max(minY, Math.min(maxY, y)),
  ]
}

export function clampBodyToChamber(node: Node2D, radius: number, bounds: ChamberBounds): void {
  const phys = node.get(Physics2D)
  if (!phys) return

  const pos = node.position
  const vel = phys.velocity

  const minX = bounds.left + bounds.innerSidePad + radius + 1
  const maxX = bounds.right - bounds.innerSidePad - radius - 1
  const minY = bounds.bottom + bounds.innerBottomPad + radius + 1
  const maxY = bounds.top - bounds.innerTopPad - radius - 1

  let clampedX = pos.x
  let clampedY = pos.y
  let vx = vel.x
  let vy = vel.y
  let changed = false

  if (clampedX < minX) {
    const pen = minX - clampedX
    clampedX = minX
    vx = Math.max(Math.abs(vx) * 0.72, 140 + pen * 24)
    changed = true
  } else if (clampedX > maxX) {
    const pen = clampedX - maxX
    clampedX = maxX
    vx = -Math.max(Math.abs(vx) * 0.72, 140 + pen * 24)
    changed = true
  }

  if (clampedY < minY) {
    const pen = minY - clampedY
    clampedY = minY
    vy = Math.max(Math.abs(vy) * 0.72, 140 + pen * 24)
    changed = true
  } else if (clampedY > maxY) {
    const pen = clampedY - maxY
    clampedY = maxY
    vy = -Math.max(Math.abs(vy) * 0.72, 140 + pen * 24)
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

export class HitStopController {
  private endAtMs = 0
  private active = false

  trigger(durationMs = PHYSICS_CONSTANTS.HIT_STOP_MS): void {
    const now = Date.now()
    this.endAtMs = Math.max(this.endAtMs, now + durationMs)
    if (!this.active) {
      this.active = true
      Time.scale = 0.05
    }
  }

  update(): boolean {
    if (!this.active) return false
    if (Date.now() >= this.endAtMs) {
      this.active = false
      Time.scale = 1
      return false
    }
    return true
  }

  reset(): void {
    if (this.active) {
      this.active = false
      Time.scale = 1
    }
    this.endAtMs = 0
  }
}
