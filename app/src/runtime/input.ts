// Multitouch drag controller (ev.track, 1.45x hitbox, +40px vertical offset, +-12 deg aim-assist)
// and finger singularity (190ms hold on empty chamber space -> attraction vortex).

import { PHYSICS_CONSTANTS } from '../domain/constants'
import { clampPointToChamber } from './chamber'
import type { ChamberBounds, ColliderBody, SingularityState } from './types'

interface DragSample {
  x: number
  y: number
  timeMs: number
}

interface ActiveDrag {
  pointerId: number
  bodyId: number
  targetX: number
  targetY: number
  prevTargetX: number
  prevTargetY: number
  prevTimeMs: number
  fingerVx: number
  fingerVy: number
  samples: DragSample[]
}

const FREE_FLIGHT_MAX_SPEED = 2400
const FINGER_IDLE_TIMEOUT_MS = 35
const THROW_STALE_MS = 85
const SINGULARITY_RADIUS_PX = 290
const SINGULARITY_PULL_ACCEL = 920
const SINGULARITY_SWIRL_ACCEL = 180
const AIM_ASSIST_MIN_SPEED = 240
const AIM_ASSIST_MAX_DIST = 440
const AIM_ASSIST_COS_LIMIT = Math.cos((PHYSICS_CONSTANTS.AIM_ASSIST_DEG * Math.PI) / 180)
const DEFAULT_BOUNCE = 0.78
const GENTLE_BOUNCE = 0.05
const DRAG_BOUNCE = 0.45

function clampVelocity(vx: number, vy: number, maxSpeed: number): [number, number] {
  const speedSq = vx * vx + vy * vy
  if (speedSq <= maxSpeed * maxSpeed) return [vx, vy]
  const scale = maxSpeed / Math.sqrt(speedSq)
  return [vx * scale, vy * scale]
}

function buildRingArcPoints(radius: number, startAngle: number, endAngle: number, segs = 20): [number, number][] {
  const pts: [number, number][] = []
  const span = endAngle - startAngle
  for (let i = 0; i <= segs; i++) {
    const a = startAngle + (span * i) / segs
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius])
  }
  return pts
}

export class TouchInputController {
  private readonly drags = new Map<number, ActiveDrag>()
  private readonly singularities = new Map<number, SingularityState>()
  private readonly dampenedNeighborIds = new Set<number>()
  private readonly scene: Scene2D
  private readonly bounds: ChamberBounds
  private readonly getBodies: () => ColliderBody[]
  private readonly onVibrate: (style: 'tick' | 'light' | 'medium') => void
  private readonly onDragRelease?: (
    body: ColliderBody,
    worldX: number,
    worldY: number,
    releaseSpeed: number,
  ) => boolean
  private readonly onDebugTouch?: (info: {
    worldX: number
    worldY: number
    s2wX: number
    s2wY: number
    hitName: string | null
    nearestDist: number
  }) => void

  private defaultBounce = DEFAULT_BOUNCE
  private singularityPullScale = 1
  private singularityRadiusScale = 1

  constructor(opts: {
    scene: Scene2D
    bounds: ChamberBounds
    getBodies: () => ColliderBody[]
    onVibrate: (style: 'tick' | 'light' | 'medium') => void
    onDragRelease?: (
      body: ColliderBody,
      worldX: number,
      worldY: number,
      releaseSpeed: number,
    ) => boolean
    onDebugTouch?: (info: {
      worldX: number
      worldY: number
      s2wX: number
      s2wY: number
      hitName: string | null
      nearestDist: number
    }) => void
  }) {
    this.scene = opts.scene
    this.bounds = opts.bounds
    this.getBodies = opts.getBodies
    this.onVibrate = opts.onVibrate
    this.onDragRelease = opts.onDragRelease
    this.onDebugTouch = opts.onDebugTouch
  }

  hasActiveDrag(): boolean {
    return this.drags.size > 0
  }

  setDefaultBounce(bounce: number): void {
    this.defaultBounce = bounce
  }

  setSingularityMultipliers(pullScale: number, radiusScale: number): void {
    this.singularityPullScale = pullScale
    this.singularityRadiusScale = radiusScale
  }

  getDraggedBodies(): ColliderBody[] {
    if (this.drags.size === 0) return []
    const bodies = this.getBodies()
    const dragged: ColliderBody[] = []
    for (const drag of this.drags.values()) {
      const body = bodies.find((b) => b.instanceId === drag.bodyId)
      if (body && !body.inPlasma) {
        dragged.push(body)
      }
    }
    return dragged
  }

