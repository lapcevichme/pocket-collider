// Core Pocket Collider gameplay system (Stage 6-18h):
// - 4 starter elements, fixedRotation bodies (upright Text2D labels), 12-body cap
// - Multitouch drag (+40px offset, 1.45x hitbox, +-12 deg aim-assist) + finger singularity (190ms)
// - 3 synthesis modes: gentle (450ms + 80ms arc + 50ms hysteresis), impact (>=600 px/s + 40ms hit-stop),
//   centrifuge ("Vortex" 3.5s burst / 2s cooldown, max 1 merge per cycle)
// - Synthesis Plasma (max 2 parallel, >=450ms, 800ms newborn immunity) wired to ReactionEngine + ProgressionEngine
// - 6 active behaviors + PhysicsEvent emission + localStorage persistence

import {
  createProgressionEngine,
  createReactionEngine,
  getStarterElements,
  PHYSICS_CONSTANTS,
  STORAGE_KEYS,
  type Condition,
  type ElementDef,
  type PhysicsEvent,
  type ProgressionEngine,
  type ReactionEngine,
  type SeedGraphData,
} from '../domain/index'
import { AudioManager } from './audio'
import { triggerChainSpark, updateElementBehaviors, type BehaviorCallbacks } from './behaviors'
import {
  CameraShakeController,
  clampBodyToChamber,
  clampBodyVelocity,
  clampElementRadius,
  clampPointToChamber,
  HitStopController,
} from './chamber'
import { CollapseDirector, shareCollapseCard } from './collapse'
import { TouchInputController } from './input'
import { MotionController } from './motion'
import {
  createCodexModal,
  createCollapseModal,
  type CodexModalHandle,
  type CollapseModalHandle,
} from './overlays'
import type {
  ChamberBounds,
  ColliderBody,
  FontSet,
  GentlePairState,
  PlasmaSynthesis,
  SpriteAtlas,
  TransientEffect,
  VortexState,
} from './types'

const ARC_SEGMENTS = 18
const IDLE_HINT_COOLDOWN_MS = 4500
const VORTEX_CORE_RADIUS_PX = 145
const VORTEX_MERGE_CONTACT_MS = 260

function buildArcPoints(
  radius: number,
  startAngle: number,
  endAngle: number,
  segments = ARC_SEGMENTS,
): [number, number][] {
  const pts: [number, number][] = []
  const span = endAngle - startAngle
  for (let i = 0; i <= segments; i++) {
    const a = startAngle + (span * i) / segments
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius])
  }
  return pts
}

function buildLightningPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): [number, number][] {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.sqrt(dx * dx + dy * dy) || 1
  const nx = -dy / len
  const ny = dx / len
  const pts: [number, number][] = [[x1, y1]]
  const steps = 4
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const jitter = (i % 2 === 0 ? 1 : -1) * Math.min(14, len * 0.09)
    pts.push([x1 + dx * t + nx * jitter, y1 + dy * t + ny * jitter])
  }
  pts.push([x2, y2])
  return pts
}

