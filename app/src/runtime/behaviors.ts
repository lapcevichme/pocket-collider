// Six active element behaviors + quest physics-event emission:
// gravity_well, repel (strictly ignores dragged body), orbit (velocity PD controller),
// unstable (4-6s fuse + 120ms stagger detonation), chain_spark (TTL=2 + visited Set),
// time_slow (0.35x speed cap dome).

import { PHYSICS_CONSTANTS, RESONANCE_RULES } from '../domain/constants'
import type { ColliderBody, PhysicsEventHandler } from './types'

const GRAVITY_WELL_STRENGTH = 1850000
const GRAVITY_WELL_SOFT_SQ = 48 * 48
const GRAVITY_WELL_MAX_ACCEL = 640

const REPEL_STRENGTH = 720000
const REPEL_SOFT_SQ = 38 * 38
const REPEL_MAX_ACCEL = 520

const ORBIT_TARGET_VTAN = 215
const ORBIT_KP = 6.2
const ORBIT_KD = 3.8
const ORBIT_KT = 4.2

const TIME_SLOW_DAMP_RATE = 5.5
const TIME_SLOW_MIN_SPEED = 26

const UNSTABLE_BLAST_RADIUS = 210
const UNSTABLE_BLAST_MAX_DV = 820

const SPARK_JUMP_RADIUS = 195
const SPARK_CHAOS_RADIUS_SCALE = 1.45
const SPARK_CHAOS_COOLDOWN_MS = 900
const SPARK_IMPULSE_DV = 540

export interface BehaviorCallbacks {
  onPhysicsEvent: PhysicsEventHandler
  onDetonateBody: (body: ColliderBody, affectedCount: number) => void
  onSparkLightning: (fromX: number, fromY: number, toX: number, toY: number, color: string) => void
  onVibrate: (style: 'tick' | 'light' | 'medium' | 'heavy') => void
  chainChaos?: boolean
}

function clampSpeed(vx: number, vy: number, maxSpeed: number): [number, number] {
  const sq = vx * vx + vy * vy
  if (sq <= maxSpeed * maxSpeed) return [vx, vy]
  const s = maxSpeed / Math.sqrt(sq)
  return [vx * s, vy * s]
}