  attach(): void {
    this.scene.addEventListener('touchstart', (ev) => {
      this.handleTouchStart(ev)
    })
  }

  cancelAll(): void {
    const bodies = this.getBodies()
    for (const drag of this.drags.values()) {
      const body = bodies.find((b) => b.instanceId === drag.bodyId)
      if (body) {
        this.releaseBodyState(body)
      }
    }
    this.drags.clear()
    this.syncDampenedNeighbors(bodies, new Set<number>())

    for (const sing of this.singularities.values()) {
      this.destroySingularityVisual(sing)
    }
    this.singularities.clear()
  }

  releaseBodyById(instanceId: number): void {
    let removed = false
    for (const [pointerId, drag] of this.drags.entries()) {
      if (drag.bodyId === instanceId) {
        this.drags.delete(pointerId)
        removed = true
      }
    }
    const bodies = this.getBodies()
    const body = bodies.find((b) => b.instanceId === instanceId)
    if (body && body.isDragging) {
      this.releaseBodyState(body)
    }
    if (removed || this.dampenedNeighborIds.size > 0) {
      this.reconcileDampenedNeighbors(bodies)
    }
  }

  private toWorld(clientX: number, clientY: number): [number, number] {
    const p = this.scene.camera.screenToWorld(clientX, clientY)
    return [p.x, p.y]
  }

  private handleTouchStart(ev: TouchStartEvent): void {
    const [s2wX, s2wY] = this.toWorld(ev.clientX, ev.clientY)
    const wx = typeof ev.worldX === 'number' ? ev.worldX : s2wX
    const wy = typeof ev.worldY === 'number' ? ev.worldY : s2wY

    let nearestDist = Infinity
    for (const b of this.getBodies()) {
      if (b.inPlasma) continue
      const d = Math.sqrt((b.root.position.x - wx) ** 2 + (b.root.position.y - wy) ** 2)
      if (d < nearestDist) nearestDist = d
    }

    const grabbed = this.pickBodyAt(wx, wy)
    this.onDebugTouch?.({
      worldX: wx,
      worldY: wy,
      s2wX,
      s2wY,
      hitName: grabbed ? `${grabbed.element.code}(r=${grabbed.radius})` : null,
      nearestDist: Number.isFinite(nearestDist) ? Math.round(nearestDist) : -1,
    })

    if (grabbed) {
      this.startDrag(ev, grabbed, wx, wy)
      return
    }

    this.startSingularity(ev, wx, wy)
  }

  private pickBodyAt(wx: number, wy: number): ColliderBody | null {
    let best: ColliderBody | null = null
    let bestDistSq = Infinity

    for (const body of this.getBodies()) {
      if (body.inPlasma || body.isDragging) continue
      const pos = body.root.position
      const dx = pos.x - wx
      const dy = pos.y - wy
      const hitR = body.radius * PHYSICS_CONSTANTS.GRAB_HITBOX_SCALE
      const distSq = dx * dx + dy * dy
      if (distSq <= hitR * hitR && distSq < bestDistSq) {
        best = body
        bestDistSq = distSq
      }
    }
    return best
  }