function makePairKey(idA: number, idB: number): string {
  return idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`
}

function clampVelocityVec(
  vx: number,
  vy: number,
  maxSpeed = PHYSICS_CONSTANTS.V_MAX,
): [number, number] {
  const sq = vx * vx + vy * vy
  if (!Number.isFinite(sq)) return [0, 0]
  if (sq <= maxSpeed * maxSpeed) return [vx, vy]
  const scale = maxSpeed / Math.sqrt(sq)
  return [vx * scale, vy * scale]
}

export interface ColliderGameOptions {
  seed: SeedGraphData
  atlas: SpriteAtlas
  fonts: FontSet
  bounds: ChamberBounds
  motion: MotionController
  audio: AudioManager
}

export class ColliderGameSystem extends System<'colliderGame', Scene2D> {
  seed!: SeedGraphData
  atlas!: SpriteAtlas
  fonts!: FontSet
  bounds!: ChamberBounds
  motion!: MotionController
  audio!: AudioManager

  private reactionEngine!: ReactionEngine
  private progression!: ProgressionEngine
  private input!: TouchInputController
  private shake!: CameraShakeController
  private hitStop!: HitStopController
  private collapse!: CollapseDirector
  private codexModal!: CodexModalHandle
  private collapseModal!: CollapseModalHandle

  private bodies: ColliderBody[] = []
  private nodeToBody = new Map<Node2D, ColliderBody>()
  private gentlePairs = new Map<string, GentlePairState>()
  private plasmas: PlasmaSynthesis[] = []
  private pendingImpactPlasmas: Array<{
    bodyA: ColliderBody
    bodyB: ColliderBody
    chainSparkSourceId: string | null
  }> = []
  private effects: TransientEffect[] = []
  private vortex: VortexState = {
    activeRemainingMs: 0,
    cooldownRemainingMs: 0,
    mergesInCycle: 0,
    bestPairKey: null,
    bestPairAId: null,
    bestPairBId: null,
    bestPairContactMs: 0,
    ringPath: null,
    phase: 0,
  }

  private nextInstanceId = 1
  private nextPlasmaId = 1
  private lastVibrateMs = 0
  private lastIdleHintMs = 0

  private fpsFrames = 0
  private fpsAccumSec = 0
  private currentFps = 60
  private startersSpawned = false

  // Reactive HUD signals
  private readonly hudQuest = signal('Квест: —')
  private readonly hudResonance = signal('Резонанс: 0% | 4 откр.')
  private readonly hudResonancePct = signal(0)
  private readonly hudCollapseReady = signal(false)
  private readonly hudSoundLabel = signal('Звук')
  private readonly hudDebugHitboxes = signal(false)
  private readonly hudBanner = signal('')
  private readonly hudVortexLabel = signal('Вихрь')
  private readonly hudFps = signal('60 FPS')
  private readonly dockElements = signal<ElementDef[]>([])

  private bannerRemainingMs = 0
  private dbgWallsPath: Path2D | null = null
  private dbgTouchWorldMarker: Path2D | null = null
  private dbgTouchS2wMarker: Path2D | null = null
  private dbgBodyOverlays = new Map<number, { phys: Path2D; grab: Path2D }>()

  onAttach(): void {
    this.shake = new CameraShakeController(0)
    this.hitStop = new HitStopController()
    this.collapse = new CollapseDirector(this.scene, this.bounds, this.atlas)
    this.hudSoundLabel.value = this.audio.isSoundEnabled() ? 'Звук' : 'Тихо'

    const innerBottom = this.bounds.bottom + this.bounds.innerBottomPad
    const innerTop = this.bounds.top - this.bounds.innerTopPad
    const innerLeft = this.bounds.left + this.bounds.innerSidePad
    const innerRight = this.bounds.right - this.bounds.innerSidePad
    this.dbgWallsPath = Path2D.polygon(
      [
        [innerLeft, innerBottom],
        [innerRight, innerBottom],
        [innerRight, innerTop],
        [innerLeft, innerTop],
      ],
      {
        stroke: { width: 1.5, units: 'px', color: '#EF4444CC' },
      },
    )
    this.dbgWallsPath.name = 'dbg_walls'
    this.dbgWallsPath.z = 9
    this.dbgWallsPath.visible = false
    this.scene.add(this.dbgWallsPath)

    let savedJson: string | null = null
    try {
      savedJson = localStorage.getItem(STORAGE_KEYS.PROGRESS)
    } catch {
      savedJson = null
    }

    this.reactionEngine = createReactionEngine({
      seed: this.seed,
      transport: null, // Offline Tier 1 + Tier 3 until live HTTPS backend is wired in Stage 30-48h
    })
    this.progression = createProgressionEngine({
      seed: this.seed,
      savedJson,
    })

    this.input = new TouchInputController({
      scene: this.scene,
      bounds: this.bounds,
      getBodies: () => this.bodies,
      onVibrate: (style) => this.vibrate(style),
      onDebugTouch: (info) => this.handleDebugTouch(info),
    })
    this.input.attach()

    this.refreshHudFromProgression()
    this.attachHud()

    // Spawn starter elements strictly after scene.open() so Box2D initializes them identically to dock spawns.
    this.scene.onOpen(() => {
      if (!this.startersSpawned) {
        this.startersSpawned = true
        this.spawnStarters()
      }
    })
  }

  onDetach(): void {
    this.hitStop.reset()
    this.collapse?.cleanup()
    this.input?.cancelAll()
    this.pendingImpactPlasmas = []
    if (this.dbgWallsPath) {
      this.scene.remove(this.dbgWallsPath)
      this.dbgWallsPath.destroy()
      this.dbgWallsPath = null
    }
  }

  private vibrate(style: 'tick' | 'light' | 'medium' | 'heavy' | 'success'): void {
    if (!this.audio.isHapticsEnabled()) return
    const now = Date.now()
    if (now - this.lastVibrateMs < PHYSICS_CONSTANTS.VIBRATE_COOLDOWN_MS) {
      return
    }
    this.lastVibrateMs = now
    try {
      device.vibrate(style)
    } catch {
      // Ignore on unsupported hosts
    }
  }

  private showBanner(text: string, durationMs = 2400): void {
    this.hudBanner.value = text
    this.bannerRemainingMs = durationMs
  }

  private persistProgression(): void {
    try {
      localStorage.setItem(STORAGE_KEYS.PROGRESS, this.progression.serialize())
    } catch {
      // Ignore storage quota/availability errors
    }
  }

  private refreshHudFromProgression(): void {
    const snap = this.progression.getState()
    const activeQuestProgress = snap.quests.find((q) => !q.completed)
    if (activeQuestProgress) {
      const def = this.seed.quests.find((q) => q.id === activeQuestProgress.id)
      this.hudQuest.value = def ? `${def.title}: ${def.hint}` : 'Свободная песочница'
    } else if (snap.resonance >= 100 && !snap.sandboxMode) {
      this.hudQuest.value = 'РЕЗОНАНС 100% — Коллапс готов!'
    } else {
      this.hudQuest.value = 'Все квесты выполнены — песочница'
    }

    const totalDiscovered = snap.discoveredOrder.length
    const pct = Math.max(0, Math.min(100, Math.round(snap.resonance)))
    this.hudResonancePct.value = pct
    this.hudCollapseReady.value = pct >= 100 && !this.collapse.isActive()
    this.hudResonance.value = `Резонанс: ${pct}% | ${totalDiscovered} откр.`

    const ordered: ElementDef[] = []
    for (const id of snap.discoveredOrder) {
      const el = snap.discoveredElements[id]
      if (el) ordered.push(el)
    }
    this.dockElements.value = ordered
  }

  private startCollapseSequence(): void {
    if (this.collapse.isActive()) return
    const snap = this.progression.getState()
    if (snap.resonance < 100) return

    this.input.cancelAll()
    this.hitStop.reset()
    this.hudCollapseReady.value = false

    const activeEls = this.bodies.map((b) => b.element)
    const collapseResult = this.progression.triggerCollapse(activeEls)
    this.persistProgression()
    this.refreshHudFromProgression()

    this.collapse.start(collapseResult, {
      onShake: (intensity, dur) => this.shake.trigger(intensity, dur),
      onVibrate: (style) => this.vibrate(style),
      onBoomSfx: () => this.audio.playSfx('boom'),
    })
  }

  private spawnStarters(): void {
    const starters = getStarterElements(this.seed)
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
    const offsets: Array<[number, number]> = [
      [-76, 64],
      [76, 64],
      [-76, -54],
      [76, -54],
    ]
    starters.forEach((el, idx) => {
      const [ox, oy] = offsets[idx % offsets.length]
      const angle = idx * 1.55 + 0.5
      this.spawnElement(el, ox, centerY + oy, Math.cos(angle) * 65, Math.sin(angle) * 65)
    })
  }

  private enforceBodyCap(): void {
    while (this.bodies.length >= PHYSICS_CONSTANTS.MAX_ACTIVE_OBJECTS) {
      // Evict the oldest body that is neither dragged nor in plasma.
      const candidate = this.bodies.find((b) => !b.isDragging && !b.inPlasma)
      if (!candidate) break
      this.destroyBody(candidate)
    }
  }

  private spawnElement(
    el: ElementDef,
    rawX: number,
    rawY: number,
    vx = 0,
    vy = 0,
  ): ColliderBody {
    this.enforceBodyCap()

    const radius = clampElementRadius(el.radius)
    const [x, y] = clampPointToChamber(rawX, rawY, radius, this.bounds)
    const instanceId = this.nextInstanceId++

    const glowSprite = new Sprite({
      texture: this.atlas.glow,
      size: [radius * 2.9, radius * 2.9],
      color: el.color_secondary,
      opacity: 0.46,
    })
    glowSprite.z = 0

    const shapeSprite = new Sprite({
      texture: this.atlas.shapes[el.shape],
      size: [radius * 2.08, radius * 2.08],
      color: el.color_primary,
    })
    shapeSprite.z = 1

    const codeLabel = new Text2D({
      font: this.fonts.bold,
      text: el.code,
      fontSize: 13,
      color: '#FFFFFF',
      outline: { width: 0.14, color: '#0F172A' },
      z: 3,
    })

    const nameLabel = new Text2D({
      font: this.fonts.regular,
      text: el.name,
      fontSize: 11,
      color: '#E2E8F0',
      outline: { width: 0.12, color: '#020617' },
      position: [0, -(radius + 12)],
      z: 3,
    })

    const auraPath = this.createBehaviorAuraPath(el, radius)

    // Debug hitbox overlays: green = Shape2D.circle, yellow = 1.45x grab radius.
    const dbgPhys = Path2D.circle(radius, {
      stroke: { width: 2, units: 'px', color: '#22C55EFF' },
    })
    dbgPhys.z = 10
    dbgPhys.visible = this.hudDebugHitboxes.value

    const dbgGrab = Path2D.circle(radius * PHYSICS_CONSTANTS.GRAB_HITBOX_SCALE, {
      stroke: { width: 1.5, units: 'px', color: '#FACC15AA' },
    })
    dbgGrab.z = 10
    dbgGrab.visible = this.hudDebugHitboxes.value
    this.dbgBodyOverlays.set(instanceId, { phys: dbgPhys, grab: dbgGrab })

    // Never pass options to new Node2D() on Android SDK 2.14.9.
    // Attach ALL 7 children with keepWorld=false BEFORE setting root.position so local offsets stay at [0,0] / [0,-(r+12)].
    const root = new Node2D()
    root.name = `el_${el.id}_${instanceId}`

    auraPath.setParent(root, false)
    glowSprite.setParent(root, false)
    shapeSprite.setParent(root, false)
    codeLabel.setParent(root, false)
    nameLabel.setParent(root, false)
    dbgPhys.setParent(root, false)
    dbgGrab.setParent(root, false)

    root.position = [x, y]

    // Shape2D must be attached strictly before Physics2D.
    // fixedRotation: true keeps Text2D labels permanently upright.
    root
      .aspect(Shape2D, { circle: radius })
      .aspect(Physics2D, {
        motion: 'dynamic',
        bullet: true,
        fixedRotation: true,
        mass: el.mass,
        gravityScale: el.gravity_scale,
        bounce: 0.78,
        friction: 0.12,
        linearDamping: el.behavior === 'orbit' ? 0 : 0.08,
        angularDamping: 0.2,
      })

    this.scene.add(root)

    const phys = root.get(Physics2D)
    if (phys) {
      phys.velocity = [vx, vy]
    }

    if (this.hudDebugHitboxes.value || instanceId <= 6) {
      const rPos = root.position
      const sPos = shapeSprite.position
      const sWorld = shapeSprite.worldPosition
      const nWorld = nameLabel.worldPosition
      const shapeR = root.get(Shape2D)?.circle ?? 0
      const overlapName = Physics2D.overlapPoint([x, y])?.name ?? 'null'
      console.log(
        `[DBG_SYNC] ${root.name} root=(${rPos.x.toFixed(1)},${rPos.y.toFixed(1)}) spriteLocal=(${sPos.x.toFixed(1)},${sPos.y.toFixed(1)}) spriteWorld=(${sWorld.x.toFixed(1)},${sWorld.y.toFixed(1)}) nameWorld=(${nWorld.x.toFixed(1)},${nWorld.y.toFixed(1)}) shapeR=${shapeR} overlap=${overlapName}`,
      )
    }

    const fuseSec =
      PHYSICS_CONSTANTS.UNSTABLE_FUSE_MIN_MS / 1000 +
      ((instanceId * 7) % 5) * 0.4

    const body: ColliderBody = {
      instanceId,
      element: el,
      radius,
      root,
      glowSprite,
      shapeSprite,
      codeLabel,
      nameLabel,
      auraPath,
      bornAtMs: Date.now(),
      inPlasma: false,
      isDragging: false,
      dragPointerId: null,
      visualSpinDeg: (instanceId * 37) % 360,
      spinRateDegPerSec: el.shape === 'orb' ? 14 : (instanceId % 2 === 0 ? 28 : -28),
      auraPhase: instanceId * 0.7,
      orbitAnchorId: null,
      orbitDurationSec: 0,
      orbitReported: false,
      slowedDurationSec: 0,
      slowedReported: false,
      unstableFuseSec: 0,
      unstableMaxFuseSec: fuseSec,
      unstablePendingDetonateAtMs: null,
      lastSparkMs: 0,
      sparkBoostedUntilMs: 0,
      sparkSourceElementId: null,
    }

    this.bodies.push(body)
    this.nodeToBody.set(root, body)

    root.addEventListener('enter', (other, contact) => {
      this.handleBodyEnter(body, other, contact)
    })

    return body
  }

  private createBehaviorAuraPath(el: ElementDef, radius: number): Path2D {
    let path: Path2D
    if (el.behavior === 'time_slow') {
      path = Path2D.circle(PHYSICS_CONSTANTS.TIME_SLOW_RADIUS_PX, {
        stroke: { width: 1.5, units: 'px', color: '#818CF866' },
      })
    } else if (el.behavior === 'gravity_well') {
      path = Path2D.circle(radius + 16, {
        stroke: { width: 2, units: 'px', color: '#A855F7AA' },
      })
    } else if (el.behavior === 'repel') {
      path = Path2D.circle(radius + 12, {
        stroke: { width: 1.5, units: 'px', color: '#F9731688' },
      })
    } else if (el.behavior === 'unstable') {
      path = Path2D.circle(radius + 8, {
        stroke: { width: 2.5, units: 'px', color: '#EF4444CC' },
      })
    } else if (el.behavior === 'chain_spark') {
      path = Path2D.line(buildArcPoints(radius + 7, 0, Math.PI * 1.4, 12), {
        width: 2.5,
        units: 'px',
        color: '#FACC15DD',
        cap: 'round',
      })
    } else if (el.behavior === 'orbit') {
      path = Path2D.line(buildArcPoints(radius + 9, 0, Math.PI * 1.25, 14), {
        width: 2,
        units: 'px',
        color: '#38BDF8CC',
        cap: 'round',
      })
    } else {
      path = Path2D.line(buildArcPoints(radius + 5, 0, Math.PI * 0.9, 12), {
        width: 1.8,
        units: 'px',
        color: el.color_secondary,
        cap: 'round',
      })
    }
    path.z = 2
    return path
  }

  private destroyBody(body: ColliderBody): void {
    this.dbgBodyOverlays.delete(body.instanceId)
    this.input.releaseBodyById(body.instanceId)
    this.nodeToBody.delete(body.root)
    const idx = this.bodies.indexOf(body)
    if (idx !== -1) {
      this.bodies.splice(idx, 1)
    }
    this.clearGentlePairsFor(body.instanceId)
    this.scene.remove(body.root)
    body.root.destroy()
  }

  private clearGentlePairsFor(instanceId: number): void {
    for (const [key, pair] of this.gentlePairs.entries()) {
      if (pair.bodyAId === instanceId || pair.bodyBId === instanceId) {
        if (pair.arcPath) {
          this.scene.remove(pair.arcPath)
          pair.arcPath.destroy()
        }
        this.gentlePairs.delete(key)
      }
    }
  }

  private isImmune(body: ColliderBody, nowMs: number): boolean {
    return nowMs - body.bornAtMs < PHYSICS_CONSTANTS.NEWBORN_IMMUNITY_MS
  }

  private handleBodyEnter(
    bodyA: ColliderBody,
    otherNode: Node2D,
    contact?: { point?: { x: number; y: number }; speed?: number },
  ): void {
    const bodyB = this.nodeToBody.get(otherNode)
    if (this.hudDebugHitboxes.value && (!bodyB || bodyA.instanceId < bodyB.instanceId)) {
      const pA = bodyA.root.position
      const pO = otherNode.position
      const cPt = contact?.point
      const cSpd = contact?.speed ?? 0
      console.log(
        `[ENTER] ${bodyA.element.code}(id=${bodyA.instanceId}) pos=(${Math.round(pA.x)},${Math.round(pA.y)}) hit ${otherNode.name ?? 'unknown'} otherPos=(${Math.round(pO.x)},${Math.round(pO.y)}) cPt=(${cPt ? `${Math.round(cPt.x)},${Math.round(cPt.y)}` : 'none'}) spd=${Math.round(cSpd)}`,
      )
    }

    if (!bodyB) return
    // Deduplicate symmetric pair collision callbacks.
    if (bodyA.instanceId >= bodyB.instanceId) return
    if (bodyA.inPlasma || bodyB.inPlasma) return

    const nowMs = Date.now()
    const behaviorCb = this.getBehaviorCallbacks()

    // Trigger chain_spark on contact (respects per-body 1.5s cooldown & TTL=2).
    if (bodyA.element.behavior === 'chain_spark') {
      triggerChainSpark(bodyA, bodyB, this.bodies, nowMs, behaviorCb)
    }
    if (bodyB.element.behavior === 'chain_spark') {
      triggerChainSpark(bodyB, bodyA, this.bodies, nowMs, behaviorCb)
    }

    const physA = bodyA.root.get(Physics2D)
    const physB = bodyB.root.get(Physics2D)
    const va = physA ? physA.velocity : { x: 0, y: 0 }
    const vb = physB ? physB.velocity : { x: 0, y: 0 }
    const dvx = va.x - vb.x
    const dvy = va.y - vb.y
    const relSpeed = Math.max(contact?.speed ?? 0, Math.sqrt(dvx * dvx + dvy * dvy))

    const midX = (bodyA.root.position.x + bodyB.root.position.x) * 0.5
    const midY = (bodyA.root.position.y + bodyB.root.position.y) * 0.5

    // High-energy impact synthesis (>= 600 px/s): enqueue for updateBefore() instead of disabling Physics2D inside Box2D enter callback.
    if (
      relSpeed >= PHYSICS_CONSTANTS.V_IMPACT &&
      !this.isImmune(bodyA, nowMs) &&
      !this.isImmune(bodyB, nowMs) &&
      this.plasmas.length < PHYSICS_CONSTANTS.MAX_PARALLEL_PLASMAS
    ) {
      const alreadyQueued = this.pendingImpactPlasmas.some(
        (item) =>
          (item.bodyA.instanceId === bodyA.instanceId && item.bodyB.instanceId === bodyB.instanceId) ||
          (item.bodyA.instanceId === bodyB.instanceId && item.bodyB.instanceId === bodyA.instanceId),
      )
      if (!alreadyQueued) {
        let chainSparkSourceId: string | null = null
        if (nowMs <= bodyA.sparkBoostedUntilMs && bodyA.sparkSourceElementId) {
          chainSparkSourceId = bodyA.sparkSourceElementId
        } else if (nowMs <= bodyB.sparkBoostedUntilMs && bodyB.sparkSourceElementId) {
          chainSparkSourceId = bodyB.sparkSourceElementId
        }
        this.pendingImpactPlasmas.push({ bodyA, bodyB, chainSparkSourceId })
      }
      return
    }

    // Idle bounce feedback: soft spark + tick + clink + clear onboarding hint in first 30 seconds.
    if (relSpeed >= 70) {
      this.spawnShockwave(midX, midY, '#94A3B8', 8, 1.8, 160)
      this.vibrate('tick')
      this.audio.playSfx('clink')
      if (
        !bodyA.isDragging &&
        !bodyB.isDragging &&
        this.progression.getState().discoveredOrder.length < 7 &&
        nowMs - this.lastIdleHintMs >= IDLE_HINT_COOLDOWN_MS
      ) {
        this.lastIdleHintMs = nowMs
        this.showBanner('Удержи рядом для мягкого синтеза или брось сильнее!', 2200)
      }
    }
  }

  private startPlasma(
    bodyA: ColliderBody,
    bodyB: ColliderBody,
    condition: Condition,
    chainSparkSourceId: string | null = null,
  ): void {
    if (this.plasmas.length >= PHYSICS_CONSTANTS.MAX_PARALLEL_PLASMAS) return
    if (bodyA.inPlasma || bodyB.inPlasma) return

    bodyA.inPlasma = true
    bodyB.inPlasma = true
    this.input.releaseBodyById(bodyA.instanceId)
    this.input.releaseBodyById(bodyB.instanceId)
    bodyA.isDragging = false
    bodyB.isDragging = false
    this.clearGentlePairsFor(bodyA.instanceId)
    this.clearGentlePairsFor(bodyB.instanceId)

    const physA = bodyA.root.get(Physics2D)
    const physB = bodyB.root.get(Physics2D)
    if (physA) physA.enabled = false
    if (physB) physB.enabled = false

    const posA = bodyA.root.position
    const posB = bodyB.root.position
    const [cx, cy] = clampPointToChamber(
      (posA.x + posB.x) * 0.5,
      (posA.y + posB.y) * 0.5,
      26,
      this.bounds,
    )

    const ringColor =
      condition === 'impact'
        ? '#F97316'
        : condition === 'centrifuge'
          ? '#A855F7'
          : '#38BDF8'

    const glowSprite = new Sprite({
      texture: this.atlas.glow,
      size: [92, 92],
      color: ringColor,
      opacity: 0.72,
      position: [cx, cy],
    })
    glowSprite.z = 5

    const ringPath = Path2D.line(buildArcPoints(32, 0, Math.PI * 1.45), {
      width: 3.5,
      units: 'px',
      color: ringColor,
      cap: 'round',
    })
    ringPath.position = [cx, cy]
    ringPath.z = 6

    this.scene.add(glowSprite, ringPath)
    this.vibrate('light')
    this.audio.playSfx('charge')

    const plasma: PlasmaSynthesis = {
      id: this.nextPlasmaId++,
      bodyA,
      bodyB,
      condition,
      x: cx,
      y: cy,
      elapsedMs: 0,
      resolved: null,
      resolveDone: false,
      ringPath,
      glowSprite,
      phase: 0,
      chainSparkSourceId,
    }
    this.plasmas.push(plasma)

    void this.reactionEngine
      .resolve(bodyA.element, bodyB.element, condition)
      .then((res) => {
        plasma.resolved = res
        plasma.resolveDone = true
      })
      .catch(() => {
        plasma.resolved = this.reactionEngine.resolveOfflineOnly(
          bodyA.element,
          bodyB.element,
          condition,
        )
        plasma.resolveDone = true
      })
  }

  private scaleBodyVisuals(body: ColliderBody, shrink: number): void {
    body.shapeSprite.scale = [shrink, shrink]
    body.glowSprite.scale = [shrink, shrink]
    body.auraPath.scale = [shrink, shrink]
    body.codeLabel.scale = [shrink, shrink]
    body.nameLabel.scale = [shrink, shrink]
    body.nameLabel.position = [0, -(body.radius + 12) * shrink]
  }

  private updatePlasmas(dt: number): void {
    const dtMs = dt * 1000
    for (let i = this.plasmas.length - 1; i >= 0; i--) {
      const p = this.plasmas[i]
      p.elapsedMs += dtMs
      p.phase += dt * 9.5

      const t = Math.min(1, p.elapsedMs / PHYSICS_CONSTANTS.PLASMA_MIN_DURATION_MS)
      const orbitR = (1 - t) * 26 + 4
      const aAngle = p.phase
      const bAngle = p.phase + Math.PI

      p.bodyA.root.position = [
        p.x + Math.cos(aAngle) * orbitR,
        p.y + Math.sin(aAngle) * orbitR,
      ]
      p.bodyB.root.position = [
        p.x + Math.cos(bAngle) * orbitR,
        p.y + Math.sin(bAngle) * orbitR,
      ]
      const shrink = Math.max(0.25, 1 - t * 0.7)
      this.scaleBodyVisuals(p.bodyA, shrink)
      this.scaleBodyVisuals(p.bodyB, shrink)

      const ringR = 24 + Math.sin(p.phase * 1.3) * 6
      p.ringPath.points = buildArcPoints(ringR, p.phase, p.phase + Math.PI * 1.45)

      if (p.elapsedMs >= PHYSICS_CONSTANTS.PLASMA_MIN_DURATION_MS && p.resolveDone && p.resolved) {
        this.completePlasma(p, i)
      }
    }
  }

  private completePlasma(plasma: PlasmaSynthesis, index: number): void {
    this.plasmas.splice(index, 1)
    this.scene.remove(plasma.ringPath, plasma.glowSprite)
    plasma.ringPath.destroy()
    plasma.glowSprite.destroy()

    const result = plasma.resolved!
    const aEl = plasma.bodyA.element
    const bEl = plasma.bodyB.element
    const spawnX = plasma.x
    const spawnY = plasma.y

    this.destroyBody(plasma.bodyA)
    this.destroyBody(plasma.bodyB)

    // Spawn resulting element with gentle pop impulse and 800ms newborn immunity.
    const popAngle = (plasma.id * 1.7) % (Math.PI * 2)
    this.spawnElement(
      result.element,
      spawnX,
      spawnY,
      Math.cos(popAngle) * 75,
      Math.sin(popAngle) * 75,
    )
    this.spawnShockwave(spawnX, spawnY, result.element.color_primary, 20, 2.8, 280)

    if (plasma.condition === 'centrifuge') {
      this.emitPhysicsEvent({
        type: 'centrifuge_merged',
        aId: aEl.id,
        bId: bEl.id,
        resultElementId: result.element.id,
      })
    }

    if (plasma.chainSparkSourceId) {
      this.emitPhysicsEvent({
        type: 'chain_impact',
        sparkElementId: plasma.chainSparkSourceId,
        resultElementId: result.element.id,
      })
    }

    const update = this.progression.recordDiscovery(result, aEl, bEl)
    this.persistProgression()
    this.refreshHudFromProgression()

    if (update.completedQuest) {
      this.vibrate('success')
      this.audio.playSfx('discover')
      this.showBanner(`Квест выполнен: ${update.completedQuest.title}! (+${update.resonanceDelta}%)`, 3000)
    } else if (update.isNewElement) {
      this.vibrate('success')
      this.audio.playSfx('discover')
      this.showBanner(`Открыт элемент: ${result.element.name} (${result.element.code})`, 2600)
    } else {
      this.vibrate('medium')
      this.audio.playSfx('clink')
      this.showBanner(`Синтез: ${result.element.name}`, 1400)
    }

    if (update.readyForCollapse && !update.snapshot.collapsedOnce) {
      this.startCollapseSequence()
    }
  }

  private updateGentlePairs(dt: number, nowMs: number): void {
    const dtMs = dt * 1000
    const seenKeys = new Set<string>()

    if (this.plasmas.length < PHYSICS_CONSTANTS.MAX_PARALLEL_PLASMAS) {
      for (let i = 0; i < this.bodies.length; i++) {
        const a = this.bodies[i]
        if (a.inPlasma || this.isImmune(a, nowMs)) continue
        for (let j = i + 1; j < this.bodies.length; j++) {
          const b = this.bodies[j]
          if (b.inPlasma || this.isImmune(b, nowMs)) continue

          // Gentle synthesis requires deliberate player hold (at least one body dragged).
          if (!a.isDragging && !b.isDragging) continue

          const posA = a.root.position
          const posB = b.root.position
          const dx = posB.x - posA.x
          const dy = posB.y - posA.y
          const zoneR = (a.radius + b.radius) * PHYSICS_CONSTANTS.GENTLE_ZONE_MULTIPLIER
          if (dx * dx + dy * dy > zoneR * zoneR) continue

          const physA = a.root.get(Physics2D)
          const physB = b.root.get(Physics2D)
          const va = physA ? physA.velocity : { x: 0, y: 0 }
          const vb = physB ? physB.velocity : { x: 0, y: 0 }
          const relSpeed = Math.sqrt((va.x - vb.x) ** 2 + (va.y - vb.y) ** 2)
          if (relSpeed >= PHYSICS_CONSTANTS.V_GENTLE) continue

          const key = makePairKey(a.instanceId, b.instanceId)
          seenKeys.add(key)

          let pair = this.gentlePairs.get(key)
          if (!pair) {
            pair = {
              key,
              bodyAId: a.instanceId,
              bodyBId: b.instanceId,
              elapsedMs: 0,
              outOfZoneMs: 0,
              arcPath: null,
            }
            this.gentlePairs.set(key, pair)
          }

          pair.elapsedMs += dtMs
          pair.outOfZoneMs = 0

          // Draw charging arc starting at 80ms up to 450ms.
          if (pair.elapsedMs >= PHYSICS_CONSTANTS.GENTLE_ARC_START_MS) {
            const progress = Math.min(
              1,
              (pair.elapsedMs - PHYSICS_CONSTANTS.GENTLE_ARC_START_MS) /
                (PHYSICS_CONSTANTS.GENTLE_HOLD_MS - PHYSICS_CONSTANTS.GENTLE_ARC_START_MS),
            )
            const midX = (posA.x + posB.x) * 0.5
            const midY = (posA.y + posB.y) * 0.5
            const arcR = (a.radius + b.radius) * 0.62
            const sweep = Math.max(0.2, progress * Math.PI * 2)

            if (!pair.arcPath) {
              pair.arcPath = Path2D.line(buildArcPoints(arcR, Math.PI * 0.5, Math.PI * 0.5 - sweep), {
                width: 3,
                units: 'px',
                color: '#38BDF8EE',
                cap: 'round',
              })
              pair.arcPath.z = 5
              this.scene.add(pair.arcPath)
              this.vibrate('tick')
            } else {
              pair.arcPath.points = buildArcPoints(arcR, Math.PI * 0.5, Math.PI * 0.5 - sweep)
            }
            pair.arcPath.position = [midX, midY]
          }

          if (pair.elapsedMs >= PHYSICS_CONSTANTS.GENTLE_HOLD_MS) {
            if (pair.arcPath) {
              this.scene.remove(pair.arcPath)
              pair.arcPath.destroy()
              pair.arcPath = null
            }
            this.gentlePairs.delete(key)
            this.startPlasma(a, b, 'gentle')
            return
          }
        }
      }
    }

    // Apply 50ms hysteresis before discarding broken gentle pairs.
    for (const [key, pair] of this.gentlePairs.entries()) {
      if (seenKeys.has(key)) continue
      pair.outOfZoneMs += dtMs
      if (pair.outOfZoneMs >= PHYSICS_CONSTANTS.GENTLE_HYSTERESIS_MS) {
        if (pair.arcPath) {
          this.scene.remove(pair.arcPath)
          pair.arcPath.destroy()
        }
        this.gentlePairs.delete(key)
      }
    }
  }

  private triggerVortexBurst(): void {
    if (this.vortex.activeRemainingMs > 0 || this.vortex.cooldownRemainingMs > 0) {
      return
    }
    this.vortex.activeRemainingMs = PHYSICS_CONSTANTS.CENTRIFUGE_BURST_MS
    this.vortex.mergesInCycle = 0
    this.vortex.bestPairKey = null
    this.vortex.bestPairAId = null
    this.vortex.bestPairBId = null
    this.vortex.bestPairContactMs = 0

    const centerX = (this.bounds.left + this.bounds.right) * 0.5
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
    this.vortex.ringPath = Path2D.line(buildArcPoints(96, 0, Math.PI * 1.65), {
      width: 3,
      units: 'px',
      color: '#A855F7CC',
      cap: 'round',
    })
    this.vortex.ringPath.position = [centerX, centerY]
    this.vortex.ringPath.z = 2
    this.scene.add(this.vortex.ringPath)

    this.vibrate('medium')
    this.audio.playSfx('vortex')
    this.showBanner('Вихрь активирован!', 1200)
  }

  private updateVortex(dt: number, nowMs: number): void {
    const dtMs = dt * 1000
    if (this.vortex.activeRemainingMs > 0) {
      this.vortex.activeRemainingMs = Math.max(0, this.vortex.activeRemainingMs - dtMs)
      this.vortex.phase += dt * 7.5

      const centerX = (this.bounds.left + this.bounds.right) * 0.5
      const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
      if (this.vortex.ringPath) {
        const r = 72 + Math.sin(this.vortex.phase * 1.5) * 18
        this.vortex.ringPath.points = buildArcPoints(r, this.vortex.phase, this.vortex.phase + Math.PI * 1.6)
      }

      // Apply tangential + centripetal swirl to all free bodies.
      for (const body of this.bodies) {
        if (body.inPlasma || body.isDragging) continue
        const phys = body.root.get(Physics2D)
        if (!phys) continue
        const pos = body.root.position
        const dx = centerX - pos.x
        const dy = centerY - pos.y
        const dist = Math.sqrt(dx * dx + dy * dy) || 1
        const nx = dx / dist
        const ny = dy / dist
        const tx = -ny
        const ty = nx

        const vel = phys.velocity
        const pull = 560 * dt
        const swirl = 420 * dt
        phys.velocity = clampVelocityVec(
          vel.x + nx * pull + tx * swirl,
          vel.y + ny * pull + ty * swirl,
        )
        phys.awake = true
      }

      // Track best pair in the core; merge at most 1 pair per burst cycle.
      if (
        this.vortex.mergesInCycle < PHYSICS_CONSTANTS.CENTRIFUGE_MAX_MERGES_PER_CYCLE &&
        this.plasmas.length < PHYSICS_CONSTANTS.MAX_PARALLEL_PLASMAS
      ) {
        let closestA: ColliderBody | null = null
        let closestB: ColliderBody | null = null
        let closestDistSq = Infinity

        for (let i = 0; i < this.bodies.length; i++) {
          const a = this.bodies[i]
          if (a.inPlasma || this.isImmune(a, nowMs)) continue
          const pa = a.root.position
          if ((pa.x - centerX) ** 2 + (pa.y - centerY) ** 2 > VORTEX_CORE_RADIUS_PX ** 2) continue

          for (let j = i + 1; j < this.bodies.length; j++) {
            const b = this.bodies[j]
            if (b.inPlasma || this.isImmune(b, nowMs)) continue
            const pb = b.root.position
            const dx = pb.x - pa.x
            const dy = pb.y - pa.y
            const maxTouch = (a.radius + b.radius) * 1.45
            const dSq = dx * dx + dy * dy
            if (dSq <= maxTouch * maxTouch && dSq < closestDistSq) {
              closestDistSq = dSq
              closestA = a
              closestB = b
            }
          }
        }

        if (closestA && closestB) {
          const key = makePairKey(closestA.instanceId, closestB.instanceId)
          if (this.vortex.bestPairKey === key) {
            this.vortex.bestPairContactMs += dtMs
          } else {
            this.vortex.bestPairKey = key
            this.vortex.bestPairAId = closestA.instanceId
            this.vortex.bestPairBId = closestB.instanceId
            this.vortex.bestPairContactMs = dtMs
          }

          if (this.vortex.bestPairContactMs >= VORTEX_MERGE_CONTACT_MS) {
            this.vortex.mergesInCycle += 1
            this.startPlasma(closestA, closestB, 'centrifuge')
          }
        }
      }

      const secLeft = (this.vortex.activeRemainingMs / 1000).toFixed(1)
      this.hudVortexLabel.value = `Вихрь ${secLeft}с`

      if (this.vortex.activeRemainingMs <= 0) {
        if (this.vortex.ringPath) {
          this.scene.remove(this.vortex.ringPath)
          this.vortex.ringPath.destroy()
          this.vortex.ringPath = null
        }
        this.vortex.cooldownRemainingMs = PHYSICS_CONSTANTS.CENTRIFUGE_COOLDOWN_MS
      }
      return
    }

    if (this.vortex.cooldownRemainingMs > 0) {
      this.vortex.cooldownRemainingMs = Math.max(0, this.vortex.cooldownRemainingMs - dtMs)
      if (this.vortex.cooldownRemainingMs <= 0) {
        this.hudVortexLabel.value = 'Вихрь'
      } else {
        this.hudVortexLabel.value = `КД ${(this.vortex.cooldownRemainingMs / 1000).toFixed(1)}с`
      }
    }
  }

  private triggerOverheatShake(): void {
    this.shake.trigger(11, 0.3)
    this.vibrate('medium')
    for (let i = 0; i < this.bodies.length; i++) {
      const body = this.bodies[i]
      if (body.inPlasma || body.isDragging) continue
      const phys = body.root.get(Physics2D)
      if (!phys) continue
      const angle = i * 1.37 + 0.35
      const vel = phys.velocity
      phys.velocity = clampVelocityVec(
        vel.x + Math.cos(angle) * 420,
        vel.y + Math.sin(angle) * 420,
      )
      phys.awake = true
    }
    this.emitPhysicsEvent({ type: 'overheat_shake' })
  }

  private resetChamber(): void {
    this.hitStop.reset()
    this.input.cancelAll()
    this.pendingImpactPlasmas = []

    // Destroy active plasmas
    for (const p of this.plasmas) {
      this.scene.remove(p.ringPath, p.glowSprite)
      p.ringPath.destroy()
      p.glowSprite.destroy()
    }
    this.plasmas = []

    // Destroy all bodies
    while (this.bodies.length > 0) {
      this.destroyBody(this.bodies[0])
    }

    // Stop vortex if active
    if (this.vortex.ringPath) {
      this.scene.remove(this.vortex.ringPath)
      this.vortex.ringPath.destroy()
      this.vortex.ringPath = null
    }
    this.vortex.activeRemainingMs = 0
    this.vortex.cooldownRemainingMs = 0
    this.hudVortexLabel.value = 'Вихрь'

    this.motion.recenter()
    this.progression.resetFlaskOnly()
    this.spawnStarters()
    this.refreshHudFromProgression()
    this.vibrate('light')
    this.showBanner('Колба сброшена (Кодекс сохранён)', 1800)
  }

  private emitPhysicsEvent(event: PhysicsEvent): void {
    const update = this.progression.recordPhysicsEvent(event)
    if (update.resonanceDelta > 0 || update.completedQuest) {
      this.persistProgression()
      this.refreshHudFromProgression()
      if (update.completedQuest) {
        this.vibrate('success')
        this.audio.playSfx('discover')
        this.showBanner(`Квест выполнен: ${update.completedQuest.title}!`, 3000)
      }
      if (update.readyForCollapse && !update.snapshot.collapsedOnce) {
        this.startCollapseSequence()
      }
    }
  }

  private spawnShockwave(
    x: number,
    y: number,
    color: string,
    baseRadius: number,
    growToScale: number,
    durationMs: number,
  ): void {
    const ring = Path2D.circle(baseRadius, {
      position: [x, y],
      stroke: { width: 2.5, units: 'px', color },
    })
    ring.z = 7
    this.scene.add(ring)
    this.effects.push({
      node: ring,
      remainingMs: durationMs,
      totalMs: durationMs,
      initialScale: 1,
      growToScale,
    })
  }

  private spawnLightning(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
  ): void {
    const bolt = Path2D.line(buildLightningPoints(x1, y1, x2, y2), {
      width: 2.8,
      units: 'px',
      color,
      cap: 'round',
      join: 'round',
    })
    bolt.z = 7
    this.scene.add(bolt)
    this.effects.push({
      node: bolt,
      remainingMs: 220,
      totalMs: 220,
      initialScale: 1,
      growToScale: 1,
    })
  }

  private updateEffects(dt: number): void {
    const dtMs = dt * 1000
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i]
      fx.remainingMs -= dtMs
      if (fx.remainingMs <= 0) {
        this.scene.remove(fx.node)
        fx.node.destroy()
        this.effects.splice(i, 1)
        continue
      }
      const progress = 1 - fx.remainingMs / fx.totalMs
      const sc = fx.initialScale + (fx.growToScale - fx.initialScale) * progress
      fx.node.scale = [sc, sc]
    }
  }

  private getBehaviorCallbacks(): BehaviorCallbacks {
    return {
      onPhysicsEvent: (event) => this.emitPhysicsEvent(event),
      onDetonateBody: (body) => {
        const pos = body.root.position
        this.spawnShockwave(pos.x, pos.y, '#EF4444', body.radius, 5.2, 320)
        this.shake.trigger(13, 0.32)
        this.vibrate('heavy')
        this.audio.playSfx('boom')
        this.destroyBody(body)
      },
      onSparkLightning: (x1, y1, x2, y2, color) => {
        this.spawnLightning(x1, y1, x2, y2, color)
      },
      onVibrate: (style) => this.vibrate(style),
    }
  }

  private handleDebugTouch(info: {
    worldX: number
    worldY: number
    s2wX: number
    s2wY: number
    hitName: string | null
    nearestDist: number
  }): void {
    if (!this.hudDebugHitboxes.value) return

    if (!this.dbgTouchWorldMarker) {
      this.dbgTouchWorldMarker = Path2D.circle(8, {
        stroke: { width: 2.5, units: 'px', color: '#EC4899FF' },
      })
      this.dbgTouchWorldMarker.z = 11
      this.scene.add(this.dbgTouchWorldMarker)
    }
    this.dbgTouchWorldMarker.visible = true
    this.dbgTouchWorldMarker.position = [info.worldX, info.worldY]

    if (!this.dbgTouchS2wMarker) {
      this.dbgTouchS2wMarker = Path2D.circle(13, {
        stroke: { width: 2, units: 'px', color: '#06B6D4FF' },
      })
      this.dbgTouchS2wMarker.z = 11
      this.scene.add(this.dbgTouchS2wMarker)
    }
    this.dbgTouchS2wMarker.visible = true
    this.dbgTouchS2wMarker.position = [info.s2wX, info.s2wY]

    const physHit = Physics2D.overlapPoint([info.worldX, info.worldY])
    let maxDrift = 0
    for (const body of this.bodies) {
      if (body.inPlasma) continue
      const rPos = body.root.position
      const sWorld = body.shapeSprite.worldPosition
      const drift = Math.hypot(sWorld.x - rPos.x, sWorld.y - rPos.y)
      if (drift > maxDrift) {
        maxDrift = drift
      }
    }

    console.log(
      `[DBG_TOUCH] w=(${info.worldX.toFixed(1)},${info.worldY.toFixed(1)}) s2w=(${info.s2wX.toFixed(1)},${info.s2wY.toFixed(1)}) hit=${info.hitName ?? 'NONE'} physHit=${physHit?.name ?? 'null'} d=${info.nearestDist} maxDrift=${maxDrift.toFixed(2)}`,
    )

    const msg = `T w(${Math.round(info.worldX)},${Math.round(info.worldY)}) hit=${info.hitName ?? 'NONE'} p=${physHit?.name ?? 'null'} d=${info.nearestDist}`
    this.showBanner(msg, 3500)
  }

  private toggleDebugHitboxes(): void {
    const next = !this.hudDebugHitboxes.value
    this.hudDebugHitboxes.value = next
    for (const pair of this.dbgBodyOverlays.values()) {
      pair.phys.visible = next
      pair.grab.visible = next
    }
    if (this.dbgWallsPath) this.dbgWallsPath.visible = next
    if (this.dbgTouchWorldMarker) this.dbgTouchWorldMarker.visible = next
    if (this.dbgTouchS2wMarker) this.dbgTouchS2wMarker.visible = next
  }

  private attachHud(): void {
    this.codexModal = createCodexModal(this.seed)
    this.collapseModal = createCollapseModal({
      onShare: (result) => {
        void shareCollapseCard(result)
      },
      onSandbox: () => {
        this.progression.markSandboxMode()
        this.persistProgression()
        this.resetChamber()
        this.showBanner('Свободная песочница открыта!', 2200)
      },
    })

    // Top bar: active quest + visual Resonance bar (0..100%) + Codex & Sound buttons
    const questText = UIText(() => this.hudQuest.value)
      .named('hud_quest')
      .style({
        fontSize: 12,
        color: '#F8FAFC',
        fontWeight: 'bold',
      })

    const resonanceFill = UIBox().style({
      height: 6,
      width: () => `${this.hudResonancePct.value}%`,
      backgroundColor: () => (this.hudResonancePct.value >= 100 ? '#FACC15' : '#38BDF8'),
      borderRadius: 4,
    })

    const resonanceTrack = UIBox(resonanceFill).style({
      height: 6,
      backgroundColor: '#1E293B',
      borderRadius: 4,
      alignItems: 'flex-start',
      justifyContent: 'flex-start',
    })

    const codexBtn = UIButton(
      UIText('Кодекс').style({ fontSize: 11, color: '#FFFFFF', fontWeight: 'bold' }),
    )
      .named('btn_codex')
      .style({
        backgroundColor: '#1D4ED8',
        padding: 6,
        borderRadius: 8,
      })
      .onClick(() => {
        this.input.cancelAll()
        this.codexModal.open(this.progression.getState())
      })

    const soundBtn = UIButton(
      UIText(() => this.hudSoundLabel.value).style({ fontSize: 11, color: '#E2E8F0' }),
    )
      .named('btn_sound')
      .style({
        backgroundColor: '#334155',
        padding: 6,
        borderRadius: 8,
      })
      .onClick(() => {
        const enabled = this.audio.toggleSound()
        this.hudSoundLabel.value = enabled ? 'Звук' : 'Тихо'
      })

    const dbgBtn = UIButton(
      UIText(() => (this.hudDebugHitboxes.value ? 'DBG:ON' : 'DBG')).style({
        fontSize: 11,
        color: '#FFFFFF',
        fontWeight: 'bold',
      }),
    )
      .named('btn_dbg')
      .style({
        backgroundColor: () => (this.hudDebugHitboxes.value ? '#16A34A' : '#475569'),
        padding: 6,
        borderRadius: 8,
      })
      .onClick(() => this.toggleDebugHitboxes())

    const statusRow = UIRow(
      UIText(() => this.hudResonance.value)
        .named('hud_resonance')
        .style({ fontSize: 11, color: '#38BDF8' }),
      UIText(() => this.hudFps.value)
        .named('hud_fps')
        .style({ fontSize: 11, color: '#94A3B8' }),
      codexBtn,
      soundBtn,
      dbgBtn,
    ).style({ gap: 6, alignItems: 'center' })

    const topPanel = UIWidget(
      UIColumn(questText, resonanceTrack, statusRow).style({
        gap: 6,
        backgroundColor: '#0F172AE0',
        padding: 10,
        borderRadius: 12,
      }),
    ).style({
      left: 16,
      right: 16,
      top: 36,
    })

    // Floating status/hint banner
    const banner = UIWidget(
      UIText(() => this.hudBanner.value)
        .named('hud_banner')
        .style({
          fontSize: 12,
          color: '#FEF08A',
          backgroundColor: '#0F172ACC',
          padding: 6,
          borderRadius: 8,
        }),
    ).style({
      left: 24,
      right: 24,
      top: 124,
      opacity: () => (this.hudBanner.value.length > 0 ? 1 : 0),
    })

    // Bottom bar: quick spawn buttons for discovered elements + Vortex + Reset + Collapse trigger
    const spawnDock = UIScrollable(
      UIRow(() =>
        this.dockElements.value.map((el) =>
          UIButton(
            UIRow(
              UIText(el.code).style({
                fontSize: 11,
                fontWeight: 'bold',
                color: el.color_secondary,
              }),
              UIText(el.name).style({
                fontSize: 11,
                color: '#FFFFFF',
              }),
            ).style({ gap: 4 }),
          )
            .named(`dock_${el.id}`)
            .style({
              backgroundColor: '#1E293BE6',
              padding: 8,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: el.color_primary,
            })
            .onClick(() => {
              const cx = (this.bounds.left + this.bounds.right) * 0.5
              const cy = (this.bounds.top + this.bounds.bottom) * 0.5
              const jitterX = ((this.nextInstanceId * 29) % 80) - 40
              const jitterY = ((this.nextInstanceId * 19) % 60) - 30
              this.spawnElement(el, cx + jitterX, cy + jitterY, 0, 20)
              this.vibrate('tick')
              this.audio.playSfx('clink')
            }),
        ),
      ).style({ gap: 6 }),
    ).style({
      scrollDirection: 'horizontal',
      height: 38,
    })

    const vortexBtn = UIButton(
      UIText(() => this.hudVortexLabel.value).style({
        fontSize: 13,
        color: '#FFFFFF',
        fontWeight: 'bold',
      }),
    )
      .named('btn_vortex')
      .style({
        backgroundColor: '#7C3AED',
        padding: 10,
        borderRadius: 10,
      })
      .onClick(() => this.triggerVortexBurst())

    const resetBtn = UIButton(
      UIText('Сброс').style({
        fontSize: 13,
        color: '#FFFFFF',
      }),
    )
      .named('btn_reset')
      .style({
        backgroundColor: '#334155',
        padding: 10,
        borderRadius: 10,
      })
      .onClick(() => this.resetChamber())

    const collapseBtn = UIButton(
      UIText('КОЛЛАПС!').style({
        fontSize: 13,
        color: '#0F172A',
        fontWeight: 'bold',
      }),
    )
      .named('btn_collapse')
      .style({
        backgroundColor: '#FACC15',
        padding: 10,
        borderRadius: 10,
        opacity: () => (this.hudCollapseReady.value ? 1 : 0),
      })
      .onClick(() => this.startCollapseSequence())

    const bottomBar = UIWidget(
      UIColumn(
        spawnDock,
        UIRow(vortexBtn, resetBtn, collapseBtn).style({ gap: 10 }),
      ).style({ gap: 8 }),
    ).style({
      left: 16,
      right: 16,
      bottom: 20,
    })

    this.scene.widgets.append(
      topPanel,
      banner,
      bottomBar,
      this.codexModal.modal,
      this.collapseModal.modal,
    )
  }

  private drainPendingImpactPlasmas(): void {
    while (this.pendingImpactPlasmas.length > 0) {
      const pending = this.pendingImpactPlasmas.shift()
      if (!pending) continue
      const { bodyA, bodyB, chainSparkSourceId } = pending
      if (this.plasmas.length >= PHYSICS_CONSTANTS.MAX_PARALLEL_PLASMAS) continue
      if (bodyA.inPlasma || bodyB.inPlasma) continue
      if (!this.bodies.includes(bodyA) || !this.bodies.includes(bodyB)) continue

      const midX = (bodyA.root.position.x + bodyB.root.position.x) * 0.5
      const midY = (bodyA.root.position.y + bodyB.root.position.y) * 0.5
      this.hitStop.trigger(PHYSICS_CONSTANTS.HIT_STOP_MS)
      this.shake.trigger(11, 0.28)
      this.vibrate('heavy')
      this.audio.playSfx('boom')
      this.spawnShockwave(midX, midY, '#38BDF8', 22, 2.4, 240)
      this.startPlasma(bodyA, bodyB, 'impact', chainSparkSourceId)
    }
  }

  updateBefore(dt: number): void {
    if (!this.startersSpawned) {
      this.startersSpawned = true
      this.spawnStarters()
    }

    // Controlled Collapse handles its own velocities and visuals in update(dt) without double-stepping.
    if (this.collapse.isActive()) {
      return
    }

    // Hit-stop guard (40ms impact freeze via wall-clock Date.now())
    if (this.hitStop.update()) {
      return
    }

    const nowMs = Date.now()
    const safeDt = Math.min(0.05, Math.max(0.001, dt))

    // Drain impact collisions queued during the previous Box2D step before mutating Physics2D bodies.
    this.drainPendingImpactPlasmas()

    // Feed world gravity and velocity inputs strictly BEFORE Box2D steps.
    Physics2D.gravity = this.motion.getGravityWorld()
    if (this.motion.detectOverheatShake(safeDt)) {
      this.triggerOverheatShake()
    }

    this.input.update(safeDt)
    updateElementBehaviors(this.bodies, safeDt, nowMs, this.getBehaviorCallbacks())
    this.updateVortex(safeDt, nowMs)

    for (const body of this.bodies) {
      if (body.inPlasma) continue
      clampBodyVelocity(body.root)
    }
  }

  update(dt: number): void {
    // 0. Controlled Collapse climax overrides regular simulation
    if (this.collapse.isActive()) {
      const safeDtCollapse = Math.min(0.05, Math.max(0.001, dt))
      this.shake.update(this.scene.camera, safeDtCollapse)
      this.collapse.update(safeDtCollapse, this.bodies, {
        onVibrate: (style) => this.vibrate(style),
        onDiscoverSfx: () => this.audio.playSfx('discover'),
        onBoomSfx: () => this.audio.playSfx('boom'),
        onComplete: (result) => {
          while (this.bodies.length > 0) {
            this.destroyBody(this.bodies[0])
          }
          this.collapseModal.open(result)
        },
      })
      return
    }

    // 1. Hit-stop guard: updateBefore() owns Time.scale transitions so update() never re-toggles it.
    if (this.hitStop.isActive()) {
      this.shake.update(this.scene.camera, 0.016)
      return
    }

    const nowMs = Date.now()
    const safeDt = Math.min(0.05, Math.max(0.001, dt))

    // 2. Post-step gentle synthesis charging & active plasma animation
    this.updateGentlePairs(safeDt, nowMs)
    this.updatePlasmas(safeDt)

    // 3. Emergency tunnel rescue + visual rotation (labels stay upright)
    for (const body of this.bodies) {
      if (body.inPlasma) continue
      clampBodyToChamber(body.root, body.radius, this.bounds)
      body.visualSpinDeg = (body.visualSpinDeg + body.spinRateDegPerSec * safeDt) % 360
      body.shapeSprite.rotation = body.visualSpinDeg

      // Subtle rotation on aura arcs
      if (
        body.element.behavior === 'neutral' ||
        body.element.behavior === 'orbit' ||
        body.element.behavior === 'chain_spark'
      ) {
        body.auraPath.rotation = (body.auraPath.rotation + 45 * safeDt) % 360
      }
    }

    // 4. Transient VFX, Camera2D shake, banner timer & FPS HUD
    this.updateEffects(safeDt)
    this.shake.update(this.scene.camera, safeDt)

    if (this.bannerRemainingMs > 0) {
      this.bannerRemainingMs -= safeDt * 1000
      if (this.bannerRemainingMs <= 0) {
        this.hudBanner.value = ''
      }
    }

    this.fpsFrames += 1
    this.fpsAccumSec += safeDt
    if (this.fpsAccumSec >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccumSec)
      this.fpsFrames = 0
      this.fpsAccumSec = 0
      this.hudFps.value = `${this.currentFps} FPS`
    }
  }
}
