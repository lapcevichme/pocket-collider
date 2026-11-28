// Chamber-wide physical mini-performances (Pocket Collider V3).
// Triggered by pickPerformanceEffect() with a 9000ms global cooldown.

import { PHYSICS_CONSTANTS, type PerformanceEffectDef, type PerformanceEffectId } from '../domain/index'
import type { ChamberBounds, ColliderBody } from './types'

const GLOBAL_COOLDOWN_MS = 9000
const EARTH_GRAVITY_PX = 980
const TURBO_KICK_INTERVAL_MS = 380

function clampSpeed(vx: number, vy: number, maxSpeed: number): [number, number] {
  const sq = vx * vx + vy * vy
  if (!Number.isFinite(sq)) return [0, 0]
  if (sq <= maxSpeed * maxSpeed) return [vx, vy]
  const s = maxSpeed / Math.sqrt(sq)
  return [vx * s, vy * s]
}

export interface PerformanceTriggerCallbacks {
  onShake: (intensityPx: number, durationSec: number) => void
  onHitStop: (durationMs?: number) => void
  onVibrate: (style: 'tick' | 'light' | 'medium' | 'heavy') => void
  onBanner: (text: string, durationMs?: number) => void
}

export class PerformanceDirector {
  private readonly scene: Scene2D
  private readonly bounds: ChamberBounds

  private activeId: PerformanceEffectId | null = null
  private remainingMs = 0
  private totalMs = 0
  private kickAccumMs = 0
  private kickIndex = 0
  private lastTriggeredAtMs = -GLOBAL_COOLDOWN_MS
  private shockwaveRing: Path2D | null = null

  constructor(scene: Scene2D, bounds: ChamberBounds) {
    this.scene = scene
    this.bounds = bounds
  }

  isActive(): boolean {
    return this.activeId !== null && this.remainingMs > 0
  }

  getActiveId(): PerformanceEffectId | null {
    return this.isActive() ? this.activeId : null
  }

  getGravityOverride(): [number, number] | null {
    if (this.activeId === 'antigrav_burst' && this.remainingMs > 0) {
      return [0, 0.22 * EARTH_GRAVITY_PX]
    }
    return null
  }