export function updateElementBehaviors(
  bodies: ColliderBody[],
  dt: number,
  nowMs: number,
  cb: BehaviorCallbacks,
): void {
  const active = bodies.filter((b) => !b.inPlasma)
  const slowedUnstableIds = new Map<number, string>() // unstableId -> time_slow element.id
  const toDetonate: ColliderBody[] = []

  // 1. Field behaviors: gravity_well, repel, time_slow
  for (const source of active) {
    const sPos = source.root.position

    if (source.element.behavior === 'gravity_well') {
      const maxR = PHYSICS_CONSTANTS.GRAVITY_WELL_RADIUS_PX
      const maxRSq = maxR * maxR
      for (const other of active) {
        if (other.instanceId === source.instanceId || other.isDragging) continue
        const phys = other.root.get(Physics2D)
        if (!phys) continue
        const oPos = other.root.position
        const dx = sPos.x - oPos.x
        const dy = sPos.y - oPos.y
        const distSq = dx * dx + dy * dy
        if (distSq < 16 || distSq > maxRSq) continue

        const dist = Math.sqrt(distSq)
        const touchDist = source.radius + other.radius + 4
        if (dist <= touchDist) continue

        let accel = Math.min(
          GRAVITY_WELL_MAX_ACCEL,
          GRAVITY_WELL_STRENGTH / (distSq + GRAVITY_WELL_SOFT_SQ),
        )
        if (dist < touchDist + 18) {
          accel *= (dist - touchDist) / 18
        }
        const dv = accel * dt
        const vel = phys.velocity
        const [nvx, nvy] = clampSpeed(
          vel.x + (dx / dist) * dv,
          vel.y + (dy / dist) * dv,
          PHYSICS_CONSTANTS.V_MAX,
        )
        phys.velocity = [nvx, nvy]
        phys.awake = true
      }
    } else if (source.element.behavior === 'repel') {
      const maxR = PHYSICS_CONSTANTS.REPEL_RADIUS_PX
      const maxRSq = maxR * maxR
      for (const other of active) {
        // Hard invariant from AGENTS.md: repel MUST ignore dragged bodies.
        if (other.instanceId === source.instanceId || other.isDragging) continue
        const phys = other.root.get(Physics2D)
        if (!phys) continue
        const oPos = other.root.position
        const dx = oPos.x - sPos.x
        const dy = oPos.y - sPos.y
        const distSq = dx * dx + dy * dy
        if (distSq < 9 || distSq > maxRSq) continue

        const dist = Math.sqrt(distSq)
        const accel = Math.min(
          REPEL_MAX_ACCEL,
          REPEL_STRENGTH / (distSq + REPEL_SOFT_SQ),
        )
        const dv = accel * dt
        const vel = phys.velocity
        const [nvx, nvy] = clampSpeed(
          vel.x + (dx / dist) * dv,
          vel.y + (dy / dist) * dv,
          PHYSICS_CONSTANTS.V_MAX,
        )
        phys.velocity = [nvx, nvy]
        phys.awake = true
      }
    } else if (source.element.behavior === 'time_slow') {
      const maxR = PHYSICS_CONSTANTS.TIME_SLOW_RADIUS_PX
      const maxRSq = maxR * maxR
      for (const other of active) {
        if (other.instanceId === source.instanceId || other.isDragging) continue
        const phys = other.root.get(Physics2D)
        if (!phys) continue
        const oPos = other.root.position
        const dx = oPos.x - sPos.x
        const dy = oPos.y - sPos.y
        const distSq = dx * dx + dy * dy
        if (distSq > maxRSq) continue

        const vel = phys.velocity
        const speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y)
        const targetCap = Math.max(TIME_SLOW_MIN_SPEED, speed * PHYSICS_CONSTANTS.TIME_SLOW_SPEED_SCALE)
        if (speed > TIME_SLOW_MIN_SPEED) {
          const factor = Math.exp(-TIME_SLOW_DAMP_RATE * dt)
          const nextSpeed = Math.max(TIME_SLOW_MIN_SPEED, targetCap + (speed - targetCap) * factor)
          const scale = nextSpeed / speed
          phys.velocity = [vel.x * scale, vel.y * scale]
        }

        if (other.element.behavior === 'unstable') {
          slowedUnstableIds.set(other.instanceId, source.element.id)
        }
      }
    }
  }

  // 2. Per-body behaviors: orbit (PD controller) and unstable (fuse + stagger detonation)
  for (const body of active) {
    if (body.element.behavior === 'orbit') {
      if (body.isDragging) {
        body.orbitDurationSec = 0
      } else {
        updateOrbitBody(body, active, dt, cb)
      }
    }

    if (body.element.behavior === 'unstable') {
      const slowSourceId = slowedUnstableIds.get(body.instanceId)
      const isSlowed = slowSourceId !== undefined

      if (isSlowed) {
        body.slowedDurationSec += dt
        if (
          !body.slowedReported &&
          body.slowedDurationSec >= RESONANCE_RULES.UNSTABLE_SLOWED_MIN_SEC
        ) {
          body.slowedReported = true
          cb.onPhysicsEvent({
            type: 'unstable_slowed',
            unstableElementId: body.element.id,
            slowElementId: slowSourceId,
            durationSec: body.slowedDurationSec,
          })
        }
      } else {
        body.slowedDurationSec = Math.max(0, body.slowedDurationSec - dt * 0.5)
      }

      // Fuse advances 3x slower inside a time_slow dome.
      const fuseStep = isSlowed ? dt * 0.33 : dt
      body.unstableFuseSec += fuseStep

      // Visual pulse + mild tremor as fuse approaches detonation.
      const progress = Math.min(1, body.unstableFuseSec / body.unstableMaxFuseSec)
      const pulse = 1 + Math.sin(nowMs * 0.025 * (1 + progress * 2.5)) * (0.06 + progress * 0.12)
      body.shapeSprite.scale = [pulse, pulse]

      if (
        (body.unstablePendingDetonateAtMs !== null && nowMs >= body.unstablePendingDetonateAtMs) ||
        body.unstableFuseSec >= body.unstableMaxFuseSec
      ) {
        toDetonate.push(body)
      }
    }
  }

  // 3. Resolve unstable detonations with 120ms stagger for chain explosions.
  for (const bomb of toDetonate) {
    if (bomb.inPlasma) continue
    const bPos = bomb.root.position
    let affectedCount = 0

    for (const other of active) {
      if (other.instanceId === bomb.instanceId || other.inPlasma) continue
      const phys = other.root.get(Physics2D)
      if (!phys) continue
      const oPos = other.root.position
      const dx = oPos.x - bPos.x
      const dy = oPos.y - bPos.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist > UNSTABLE_BLAST_RADIUS || dist < 1) continue

      const falloff = 1 - dist / UNSTABLE_BLAST_RADIUS
      const dv = UNSTABLE_BLAST_MAX_DV * (0.4 + 0.6 * falloff)
      const vel = phys.velocity
      const [nvx, nvy] = clampSpeed(
        vel.x + (dx / dist) * dv,
        vel.y + (dy / dist) * dv,
        PHYSICS_CONSTANTS.V_MAX * 0.92,
      )
      phys.velocity = [nvx, nvy]
      phys.awake = true
      affectedCount += 1

      // Stagger chained unstable detonations by 120ms.
      if (
        other.element.behavior === 'unstable' &&
        other.unstablePendingDetonateAtMs === null
      ) {
        other.unstablePendingDetonateAtMs = nowMs + PHYSICS_CONSTANTS.UNSTABLE_STAGGER_MS
      }
    }

    if (affectedCount >= RESONANCE_RULES.CHAIN_REACTION_MIN_AFFECTED) {
      cb.onPhysicsEvent({ type: 'chain_reaction', affectedCount })
    }
    cb.onDetonateBody(bomb, affectedCount)
  }
}