  private startDrag(ev: TouchStartEvent, body: ColliderBody, wx: number, wy: number): void {
    const pointerId = ev.pointerId
    const now = Date.now()
    body.isDragging = true
    body.dragPointerId = pointerId
    body.lastTouchedAtMs = now

    const phys = body.root.get(Physics2D)
    if (phys) {
      phys.gravityScale = 0
      phys.awake = true
    }

    const [tx, ty] = clampPointToChamber(
      wx,
      wy + PHYSICS_CONSTANTS.DRAG_OFFSET_Y_PX,
      body.radius,
      this.bounds,
    )
    const drag: ActiveDrag = {
      pointerId,
      bodyId: body.instanceId,
      targetX: tx,
      targetY: ty,
      prevTargetX: tx,
      prevTargetY: ty,
      prevTimeMs: now,
      fingerVx: 0,
      fingerVy: 0,
      samples: [{ x: tx, y: ty, timeMs: now }],
    }
    this.drags.set(pointerId, drag)
    this.onVibrate('tick')

    ev.track({
      claim: true,
      onMove: (pos) => {
        const active = this.drags.get(pointerId)
        if (!active) return
        const b = this.getBodies().find((item) => item.instanceId === active.bodyId)
        if (!b || b.inPlasma) {
          this.drags.delete(pointerId)
          if (b) {
            this.releaseBodyState(b)
          }
          this.reconcileDampenedNeighbors()
          return
        }
        const [mwx, mwy] = this.toWorld(pos.clientX, pos.clientY)
        const [cx, cy] = clampPointToChamber(
          mwx,
          mwy + PHYSICS_CONSTANTS.DRAG_OFFSET_Y_PX,
          b.radius,
          this.bounds,
        )
        const moveDist = Math.hypot(cx - active.targetX, cy - active.targetY)
        const curFingerSpeed = Math.hypot(active.fingerVx, active.fingerVy)
        if (moveDist < 2.2 && curFingerSpeed < 60) {
          return
        }
        const t = Date.now()
        const moveDt = Math.max(0.008, (t - active.prevTimeMs) / 1000)
        const instVx = (cx - active.prevTargetX) / moveDt
        const instVy = (cy - active.prevTargetY) / moveDt
        active.fingerVx = active.fingerVx * 0.45 + instVx * 0.55
        active.fingerVy = active.fingerVy * 0.45 + instVy * 0.55
        active.prevTargetX = cx
        active.prevTargetY = cy
        active.prevTimeMs = t
        active.targetX = cx
        active.targetY = cy
        active.samples.push({ x: cx, y: cy, timeMs: t })
        if (active.samples.length > 8) {
          active.samples.shift()
        }
      },
      onEnd: () => {
        const active = this.drags.get(pointerId)
        if (!active) return
        this.drags.delete(pointerId)
        const bodies = this.getBodies()
        const b = bodies.find((item) => item.instanceId === active.bodyId)
        if (!b) {
          this.reconcileDampenedNeighbors(bodies)
          return
        }
        const releaseX = active.targetX
        const releaseY = active.targetY
        const [sampleVx, sampleVy] = this.computeThrowSampleVelocity(active.samples)
        const releaseSpeed = Math.hypot(sampleVx, sampleVy)
        this.releaseBodyState(b)
        this.reconcileDampenedNeighbors(bodies)
        if (!b.inPlasma) {
          if (this.onDragRelease?.(b, releaseX, releaseY, releaseSpeed)) return
          this.applyThrowVelocity(b, active.samples)
        }
      },
      onCancel: () => {
        const active = this.drags.get(pointerId)
        if (!active) return
        this.drags.delete(pointerId)
        const bodies = this.getBodies()
        const b = bodies.find((item) => item.instanceId === active.bodyId)
        if (b) {
          this.releaseBodyState(b)
        }
        this.reconcileDampenedNeighbors(bodies)
      },
    })
  }

  private collectDampenedNeighbors(bodies: ColliderBody[]): Set<number> {
    const nextDampened = new Set<number>()
    for (const drag of this.drags.values()) {
      const dragBody = bodies.find((b) => b.instanceId === drag.bodyId)
      if (!dragBody || dragBody.inPlasma) continue
      const pos = dragBody.root.position
      for (const other of bodies) {
        if (other.instanceId === dragBody.instanceId || other.inPlasma || other.isDragging) continue
        const oPos = other.root.position
        const dx = oPos.x - pos.x
        const dy = oPos.y - pos.y
        const zoneR = (dragBody.radius + other.radius) * PHYSICS_CONSTANTS.GENTLE_ZONE_MULTIPLIER
        if (dx * dx + dy * dy <= zoneR * zoneR) {
          nextDampened.add(other.instanceId)
        }
      }
    }
    return nextDampened
  }

  private syncDampenedNeighbors(bodies: ColliderBody[], nextDampened: Set<number>): void {
    for (const id of nextDampened) {
      const body = bodies.find((b) => b.instanceId === id)
      if (!body || body.isDragging || body.inPlasma) continue
      const phys = body.root.get(Physics2D)
      if (phys) {
        phys.bounce = GENTLE_BOUNCE
      }
    }

    for (const id of this.dampenedNeighborIds) {
      if (nextDampened.has(id)) continue
      const body = bodies.find((b) => b.instanceId === id)
      if (!body || body.isDragging || body.inPlasma) continue
      const phys = body.root.get(Physics2D)
      if (phys) {
        phys.bounce = this.defaultBounce
      }
    }

    this.dampenedNeighborIds.clear()
    for (const id of nextDampened) {
      this.dampenedNeighborIds.add(id)
    }
  }

  private reconcileDampenedNeighbors(bodies = this.getBodies()): void {
    if (this.dampenedNeighborIds.size === 0 && this.drags.size === 0) return
    this.syncDampenedNeighbors(bodies, this.collectDampenedNeighbors(bodies))
  }

  private releaseBodyState(body: ColliderBody): void {
    body.isDragging = false
    body.dragPointerId = null
    body.lastTouchedAtMs = Date.now()
    if (body.inPlasma) return
    const phys = body.root.get(Physics2D)
    if (phys) {
      phys.gravityScale = body.element.gravity_scale
      phys.bounce = this.defaultBounce
      phys.awake = true
    }
  }

