// Chamber geometry, static Physics2D walls, coordinate clamping, Camera2D shake, and HitStop.

import { PHYSICS_CONSTANTS } from '../domain/constants'
import { TE_LAYOUT, TE_THEME } from './theme'
import type { ChamberBounds } from './types'

const DEFAULT_TOP_HUD_MARGIN_PX = 204
const DEFAULT_BOTTOM_DOCK_MARGIN_PX = 160
const SIDE_MARGIN_PX = TE_LAYOUT.hudSideInset
const WALL_THICKNESS_PX = 120
const MIN_CHAMBER_HEIGHT_PX = 220

// Extra inner padding so Text2D name labels (below the orb) and glow sprites stay inside the chamber frame.
const INNER_BOTTOM_PAD_PX = 24
const INNER_TOP_PAD_PX = 6
const INNER_SIDE_PAD_PX = 6

export function clampElementRadius(radius: number): number {
  return Math.max(16, Math.min(34, radius))
}

export function computeChamberBounds(
  screenWidth: number,
  screenHeight: number,
  topMarginPx: number = DEFAULT_TOP_HUD_MARGIN_PX,
  bottomMarginPx: number = DEFAULT_BOTTOM_DOCK_MARGIN_PX,
): ChamberBounds {
  const safeW = Math.max(280, screenWidth || 390)
  const safeH = Math.max(480, screenHeight || 844)
  const safeTop = Math.max(120, Math.min(safeH - 180, topMarginPx))
  const safeBottom = Math.max(110, Math.min(safeH - safeTop - MIN_CHAMBER_HEIGHT_PX, bottomMarginPx))
  const width = safeW - SIDE_MARGIN_PX * 2
  const height = Math.max(MIN_CHAMBER_HEIGHT_PX, safeH - safeTop - safeBottom)

  // In Y-up world coordinates, a larger top HUD shifts the chamber center downward (-Y).
  const centerOffsetY = (safeBottom - safeTop) * 0.5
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

export function applyChamberBounds(target: ChamberBounds, next: ChamberBounds): boolean {
  const changed =
    Math.abs(target.left - next.left) >= 1 ||
    Math.abs(target.right - next.right) >= 1 ||
    Math.abs(target.bottom - next.bottom) >= 1 ||
    Math.abs(target.top - next.top) >= 1 ||
    Math.abs(target.width - next.width) >= 1 ||
    Math.abs(target.height - next.height) >= 1
  if (!changed) return false
  target.left = next.left
  target.right = next.right
  target.bottom = next.bottom
  target.top = next.top
  target.width = next.width
  target.height = next.height
  target.wallThickness = next.wallThickness
  target.innerBottomPad = next.innerBottomPad
  target.innerSidePad = next.innerSidePad
  target.innerTopPad = next.innerTopPad
  return true
}

export function createChamberWalls(scene: Scene2D, bounds: ChamberBounds): Node2D[] {
  const t = bounds.wallThickness
  const halfT = t * 0.5
  const centerY = (bounds.top + bounds.bottom) * 0.5
  const centerX = (bounds.left + bounds.right) * 0.5

  const innerBottom = bounds.bottom + bounds.innerBottomPad
  const innerTop = bounds.top - bounds.innerTopPad
  const innerLeft = bounds.left + bounds.innerSidePad
  const innerRight = bounds.right - bounds.innerSidePad
  const innerW = innerRight - innerLeft
  const innerH = innerTop - innerBottom

  // Thick 120px solid Sprite walls using auto-measured Shape2D({}) per official LeCodes physics2d.md pattern.
  const wallSpecs: Array<{ pos: [number, number]; size: [number, number]; name: string }> = [
    { name: 'wall_bottom', pos: [centerX, innerBottom - halfT], size: [innerW + t * 2, t] },
    { name: 'wall_top', pos: [centerX, innerTop + halfT], size: [innerW + t * 2, t] },
    { name: 'wall_left', pos: [innerLeft - halfT, centerY], size: [t, innerH + t * 2] },
    { name: 'wall_right', pos: [innerRight + halfT, centerY], size: [t, innerH + t * 2] },
  ]

  const walls: Node2D[] = []
  for (const spec of wallSpecs) {
    // Shape2D must always be attached strictly before Physics2D.
    const wall = new Sprite({
      size: spec.size,
      position: spec.pos,
      color: '#EF4444',
      opacity: 0,
    })
    wall.name = spec.name
    wall.z = 0
    wall
      .aspect(Shape2D, { box: [spec.size[0] * 0.5, spec.size[1] * 0.5] })
      .aspect(Physics2D, {
        motion: 'static',
        bounce: 0.72,
        friction: 0.12,
      })
    walls.push(wall)
  }

  const frame = Path2D.roundRect([bounds.width, bounds.height], 24, {
    position: [centerX, centerY],
    stroke: { width: 1.5, units: 'px', color: TE_THEME.border.chamberFrame },
  })
  frame.z = 1

  scene.add(...walls, frame)
  return [...walls, frame]
}

const EMERGENCY_SLOP_PX = 8
const EMERGENCY_RESCUE_INSET_PX = 2

export function clampBodyVelocity(node: Node2D, maxSpeed: number = PHYSICS_CONSTANTS.V_MAX): void {
  const phys = node.get(Physics2D)
  if (!phys) return

  const vel = phys.velocity
  const speedSq = vel.x * vel.x + vel.y * vel.y
  if (!Number.isFinite(speedSq)) {
    phys.velocity = [0, 0]
    return
  }
  if (speedSq > maxSpeed * maxSpeed) {
    const scale = maxSpeed / Math.sqrt(speedSq)
    phys.velocity = [vel.x * scale, vel.y * scale]
  }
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

export function clampBodyToChamber(
  node: Node2D,
  radius: number,
  bounds: ChamberBounds,
  maxSpeed: number = PHYSICS_CONSTANTS.V_MAX,
  skipVelocityClamp = false,
): boolean {
  const phys = node.get(Physics2D)
  if (!phys) return false

  const pos = node.position
  const vel = phys.velocity

  const wallMinX = bounds.left + bounds.innerSidePad + radius
  const wallMaxX = bounds.right - bounds.innerSidePad - radius
  const wallMinY = bounds.bottom + bounds.innerBottomPad + radius
  const wallMaxY = bounds.top - bounds.innerTopPad - radius

  let clampedX = pos.x
  let clampedY = pos.y
  let vx = Number.isFinite(vel.x) ? vel.x : 0
  let vy = Number.isFinite(vel.y) ? vel.y : 0
  let rescued = false

  if (pos.x < wallMinX - EMERGENCY_SLOP_PX) {
    clampedX = wallMinX + EMERGENCY_RESCUE_INSET_PX
    vx = Math.abs(vx) * 0.5
    rescued = true
  } else if (pos.x > wallMaxX + EMERGENCY_SLOP_PX) {
    clampedX = wallMaxX - EMERGENCY_RESCUE_INSET_PX
    vx = -Math.abs(vx) * 0.5
    rescued = true
  }

  if (pos.y < wallMinY - EMERGENCY_SLOP_PX) {
    clampedY = wallMinY + EMERGENCY_RESCUE_INSET_PX
    vy = Math.abs(vy) * 0.5
    rescued = true
  } else if (pos.y > wallMaxY + EMERGENCY_SLOP_PX) {
    clampedY = wallMaxY - EMERGENCY_RESCUE_INSET_PX
    vy = -Math.abs(vy) * 0.5
    rescued = true
  }

  // Clamp velocity to maxSpeed to protect sub-stepping solver on extreme impacts (unless dragged).
  const speedSq = vx * vx + vy * vy
  let speedClamped = false
  if (!Number.isFinite(speedSq)) {
    vx = 0
    vy = 0
    speedClamped = true
  } else if (!skipVelocityClamp && speedSq > maxSpeed * maxSpeed) {
    const scale = maxSpeed / Math.sqrt(speedSq)
    vx *= scale
    vy *= scale
    speedClamped = true
  }

  if (rescued) {
    node.position = [clampedX, clampedY]
    phys.velocity = [vx, vy]
    phys.awake = true
    console.log(
      `[RESCUE] ${node.name ?? 'body'} from=(${pos.x.toFixed(1)},${pos.y.toFixed(1)}) to=(${clampedX.toFixed(1)},${clampedY.toFixed(1)}) vel=(${vx.toFixed(1)},${vy.toFixed(1)})`,
    )
    return true
  }

  if (speedClamped) {
    phys.velocity = [vx, vy]
  }
  return false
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

  isActive(): boolean {
    return this.active
  }

  trigger(durationMs: number = PHYSICS_CONSTANTS.HIT_STOP_MS): void {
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