function updateOrbitBody(
  body: ColliderBody,
  active: ColliderBody[],
  dt: number,
  cb: BehaviorCallbacks,
): void {
  const phys = body.root.get(Physics2D)
  if (!phys) return

  // Orbit bodies require zero linear damping for clean tangential motion.
  phys.linearDamping = 0

  const pos = body.root.position
  const maxSearch = PHYSICS_CONSTANTS.ORBIT_ANCHOR_SEARCH_RADIUS_PX
  const maxSearchSq = maxSearch * maxSearch

  // Prefer gravity_well anchor; otherwise heaviest nearby body (mass >= 1.5).
  let anchor: ColliderBody | null = null
  let bestScore = Infinity

  for (const cand of active) {
    if (cand.instanceId === body.instanceId || cand.element.behavior === 'orbit') continue
    const isWell = cand.element.behavior === 'gravity_well'
    if (!isWell && cand.element.mass < 1.5) continue

    const cPos = cand.root.position
    const dx = pos.x - cPos.x
    const dy = pos.y - cPos.y
    const distSq = dx * dx + dy * dy
    if (distSq > maxSearchSq || distSq < 16) continue

    const score = isWell ? distSq * 0.25 : distSq
    if (score < bestScore) {
      bestScore = score
      anchor = cand
    }
  }

  if (!anchor) {
    body.orbitAnchorId = null
    body.orbitDurationSec = 0
    return
  }

  const aPos = anchor.root.position
  const aPhys = anchor.root.get(Physics2D)
  const aVel = aPhys ? aPhys.velocity : { x: 0, y: 0 }

  const dx = pos.x - aPos.x
  const dy = pos.y - aPos.y
  const dist = Math.sqrt(dx * dx + dy * dy) || 1
  const urx = dx / dist
  const ury = dy / dist
  const utx = -ury
  const uty = urx

  const vel = phys.velocity
  const relVx = vel.x - aVel.x
  const relVy = vel.y - aVel.y

  const vRad = relVx * urx + relVy * ury
  const vTanSigned = relVx * utx + relVy * uty
  const orbitDir = vTanSigned >= 0 ? 1 : -1

  const targetRadius = Math.max(82, Math.min(148, anchor.radius + body.radius + 54))
  const radialErr = dist - targetRadius

  const aRad = -ORBIT_KP * radialErr - ORBIT_KD * vRad
  const aTan = ORBIT_KT * (ORBIT_TARGET_VTAN * orbitDir - vTanSigned)

  const ax = urx * aRad + utx * aTan
  const ay = ury * aRad + uty * aTan

  const [nvx, nvy] = clampSpeed(
    vel.x + ax * dt,
    vel.y + ay * dt,
    PHYSICS_CONSTANTS.V_MAX * 0.75,
  )
  phys.velocity = [nvx, nvy]
  phys.awake = true

  if (body.orbitAnchorId !== anchor.instanceId) {
    body.orbitAnchorId = anchor.instanceId
    body.orbitDurationSec = 0
    body.orbitReported = false
  }

  // Track sustained orbit around gravity_well for Quest q1 (>= 2.0s).
  if (anchor.element.behavior !== 'gravity_well' || Math.abs(radialErr) > 68) {
    body.orbitDurationSec = 0
    return
  }

  if (Math.abs(radialErr) <= 62) {
    body.orbitDurationSec += dt
    if (
      !body.orbitReported &&
      body.orbitDurationSec >= RESONANCE_RULES.ORBIT_SUSTAINED_MIN_SEC
    ) {
      body.orbitReported = true
      cb.onPhysicsEvent({
        type: 'orbit_sustained',
        orbitElementId: body.element.id,
        anchorElementId: anchor.element.id,
        durationSec: body.orbitDurationSec,
      })
    }
  }
}