  tryTrigger(
    effect: PerformanceEffectDef | null,
    originX: number,
    originY: number,
    bodies: ColliderBody[],
    nowMs: number,
    cb: PerformanceTriggerCallbacks,
  ): boolean {
    if (!effect) return false
    if (this.isActive()) return false
    if (nowMs - this.lastTriggeredAtMs < GLOBAL_COOLDOWN_MS) return false

    this.lastTriggeredAtMs = nowMs
    this.activeId = effect.id
    this.totalMs = Math.max(400, effect.durationMs)
    this.remainingMs = this.totalMs
    this.kickAccumMs = 0
    this.kickIndex = 0

    if (effect.id === 'turbo_panic') {
      this.applyTurboKick(bodies)
      cb.onShake(7, 0.35)
      cb.onVibrate('medium')
      cb.onBanner('⚡ ТУРБО-ПАНИКА!', 2200)
      return true
    }

    if (effect.id === 'antigrav_burst') {
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i]
        if (b.inPlasma || b.isDragging) continue
        const phys = b.root.get(Physics2D)
        if (!phys) continue
        const vel = phys.velocity
        const lift = 260 + (i % 3) * 45
        phys.velocity = clampSpeed(vel.x * 0.9, vel.y + lift, PHYSICS_CONSTANTS.V_MAX * 0.9)
        phys.awake = true
      }
      cb.onShake(5, 0.25)
      cb.onVibrate('light')
      cb.onBanner('🎈 АНТИГРАВ-ВСПЫШКА!', 2200)
      return true
    }

    if (effect.id === 'shockwave') {
      const blastRadius = Math.max(this.bounds.width, this.bounds.height) * 0.72
      for (const b of bodies) {
        if (b.inPlasma || b.isDragging) continue
        const phys = b.root.get(Physics2D)
        if (!phys) continue
        const pos = b.root.position
        const dx = pos.x - originX
        const dy = pos.y - originY
        const dist = Math.sqrt(dx * dx + dy * dy) || 1
        const falloff = Math.max(0.25, 1 - dist / blastRadius)
        const dv = 760 * falloff
        const vel = phys.velocity
        phys.velocity = clampSpeed(
          vel.x + (dx / dist) * dv,
          vel.y + (dy / dist) * dv,
          PHYSICS_CONSTANTS.V_MAX * 0.95,
        )
        phys.awake = true
      }

      this.destroyShockwaveRing()
      this.shockwaveRing = Path2D.circle(26, {
        position: [originX, originY],
        stroke: { width: 3.5, units: 'px', color: effect.accentColor },
      })
      this.shockwaveRing.z = 7
      this.scene.add(this.shockwaveRing)

      cb.onHitStop(PHYSICS_CONSTANTS.HIT_STOP_MS)
      cb.onShake(13, 0.35)
      cb.onVibrate('heavy')
      cb.onBanner('💥 УДАРНАЯ ВОЛНА!', 2000)
      return true
    }

    if (effect.id === 'slowmo_zen') {
      for (const b of bodies) {
        if (b.inPlasma || b.isDragging) continue
        const phys = b.root.get(Physics2D)
        if (!phys) continue
        const vel = phys.velocity
        phys.velocity = [vel.x * 0.4, vel.y * 0.4]
        phys.awake = true
      }
      cb.onVibrate('light')
      cb.onBanner('🧘 ДЗЕН-ЗАМЕДЛЕНИЕ...', 2200)
      return true
    }

    return false
  }

  updateBefore(
    dt: number,
    bodies: ColliderBody[],
    cb: { onShake: (intensityPx: number, durationSec: number) => void },
  ): void {
    if (!this.isActive()) return
    const dtMs = dt * 1000

    if (this.activeId === 'turbo_panic') {
      this.kickAccumMs += dtMs
      if (this.kickAccumMs >= TURBO_KICK_INTERVAL_MS) {
        this.kickAccumMs -= TURBO_KICK_INTERVAL_MS
        this.applyTurboKick(bodies)
        cb.onShake(5, 0.18)
      }
      return
    }

    if (this.activeId === 'slowmo_zen') {
      const damp = Math.exp(-3.2 * dt)
      for (const b of bodies) {
        if (b.inPlasma || b.isDragging) continue
        const phys = b.root.get(Physics2D)
        if (!phys) continue
        const vel = phys.velocity
        const speed = Math.hypot(vel.x, vel.y)
        if (speed > 45) {
          const nextSpeed = Math.max(40, speed * 0.4 + (speed - speed * 0.4) * damp)
          const ratio = nextSpeed / speed
          phys.velocity = [vel.x * ratio, vel.y * ratio]
        }
      }
    }
  }

  update(dt: number): void {
    if (!this.isActive()) return
    this.remainingMs = Math.max(0, this.remainingMs - dt * 1000)

    if (this.shockwaveRing && this.totalMs > 0) {
      const progress = Math.min(1, 1 - this.remainingMs / this.totalMs)
      const scale = 1 + progress * 10.5
      this.shockwaveRing.scale = [scale, scale]
    }

    if (this.remainingMs <= 0) {
      this.clearActiveState()
    }
  }

  reset(): void {
    this.clearActiveState()
  }

  cleanup(): void {
    this.clearActiveState()
  }

  private clearActiveState(): void {
    this.activeId = null
    this.remainingMs = 0
    this.totalMs = 0
    this.kickAccumMs = 0
    this.destroyShockwaveRing()
  }

  private destroyShockwaveRing(): void {
    if (this.shockwaveRing) {
      this.scene.remove(this.shockwaveRing)
      this.shockwaveRing.destroy()
      this.shockwaveRing = null
    }
  }

  private applyTurboKick(bodies: ColliderBody[]): void {
    this.kickIndex += 1
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]
      if (b.inPlasma || b.isDragging) continue
      const phys = b.root.get(Physics2D)
      if (!phys) continue
      const angle = (i * 1.93 + this.kickIndex * 2.37) % (Math.PI * 2)
      const dv = 320 + (i % 3) * 65
      const vel = phys.velocity
      phys.velocity = clampSpeed(
        vel.x + Math.cos(angle) * dv,
        vel.y + Math.sin(angle) * dv,
        PHYSICS_CONSTANTS.V_MAX * 0.9,
      )
      phys.awake = true
    }
  }
}