  private computeThrowSampleVelocity(samples: DragSample[]): [number, number] {
    if (samples.length < 2) return [0, 0]

    const latest = samples[samples.length - 1]
    if (Date.now() - latest.timeMs > THROW_STALE_MS) return [0, 0]

    // Find a sample ~35-90ms before release for stable flick velocity.
    let base = samples[0]
    for (let i = samples.length - 2; i >= 0; i--) {
      base = samples[i]
      if (latest.timeMs - base.timeMs >= 35) break
    }

    const dtSec = Math.max(0.012, (latest.timeMs - base.timeMs) / 1000)
    return [(latest.x - base.x) / dtSec, (latest.y - base.y) / dtSec]
  }

  private applyThrowVelocity(body: ColliderBody, samples: DragSample[]): void {
    const phys = body.root.get(Physics2D)
    if (!phys || samples.length < 2) return

    let [vx, vy] = this.computeThrowSampleVelocity(samples)

    const speed = Math.sqrt(vx * vx + vy * vy)
    if (speed >= AIM_ASSIST_MIN_SPEED) {
      const assisted = this.applyAimAssist(body, vx, vy, speed)
      vx = assisted[0]
      vy = assisted[1]
    }

    phys.velocity = clampVelocity(vx, vy, FREE_FLIGHT_MAX_SPEED)
    phys.awake = true
  }

  private applyAimAssist(
    thrown: ColliderBody,
    vx: number,
    vy: number,
    speed: number,
  ): [number, number] {
    const dirX = vx / speed
    const dirY = vy / speed
    const pos = thrown.root.position

    let bestDot = AIM_ASSIST_COS_LIMIT
    let bestDirX = dirX
    let bestDirY = dirY
    let found = false

    for (const other of this.getBodies()) {
      if (other.instanceId === thrown.instanceId || other.inPlasma) continue
      const oPos = other.root.position
      const dx = oPos.x - pos.x
      const dy = oPos.y - pos.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist < 10 || dist > AIM_ASSIST_MAX_DIST) continue
      const nx = dx / dist
      const ny = dy / dist
      const dot = nx * dirX + ny * dirY
      if (dot > bestDot) {
        bestDot = dot
        bestDirX = nx
        bestDirY = ny
        found = true
      }
    }

    if (!found) {
      return [vx, vy]
    }