export function triggerChainSpark(
  source: ColliderBody,
  initialTarget: ColliderBody,
  allBodies: ColliderBody[],
  nowMs: number,
  cb: BehaviorCallbacks,
): void {
  const cooldownMs = cb.chainChaos
    ? SPARK_CHAOS_COOLDOWN_MS
    : PHYSICS_CONSTANTS.CHAIN_SPARK_BODY_COOLDOWN_MS
  if (nowMs - source.lastSparkMs < cooldownMs) {
    return
  }
  source.lastSparkMs = nowMs

  const jumpRadius = cb.chainChaos
    ? SPARK_JUMP_RADIUS * SPARK_CHAOS_RADIUS_SCALE
    : SPARK_JUMP_RADIUS

  const visited = new Set<number>([source.instanceId])
  const queue: Array<{ from: ColliderBody; target: ColliderBody; ttl: number }> = [
    { from: source, target: initialTarget, ttl: PHYSICS_CONSTANTS.CHAIN_SPARK_TTL },
  ]
  let affectedCount = 0

  while (queue.length > 0) {
    const hop = queue.shift()
    if (!hop || hop.ttl <= 0) continue
    if (visited.has(hop.target.instanceId) || hop.target.inPlasma) continue
    visited.add(hop.target.instanceId)

    const fromPos = hop.from.root.position
    const toPos = hop.target.root.position
    const dx = toPos.x - fromPos.x
    const dy = toPos.y - fromPos.y
    const dist = Math.sqrt(dx * dx + dy * dy) || 1

    const tPhys = hop.target.root.get(Physics2D)
    if (tPhys && !hop.target.isDragging) {
      const vel = tPhys.velocity
      const [nvx, nvy] = clampSpeed(
        vel.x + (dx / dist) * SPARK_IMPULSE_DV,
        vel.y + (dy / dist) * SPARK_IMPULSE_DV,
        PHYSICS_CONSTANTS.V_MAX * 0.9,
      )
      tPhys.velocity = [nvx, nvy]
      tPhys.awake = true
    }

    // Mark target as spark-boosted for 2.0s so a follow-up impact completes Quest q3.
    hop.target.sparkBoostedUntilMs = nowMs + RESONANCE_RULES.CHAIN_IMPACT_WINDOW_SEC * 1000
    hop.target.sparkSourceElementId = source.element.id
    affectedCount += 1

    cb.onSparkLightning(
      fromPos.x,
      fromPos.y,
      toPos.x,
      toPos.y,
      source.element.color_secondary,
    )

    if (hop.ttl > 1) {
      // Find nearest unvisited neighbor within jumpRadius.
      let nextBody: ColliderBody | null = null
      let bestDistSq = jumpRadius * jumpRadius
      for (const cand of allBodies) {
        if (visited.has(cand.instanceId) || cand.inPlasma) continue
        const cPos = cand.root.position
        const ndx = cPos.x - toPos.x
        const ndy = cPos.y - toPos.y
        const dSq = ndx * ndx + ndy * ndy
        if (dSq < bestDistSq) {
          bestDistSq = dSq
          nextBody = cand
        }
      }
      if (nextBody) {
        queue.push({ from: hop.target, target: nextBody, ttl: hop.ttl - 1 })
      }
    }
  }

  if (affectedCount > 0) {
    cb.onVibrate('light')
  }
  if (affectedCount >= RESONANCE_RULES.CHAIN_REACTION_MIN_AFFECTED) {
    cb.onPhysicsEvent({ type: 'chain_reaction', affectedCount })
  }
}