    // Soft steer (75% toward target center within the +-12 deg cone).
    const sx = dirX * 0.25 + bestDirX * 0.75
    const sy = dirY * 0.25 + bestDirY * 0.75
    const len = Math.sqrt(sx * sx + sy * sy) || 1
    return [(sx / len) * speed, (sy / len) * speed]
  }

  private startSingularity(ev: TouchStartEvent, wx: number, wy: number): void {
    const pointerId = ev.pointerId
    const state: SingularityState = {
      pointerId,
      worldX: wx,
      worldY: wy,
      heldMs: 0,
      active: false,
      ringPath: null,
      phase: 0,
    }
    this.singularities.set(pointerId, state)

    ev.track({
      claim: true,
      onMove: (pos) => {
        const s = this.singularities.get(pointerId)
        if (!s) return
        const [mwx, mwy] = this.toWorld(pos.clientX, pos.clientY)
        s.worldX = mwx
        s.worldY = mwy
      },
      onEnd: () => {
        const s = this.singularities.get(pointerId)
        if (s) {
          this.destroySingularityVisual(s)
          this.singularities.delete(pointerId)
        }
      },
      onCancel: () => {
        const s = this.singularities.get(pointerId)
        if (s) {
          this.destroySingularityVisual(s)
          this.singularities.delete(pointerId)
        }
      },
    })
  }

  private destroySingularityVisual(state: SingularityState): void {
    if (state.ringPath) {
      this.scene.remove(state.ringPath)
      state.ringPath.destroy()
      state.ringPath = null
    }
  }

  update(dt: number): void {
    const bodies = this.getBodies()
    const nextDampened = new Set<number>()
    const nowMs = Date.now()
    const safeDt = Math.max(0.008, Math.min(0.033, dt))

    // 1. Drive dragged bodies 1:1 with finger velocity & acceleration (+40px vertical offset).
    for (const [pointerId, drag] of this.drags.entries()) {
      const body = bodies.find((b) => b.instanceId === drag.bodyId)
      if (!body || body.inPlasma) {
        this.drags.delete(pointerId)
        continue
      }
      const phys = body.root.get(Physics2D)
      if (!phys) continue

      if (nowMs - drag.prevTimeMs > 28) {
        drag.fingerVx *= 0.2
        drag.fingerVy *= 0.2
        if (Math.hypot(drag.fingerVx, drag.fingerVy) < 15) {
          drag.fingerVx = 0
          drag.fingerVy = 0
        }
      }

      const pos = body.root.position
      const dx = drag.targetX - pos.x
      const dy = drag.targetY - pos.y
      const dist = Math.hypot(dx, dy)
      const fingerSpeed = Math.hypot(drag.fingerVx, drag.fingerVy)

      // Dampen bounce ONLY during slow gentle hold near a neighbor so fast flicks never bog down.
      let nearNeighbor = false
      for (const other of bodies) {
        if (other.instanceId === body.instanceId || other.inPlasma) continue
        const oPos = other.root.position
        const ndx = oPos.x - pos.x
        const ndy = oPos.y - pos.y
        const zoneR = (body.radius + other.radius) * PHYSICS_CONSTANTS.GENTLE_ZONE_MULTIPLIER
        if (ndx * ndx + ndy * ndy <= zoneR * zoneR) {
          nearNeighbor = true
          if (!other.isDragging && fingerSpeed < PHYSICS_CONSTANTS.V_GENTLE) {
            nextDampened.add(other.instanceId)
          }
        }
      }
      const isGentleHold = nearNeighbor && fingerSpeed < PHYSICS_CONSTANTS.V_GENTLE
      phys.bounce = isGentleHold || (dist < 8 && fingerSpeed < 60) ? GENTLE_BOUNCE : DRAG_BOUNCE

      if (dist < 1.5 && fingerSpeed < 45) {
        phys.velocity = [0, 0]
        phys.awake = true
        continue
      }

      const vx =
        fingerSpeed < 80
          ? (dx * 0.55) / safeDt
          : (dx * 0.6) / safeDt + drag.fingerVx * 0.4
      const vy =
        fingerSpeed < 80
          ? (dy * 0.55) / safeDt
          : (dy * 0.6) / safeDt + drag.fingerVy * 0.4
      phys.velocity = [Number.isFinite(vx) ? vx : 0, Number.isFinite(vy) ? vy : 0]
      phys.awake = true
    }

    this.syncDampenedNeighbors(bodies, nextDampened)

    // 2. Finger singularity (190ms delay before attraction activates).
    for (const sing of this.singularities.values()) {
      sing.heldMs += dt * 1000
      if (!sing.active && sing.heldMs >= PHYSICS_CONSTANTS.SINGULARITY_DELAY_MS) {
        sing.active = true
        sing.ringPath = Path2D.line(buildRingArcPoints(44, 0, Math.PI * 1.6), {
          width: 3,
          units: 'px',
          color: '#A855F7CC',
          cap: 'round',
        })
        sing.ringPath.position = [sing.worldX, sing.worldY]
        sing.ringPath.z = 4
        this.scene.add(sing.ringPath)
        this.onVibrate('light')
      }

      if (!sing.active) continue

      sing.phase += dt * 5.2
      const effectiveRadius = SINGULARITY_RADIUS_PX * this.singularityRadiusScale
      if (sing.ringPath) {
        const pulseR = (36 + Math.sin(sing.phase * 1.4) * 8) * Math.min(1.4, this.singularityRadiusScale)
        sing.ringPath.position = [sing.worldX, sing.worldY]
        sing.ringPath.points = buildRingArcPoints(pulseR, sing.phase, sing.phase + Math.PI * 1.55)
      }

      for (const body of bodies) {
        if (body.inPlasma || body.isDragging) continue
        const phys = body.root.get(Physics2D)
        if (!phys) continue
        const pos = body.root.position
        const dx = sing.worldX - pos.x
        const dy = sing.worldY - pos.y
        const distSq = dx * dx + dy * dy
        if (distSq < 16 || distSq > effectiveRadius * effectiveRadius) continue

        const dist = Math.sqrt(distSq)
        const falloff = 1 - dist / effectiveRadius
        const nx = dx / dist
        const ny = dy / dist
        const tx = -ny
        const ty = nx

        const vel = phys.velocity
        const pull = SINGULARITY_PULL_ACCEL * this.singularityPullScale * (0.35 + falloff * 0.85) * dt
        const swirl = SINGULARITY_SWIRL_ACCEL * Math.min(1.5, this.singularityPullScale) * falloff * dt
        phys.velocity = clampVelocity(
          vel.x + nx * pull + tx * swirl,
          vel.y + ny * pull + ty * swirl,
          PHYSICS_CONSTANTS.V_MAX,
        )
        phys.awake = true
      }
    }
  }
}
