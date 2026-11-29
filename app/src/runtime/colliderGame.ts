// Core Pocket Collider gameplay system (Stage 6-18h):
// - 4 starter elements, fixedRotation bodies (upright Text2D labels), 12-body cap
// - Multitouch drag (+40px offset, 1.45x hitbox, +-12 deg aim-assist) + finger singularity (190ms)
// - 3 synthesis modes: gentle (450ms + 80ms arc + 50ms hysteresis), impact (>=600 px/s + 40ms hit-stop),
//   centrifuge ("Vortex" 3.5s burst / 2s cooldown, max 1 merge per cycle)
// - Synthesis Plasma (max 2 parallel, >=450ms, 800ms newborn immunity) wired to ReactionEngine + ProgressionEngine
// - 6 active behaviors + PhysicsEvent emission + localStorage persistence

import {
  BEHAVIOR_META,
  createProgressionEngine,
  createReactionEngine,
  getCurrentOrder,
  getMutatorById,
  getOnboardingGoal,
  getOrderById,
  getOrderSoftHint,
  getPenaltyScenarioById,
  getQuestCoachStep,
  getStarterElements,
  isFallbackElement,
  JUDGE_PATIENCE,
  judgeOrderWithFallback,
  PHYSICS_CONSTANTS,
  pickMutatorChoices,
  pickPerformanceEffect,
  REACTOR_FEED,
  RESONANCE_RULES,
  resolvePenaltySynthesis,
  STORAGE_KEYS,
  truncateLabel,
  type Condition,
  type ElementDef,
  type JudgeApiResponse,
  type JudgeAttemptContext,
  type MutatorDef,
  type OnboardingStepId,
  type OrderDef,
  type OrderPenaltyResult,
  type PenaltyScenarioDef,
  type PhysicsEvent,
  type ProgressionEngine,
  type QuestDef,
  type ReactionEngine,
  type ReactionTransport,
  type SeedGraphData,
} from '../domain/index'
import { AudioManager } from './audio'
import {
  ORBIT_CENTER_ANCHOR_ID,
  triggerChainSpark,
  updateElementBehaviors,
  type BehaviorCallbacks,
} from './behaviors'
import {
  applyChamberBounds,
  CameraShakeController,
  clampBodyToChamber,
  clampBodyVelocity,
  clampElementRadius,
  clampPointToChamber,
  computeChamberBounds,
  createChamberWalls,
  HitStopController,
} from './chamber'
import { CollapseDirector, shareCollapseCard } from './collapse'
import {
  createElementTrayModal,
  type ElementTrayHandle,
} from './elementTray'
import { TouchInputController } from './input'
import { MotionController } from './motion'
import {
  createJudgeModal,
  createMutatorModal,
  shareJudgeCard,
  type JudgeModalHandle,
  type MutatorModalHandle,
} from './orderOverlays'
import { PerformanceDirector } from './performances'
import {
  createScannerModal,
  type ScanCompletePayload,
  type ScannerModalHandle,
} from './scanner'
import { TE_LAYOUT, TE_MOTION, TE_THEME } from './theme'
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

const SHOW_DEBUG_HUD = false
const ARC_SEGMENTS = 18
const IDLE_HINT_COOLDOWN_MS = 4500
const FREE_FLIGHT_MAX_SPEED = 2400
const SLOT_MAX_RELEASE_SPEED = 340
const VORTEX_CORE_RADIUS_PX = 190
const VORTEX_MERGE_CONTACT_MS = 130
const EARTH_GRAVITY_PX = 980
const DEFAULT_BOUNCE_RESTITUTION = 0.78
const EXPLOSIVE_BOUNCE_RESTITUTION = 0.83
const EXPLOSIVE_BOUNCE_COOLDOWN_MS = 1300
const EXPLOSIVE_BOUNCE_SPEED_CAP = 380
const EXPLOSIVE_BOUNCE_MIN_SPEED = 150
const HEAVY_ANVIL_IMPACT_SPEED = 500
const CONDITION_LABELS_RU: Record<Condition, string> = {
  gentle: 'мягко',
  impact: 'удар',
  centrifuge: 'вихрь',
}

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

function formatMutatorBadgeTag(badge: string): string {
  const trimmed = badge.trim()
  if (!trimmed) return ''
  const stripped = trimmed.replace(/^[^0-9A-Za-z\u0400-\u04FF]+/, '').trim()
  return stripped.length > 0 ? stripped : trimmed
}

export interface ColliderGameOptions {
  seed: SeedGraphData
  atlas: SpriteAtlas
  fonts: FontSet
  bounds: ChamberBounds
  motion: MotionController
  audio: AudioManager
  transport?: ReactionTransport | null
}

export class ColliderGameSystem extends System<'colliderGame', Scene2D> {
  seed!: SeedGraphData
  atlas!: SpriteAtlas
  fonts!: FontSet
  bounds!: ChamberBounds
  motion!: MotionController
  audio!: AudioManager
  transport?: ReactionTransport | null

  private reactionEngine!: ReactionEngine
  private progression!: ProgressionEngine
  private input!: TouchInputController
  private shake!: CameraShakeController
  private hitStop!: HitStopController
  private collapse!: CollapseDirector
  private performance!: PerformanceDirector
  private codexModal!: CodexModalHandle
  private collapseModal!: CollapseModalHandle
  private judgeModal!: JudgeModalHandle
  private mutatorModal!: MutatorModalHandle
  private scannerModal!: ScannerModalHandle
  private elementTrayModal!: ElementTrayHandle
  private topPanelCard: UIColumn | null = null
  private collapseCtaBtn: UIButton | null = null
  private collapsePulseAnim: ReturnType<UIButton['animateTo']> | null = null

  private bodies: ColliderBody[] = []
  private nodeToBody = new Map<Node2D, ColliderBody>()
  private gentlePairs = new Map<string, GentlePairState>()
  private plasmas: PlasmaSynthesis[] = []
  private pendingImpactPlasmas: Array<{
    bodyA: ColliderBody
    bodyB: ColliderBody
    chainSparkSourceId: string | null
    condition?: Condition
  }> = []
  private pendingBounceBoosts: ColliderBody[] = []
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

  // Reactor feed charges, combo streak, quest coach & live visual throttling state
  private feedCharges: number = REACTOR_FEED.MAX_CHARGES
  private feedRechargeAccumMs = 0
  private selectedQuestId: QuestDef['id'] | null = null
  private questRefreshAccumMs = 0
  private liveVisualAccumMs = 0
  private overheatFlashRemainingMs = 0
  private ventHighlighted = false
  private deliverHighlighted = false
  private judgeInFlight = false
  private judgeRequestSeq = 0
  private lastSynthCondition: Condition | null = null
  private modeComboStreak = 0
  private modeComboUntilMs = 0
  private recentElementIds: string[] = []
  private resonance80HintCycle = -1
  private readonly shownPhysicsWowBanners = new Set<'gravity_well' | 'orbit'>()

  // Reactive HUD signals
  private readonly hudQuest = signal('Квест: —')
  private readonly hudQuestStep = signal('')
  private readonly hudGoalMode = signal<'penalty' | 'collapse' | 'onboarding' | 'order'>('onboarding')
  private readonly hudGoalHeader = signal('ОНБОРДИНГ 1/4 · Мягкий синтез')
  private readonly hudGoalPrompt = signal('Вода + Земля → Грязь (держи рядом)')
  private readonly hudOrderPatience = signal<number>(JUDGE_PATIENCE.MAX_LAMPS)
  private readonly hudOnboardingStep = signal<OnboardingStepId | null>('gentle')
  private readonly hudIsScannerOrder = signal(false)
  private readonly hudMutatorBadge = signal('')
  private readonly hudMutatorColor = signal<string>(TE_THEME.accent.amber)
  private readonly hudResonance = signal('Резонанс: 0% | 4 откр.')
  private readonly hudResonancePct = signal(0)
  private readonly hudCollapseReady = signal(false)
  private readonly hudSoundLabel = signal('Звук')
  private readonly hudDebugHitboxes = signal(false)
  private readonly hudBanner = signal('')
  private readonly hudVortexLabel = signal('Вихрь')
  private readonly hudFeedCharges = signal(`⚡ ${REACTOR_FEED.MAX_CHARGES}/${REACTOR_FEED.MAX_CHARGES}`)
  private readonly dockElements = signal<ElementDef[]>([])
  private readonly hudDiscoveredCount = signal(4)
  private readonly recentQuickElement = signal<ElementDef | null>(null)
  private readonly topPanelBottomPx = signal(168)
  private readonly bottomBarClearancePx = signal(136)

  // Thermal-printer 3s flavor toast signals
  private readonly toastVisible = signal(false)
  private readonly toastCode = signal('')
  private readonly toastName = signal('')
  private readonly toastFlavor = signal('')
  private readonly toastAccent = signal<string>(TE_THEME.accent.amber)
  private readonly toastIsNew = signal(false)
  private readonly toastModeTag = signal('')
  private toastRemainingMs = 0

  private bannerRemainingMs = 0
  private dbgWallsPath: Path2D | null = null
  private dbgTouchWorldMarker: Path2D | null = null
  private dbgTouchS2wMarker: Path2D | null = null
  private dbgBodyOverlays = new Map<number, { phys: Path2D; grab: Path2D }>()
  private ventPath: Path2D | null = null
  private ventIconA: Path2D | null = null
  private ventIconB: Path2D | null = null
  private ventSubLabel: Text2D | null = null
  private deliverGatePath: Path2D | null = null
  private deliverIcon: Path2D | null = null
  private deliverGateSubLabel: Text2D | null = null
  private orbitProgressPath: Path2D | null = null
  private orbitTetherPath: Path2D | null = null
  private slowProgressPath: Path2D | null = null
  private overheatFramePath: Path2D | null = null
  private chamberWallNodes: Node2D[] = []
  private chamberLayoutDirty = false
  private measuredScreenW = 0
  private measuredScreenH = 0
  private measuredTopMarginPx: number | undefined = undefined
  private lastBottomBarTopPx = 0
  private lastBottomBarHeightPx = 0
  private readonly handleDeviceResize = (w: number, h: number): void => {
    if (w > 0 && h > 0) {
      this.measuredScreenW = w
      this.measuredScreenH = h
      this.chamberLayoutDirty = true
    }
  }

  onAttach(): void {
    this.shake = new CameraShakeController(0)
    this.hitStop = new HitStopController()
    this.collapse = new CollapseDirector(this.scene, this.bounds, this.atlas)
    this.performance = new PerformanceDirector(this.scene, this.bounds)
    this.hudSoundLabel.value = this.audio.isSoundEnabled() ? 'Звук' : 'Тихо'

    this.measuredScreenW = device.width > 0 ? device.width : 0
    this.measuredScreenH = device.height > 0 ? device.height : 0
    this.chamberWallNodes = createChamberWalls(this.scene, this.bounds)
    device.addEventListener('resize', this.handleDeviceResize)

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

    const centerX = (this.bounds.left + this.bounds.right) * 0.5
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5

    // Pre-allocate right-wall vent slot, left-wall delivery slot, quest progress arcs, and overheat flash frame.
    const [ventX, ventY] = this.getVentSlotCenter()
    this.ventPath = Path2D.roundRect([52, 92], 12, {
      position: [ventX, ventY],
      fill: '#EF444424',
      stroke: { width: 2, units: 'px', color: '#EF444499' },
    })
    this.ventPath.z = 3
    this.ventPath.visible = false

    this.ventIconA = Path2D.line(
      [[-6, -6], [6, 6]],
      { width: 2.6, units: 'px', color: '#F87171CC', cap: 'round' },
      { position: [ventX, ventY + 11], z: 4 },
    )
    this.ventIconA.visible = false

    this.ventIconB = Path2D.line(
      [[-6, 6], [6, -6]],
      { width: 2.6, units: 'px', color: '#F87171CC', cap: 'round' },
      { position: [ventX, ventY + 11], z: 4 },
    )
    this.ventIconB.visible = false

    this.ventSubLabel = new Text2D({
      font: this.fonts.bold,
      text: 'УБРАТЬ',
      fontSize: 8,
      color: '#F87171CC',
      outline: { width: 0.12, color: TE_THEME.text.outline },
      position: [ventX, ventY - 15],
      z: 4,
    })
    this.ventSubLabel.visible = false

    const [deliverX, deliverY] = this.getDeliverSlotCenter()
    this.deliverGatePath = Path2D.roundRect([52, 92], 12, {
      position: [deliverX, deliverY],
      fill: '#4D9E7A28',
      stroke: { width: 2, units: 'px', color: '#4D9E7AAA' },
    })
    this.deliverGatePath.z = 3
    this.deliverGatePath.visible = false

    this.deliverIcon = Path2D.line(
      [[-7, 1], [-2, -4], [7, 6]],
      { width: 2.6, units: 'px', color: TE_THEME.accent.phosphor, cap: 'round', join: 'round' },
      { position: [deliverX, deliverY + 11], z: 4 },
    )
    this.deliverIcon.visible = false

    this.deliverGateSubLabel = new Text2D({
      font: this.fonts.bold,
      text: 'СДАТЬ',
      fontSize: 8,
      color: TE_THEME.accent.phosphor,
      outline: { width: 0.12, color: TE_THEME.text.outline },
      position: [deliverX, deliverY - 15],
      z: 4,
    })
    this.deliverGateSubLabel.visible = false

    this.orbitTetherPath = Path2D.line([[0, 0], [1, 0]], {
      width: 1.8,
      units: 'px',
      color: TE_THEME.behavior.orbit,
      cap: 'round',
    })
    this.orbitTetherPath.z = 2
    this.orbitTetherPath.visible = false

    this.orbitProgressPath = Path2D.line(buildArcPoints(32, 0, Math.PI * 0.5), {
      width: 3.5,
      units: 'px',
      color: TE_THEME.accent.phosphor,
      cap: 'round',
    })
    this.orbitProgressPath.z = 5
    this.orbitProgressPath.visible = false

    this.slowProgressPath = Path2D.line(buildArcPoints(32, 0, Math.PI * 0.5), {
      width: 3.5,
      units: 'px',
      color: TE_THEME.behavior.time_slow,
      cap: 'round',
    })
    this.slowProgressPath.z = 5
    this.slowProgressPath.visible = false

    this.overheatFramePath = Path2D.roundRect([this.bounds.width, this.bounds.height], 24, {
      position: [centerX, centerY],
      stroke: { width: 4, units: 'px', color: TE_THEME.accent.danger },
    })
    this.overheatFramePath.z = 8
    this.overheatFramePath.visible = false

    this.scene.add(
      this.ventPath,
      this.ventIconA,
      this.ventIconB,
      this.ventSubLabel,
      this.deliverGatePath,
      this.deliverIcon,
      this.deliverGateSubLabel,
      this.orbitTetherPath,
      this.orbitProgressPath,
      this.slowProgressPath,
      this.overheatFramePath,
    )

    let savedJson: string | null = null
    try {
      savedJson = localStorage.getItem(STORAGE_KEYS.PROGRESS)
    } catch {
      savedJson = null
    }

    this.reactionEngine = createReactionEngine({
      seed: this.seed,
      transport: this.transport ?? null,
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
      onDragRelease: (body, worldX, worldY, releaseSpeed) =>
        this.handleDragRelease(body, worldX, worldY, releaseSpeed),
      onDebugTouch: (info) => this.handleDebugTouch(info),
    })
    this.input.attach()

    this.setFeedCharges(REACTOR_FEED.MAX_CHARGES)
    this.syncActiveMutatorModifiers()
    this.refreshHudFromProgression()
    this.attachHud()

    // Spawn initial elements (or restore active penalty pair) strictly after scene.open() so Box2D initializes cleanly.
    this.scene.onOpen(() => {
      this.syncChamberLayoutIfNeeded()
      if (!this.startersSpawned) {
        this.startersSpawned = true
        this.spawnInitialBodies()
      }
    })
  }

  onDetach(): void {
    device.removeEventListener('resize', this.handleDeviceResize)
    for (const node of this.chamberWallNodes) {
      this.scene.remove(node)
      node.destroy()
    }
    this.chamberWallNodes = []
    this.judgeRequestSeq += 1
    this.judgeInFlight = false
    if (this.collapsePulseAnim) {
      this.collapsePulseAnim.cancel()
      this.collapsePulseAnim = null
    }
    this.collapseCtaBtn = null
    this.topPanelCard = null
    this.hitStop.reset()
    this.collapse?.cleanup()
    this.performance?.cleanup()
    this.input?.cancelAll()
    this.pendingImpactPlasmas = []
    this.pendingBounceBoosts = []
    const cleanupNodes: Array<Path2D | Text2D | null> = [
      this.dbgWallsPath,
      this.dbgTouchWorldMarker,
      this.dbgTouchS2wMarker,
      this.ventPath,
      this.ventIconA,
      this.ventIconB,
      this.ventSubLabel,
      this.deliverGatePath,
      this.deliverIcon,
      this.deliverGateSubLabel,
      this.orbitProgressPath,
      this.orbitTetherPath,
      this.slowProgressPath,
      this.overheatFramePath,
    ]
    for (const node of cleanupNodes) {
      if (node) {
        this.scene.remove(node)
        node.destroy()
      }
    }
    this.dbgWallsPath = null
    this.dbgTouchWorldMarker = null
    this.dbgTouchS2wMarker = null
    this.ventPath = null
    this.ventIconA = null
    this.ventIconB = null
    this.ventSubLabel = null
    this.deliverGatePath = null
    this.deliverIcon = null
    this.deliverGateSubLabel = null
    this.orbitProgressPath = null
    this.orbitTetherPath = null
    this.slowProgressPath = null
    this.overheatFramePath = null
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

  private showBanner(text: string, durationMs: number = TE_MOTION.bannerDurationMs): void {
    this.hudBanner.value = text
    this.bannerRemainingMs = durationMs
  }

  private showFlavorToast(
    el: ElementDef,
    isNewElement: boolean,
    modeTag: string,
    durationMs: number = isNewElement
      ? TE_MOTION.toastNewDurationMs
      : TE_MOTION.toastRepeatDurationMs,
    customTitle?: string,
  ): void {
    this.toastCode.value = el.code
    this.toastName.value = customTitle ?? el.name
    this.toastFlavor.value = el.flavor
    this.toastAccent.value = el.color_primary
    this.toastIsNew.value = isNewElement
    this.toastModeTag.value = modeTag
    this.toastVisible.value = true
    this.toastRemainingMs = durationMs
  }

  private recordRecentElement(el: ElementDef): void {
    if (!el || !el.id || el.id.startsWith('penalty_')) return
    const starterIds = Array.isArray(this.seed.starters) ? this.seed.starters : []
    if (starterIds.indexOf(el.id) !== -1) return

    this.recentElementIds = [
      el.id,
      ...this.recentElementIds.filter((id) => id !== el.id),
    ].slice(0, 8)
    this.recentQuickElement.value = el
  }

  private syncRecentQuickElement(snap = this.progression.getState()): void {
    const starterIds = Array.isArray(this.seed.starters) ? this.seed.starters : []
    const validRecent: string[] = []
    for (let i = 0; i < this.recentElementIds.length; i++) {
      const id = this.recentElementIds[i]
      if (
        !id.startsWith('penalty_') &&
        starterIds.indexOf(id) === -1 &&
        snap.discoveredElements[id]
      ) {
        validRecent.push(id)
      }
    }
    this.recentElementIds = validRecent.slice(0, 8)

    if (this.recentElementIds.length > 0) {
      this.recentQuickElement.value = snap.discoveredElements[this.recentElementIds[0]] ?? null
      return
    }

    for (let i = snap.discoveredOrder.length - 1; i >= 0; i--) {
      const id = snap.discoveredOrder[i]
      if (id.startsWith('penalty_') || starterIds.indexOf(id) !== -1) continue
      const el = snap.discoveredElements[id]
      if (el) {
        this.recentElementIds = [id]
        this.recentQuickElement.value = el
        return
      }
    }
    this.recentQuickElement.value = null
  }

  private maybeShowResonance80Hint(snap = this.progression.getState()): void {
    const pct = Math.max(0, Math.min(100, Math.round(snap.resonance)))
    if (
      snap.activePenaltyId === null &&
      pct >= 80 &&
      pct < 100 &&
      !this.collapse.isActive() &&
      this.resonance80HintCycle !== snap.collapseCycle
    ) {
      this.resonance80HintCycle = snap.collapseCycle
      this.showBanner(
        '⚡ Резонанс 80%+ — скоро откроется Коллапс и Мутатор!',
        TE_MOTION.bannerImportantDurationMs,
      )
    }
  }

  private syncCollapsePulse(isCollapseMode: boolean): void {
    if (!this.collapseCtaBtn) return
    if (isCollapseMode) {
      if (!this.collapsePulseAnim) {
        this.collapseCtaBtn.style.opacity = 1
        this.collapsePulseAnim = this.collapseCtaBtn.animateTo({
          opacity: [1, 0.72, 1],
          duration: 1300,
          loop: true,
          easing: 'inOutSine',
        })
      }
    } else {
      if (this.collapsePulseAnim) {
        this.collapsePulseAnim.cancel()
        this.collapsePulseAnim = null
      }
      this.collapseCtaBtn.style.opacity = 1
    }
  }

  private handleScannedElement(payload: ScanCompletePayload): void {
    this.progression.registerScannedElement(payload.element)
    this.recordRecentElement(payload.element)
    this.persistProgression()
    this.refreshHudFromProgression()

    const radius = clampElementRadius(payload.element.radius)
    const [sx, sy] = this.findFreeSpawnPoint(radius)
    this.spawnElement(payload.element, sx, sy, 0, -25)
    this.spawnShockwave(sx, sy, payload.element.color_primary, 20, 2.8, 280)

    this.audio.playSfx('discover')
    this.vibrate('medium')
    this.showFlavorToast(
      payload.element,
      true,
      '📷 СКАН',
      TE_MOTION.toastNewDurationMs,
      `📷 ${payload.detectedObject} → ${payload.element.name}`,
    )

    const scanSnap = this.progression.getState()
    if (Math.round(scanSnap.resonance) >= 100) {
      this.showBanner(
        '⚡ РЕЗОНАНС 100%! Нажми «💥 ЗАПУСТИТЬ КОЛЛАПС!» наверху!',
        TE_MOTION.bannerImportantDurationMs,
      )
    } else {
      this.maybeShowResonance80Hint(scanSnap)
    }
  }

  private syncActiveMutatorModifiers(): void {
    const activeId = this.progression.getState().activeMutatorId
    const mutator = getMutatorById(activeId)
    if (mutator) {
      this.hudMutatorBadge.value = formatMutatorBadgeTag(mutator.badge)
      this.hudMutatorColor.value = mutator.accentColor
    } else {
      this.hudMutatorBadge.value = ''
    }

    const bounce =
      activeId === 'explosive_bounce' ? EXPLOSIVE_BOUNCE_RESTITUTION : DEFAULT_BOUNCE_RESTITUTION
    this.input.setDefaultBounce(bounce)
    for (const body of this.bodies) {
      if (body.inPlasma || body.isDragging) continue
      const phys = body.root.get(Physics2D)
      if (phys) {
        phys.bounce = bounce
        const vel = phys.velocity
        phys.velocity = [vel.x * 0.45, vel.y * 0.45]
      }
    }

    if (activeId === 'hyper_magnet') {
      this.input.setSingularityMultipliers(1.35, 1.25)
    } else {
      this.input.setSingularityMultipliers(1.0, 1.0)
    }
  }

  private computeEffectiveGravity(): [number, number] {
    const [rawGx, rawGy] = this.motion.getGravityWorld()
    const perfGravity = this.performance.getGravityOverride()
    if (perfGravity) {
      return [rawGx, perfGravity[1]]
    }

    const activeId = this.progression.getState().activeMutatorId
    if (activeId === 'antigravity') {
      const shifted = rawGy + (0.09 + PHYSICS_CONSTANTS.BASE_DRIFT_G) * EARTH_GRAVITY_PX
      return [rawGx, Math.max(-180, Math.min(160, shifted))]
    }
    if (activeId === 'heavy_anvil') {
      const scaled = rawGy * 1.45
      return [rawGx, Math.max(-380, Math.min(220, scaled))]
    }
    return [rawGx, rawGy]
  }

  private persistProgression(): void {
    try {
      localStorage.setItem(STORAGE_KEYS.PROGRESS, this.progression.serialize())
    } catch {
      // Ignore storage quota/availability errors
    }
  }

  private setFeedCharges(next: number): void {
    const clamped = Math.max(0, Math.min(REACTOR_FEED.MAX_CHARGES, next))
    this.feedCharges = clamped
    this.hudFeedCharges.value = `⚡ ${clamped}/${REACTOR_FEED.MAX_CHARGES}`
    if (clamped >= REACTOR_FEED.MAX_CHARGES) {
      this.feedRechargeAccumMs = 0
    }
    this.elementTrayModal?.updateCharges(clamped, REACTOR_FEED.MAX_CHARGES)
  }

  private hideLiveVisualOverlays(): void {
    this.overheatFlashRemainingMs = 0
    this.ventHighlighted = false
    this.deliverHighlighted = false
    if (this.ventPath) this.ventPath.visible = false
    if (this.ventIconA) this.ventIconA.visible = false
    if (this.ventIconB) this.ventIconB.visible = false
    if (this.ventSubLabel) this.ventSubLabel.visible = false
    if (this.deliverGatePath) this.deliverGatePath.visible = false
    if (this.deliverIcon) this.deliverIcon.visible = false
    if (this.deliverGateSubLabel) this.deliverGateSubLabel.visible = false
    if (this.orbitTetherPath) this.orbitTetherPath.visible = false
    if (this.orbitProgressPath) this.orbitProgressPath.visible = false
    if (this.slowProgressPath) this.slowProgressPath.visible = false
    if (this.overheatFramePath) this.overheatFramePath.visible = false
  }

  private refreshQuestCoach(nowMs = Date.now()): ReturnType<typeof getQuestCoachStep> | null {
    const snap = this.progression.getState()
    const uncompleted = snap.quests.filter((q) => !q.completed)
    const flaskElements = this.bodies.filter((b) => !b.inPlasma).map((b) => b.element)

    if (uncompleted.length > 0) {
      const targetId =
        this.selectedQuestId && uncompleted.some((q) => q.id === this.selectedQuestId)
          ? this.selectedQuestId
          : uncompleted[0].id
      this.selectedQuestId = targetId

      let maxOrbitSec = 0
      let maxSlowSec = 0
      let sparkActive = false
      for (const b of this.bodies) {
        if (b.inPlasma) continue
        if (b.orbitDurationSec > maxOrbitSec) maxOrbitSec = b.orbitDurationSec
        if (b.slowedDurationSec > maxSlowSec) maxSlowSec = b.slowedDurationSec
        if (nowMs <= b.sparkBoostedUntilMs) sparkActive = true
      }

      const step = getQuestCoachStep(targetId, this.seed, snap, flaskElements, {
        orbitSec: maxOrbitSec,
        slowSec: maxSlowSec,
        sparkActive,
      })
      const prefix = `${step.stepLabel}: `
      const cleanHint =
        step.hintText.indexOf(prefix) === 0
          ? step.hintText.slice(prefix.length)
          : step.hintText
      this.hudQuestStep.value = step.stepLabel
      this.hudQuest.value = `${step.title}: ${cleanHint}`
      return step
    }

    if (snap.resonance >= 100) {
      this.hudQuestStep.value = '100%'
      this.hudQuest.value = 'РЕЗОНАНС 100%! Нажми «💥 ЗАПУСТИТЬ КОЛЛАПС!» наверху!'
      return null
    }

    if (this.selectedQuestId) {
      const step = getQuestCoachStep(this.selectedQuestId, this.seed, snap, flaskElements)
      this.hudQuestStep.value = step.stepLabel
      this.hudQuest.value = `${step.title}: ${step.hintText}`
      return step
    }

    this.hudQuestStep.value = '4/4 ✓'
    this.hudQuest.value = 'Все квесты выполнены — куй Артефакты (7 шт.)!'
    return null
  }

  private cycleQuestCoach(): void {
    const snap = this.progression.getState()
    const uncompleted = snap.quests.filter((q) => !q.completed)
    const pool = uncompleted.length > 0 ? uncompleted : snap.quests
    if (pool.length === 0) return

    const activeId =
      this.selectedQuestId && pool.some((q) => q.id === this.selectedQuestId)
        ? this.selectedQuestId
        : pool[0].id
    const currentIdx = pool.findIndex((q) => q.id === activeId)
    const nextQuest = pool[(currentIdx + 1) % pool.length]
    this.selectedQuestId = nextQuest.id

    const step = this.refreshQuestCoach(Date.now())
    this.vibrate('tick')
    if (step) {
      const detail = step.recipeHint.length > 0 ? step.recipeHint : step.hintText
      this.showBanner(`${step.title}: ${detail}`, 2600)
    }
  }

  private isPenaltyActive(): boolean {
    return this.progression.getState().activePenaltyId !== null
  }

  private isOnboardingComplete(): boolean {
    return getOnboardingGoal(this.progression.getState()).isComplete
  }

  private resolveActiveOrder(snap = this.progression.getState()): OrderDef {
    return getOrderById(snap.currentOrderId) ?? getCurrentOrder(snap.currentOrderIndex)
  }

  private hasPenaltyOrbsInFlask(scenario: PenaltyScenarioDef): boolean {
    let hasA = false
    let hasB = false
    for (const body of this.bodies) {
      if (body.element.id === scenario.elementA.id) hasA = true
      if (body.element.id === scenario.elementB.id) hasB = true
    }
    return hasA && hasB
  }

  private stopVortex(): void {
    if (this.vortex.ringPath) {
      this.scene.remove(this.vortex.ringPath)
      this.vortex.ringPath.destroy()
      this.vortex.ringPath = null
    }
    this.vortex.activeRemainingMs = 0
    this.vortex.cooldownRemainingMs = 0
    this.vortex.mergesInCycle = 0
    this.vortex.bestPairKey = null
    this.vortex.bestPairAId = null
    this.vortex.bestPairBId = null
    this.vortex.bestPairContactMs = 0
    this.hudVortexLabel.value = 'Вихрь'
  }

  private clearFlaskEntities(): void {
    this.hitStop.reset()
    this.performance.reset()
    this.input.cancelAll()
    this.pendingImpactPlasmas = []
    this.pendingBounceBoosts = []
    this.hideLiveVisualOverlays()

    for (const p of this.plasmas) {
      this.scene.remove(p.ringPath, p.glowSprite)
      p.ringPath.destroy()
      p.glowSprite.destroy()
    }
    this.plasmas = []

    while (this.bodies.length > 0) {
      this.destroyBody(this.bodies[0])
    }

    this.stopVortex()
  }

  private spawnInitialBodies(): void {
    const snap = this.progression.getState()
    if (snap.activePenaltyId !== null) {
      const scenario = getPenaltyScenarioById(snap.activePenaltyId)
      if (scenario) {
        this.enterPenaltyMiniScene(scenario)
        return
      }
    }
    this.spawnStarters()
  }

  private celebrateOnboardingComplete(): void {
    const centerX = (this.bounds.left + this.bounds.right) * 0.5
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
    this.spawnShockwave(centerX, centerY, TE_THEME.accent.phosphor, 34, 4.4, 420)
    this.vibrate('success')
    this.audio.playSfx('discover')
    const order = this.resolveActiveOrder()
    this.showBanner(
      `🎉 Протокол 4/4 пройден! Заказ #1: ${order.shortPrompt}`,
      TE_MOTION.bannerImportantDurationMs,
    )
  }

  private enterPenaltyMiniScene(scenario: PenaltyScenarioDef): void {
    this.clearFlaskEntities()
    this.judgeInFlight = false

    const centerX = (this.bounds.left + this.bounds.right) * 0.5
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
    this.spawnElement(scenario.elementA, centerX - 74, centerY + 12, 18, -10)
    this.spawnElement(scenario.elementB, centerX + 74, centerY + 12, -18, -10)

    this.refreshHudFromProgression()
    this.shake.trigger(9, 0.25)
    this.vibrate('heavy')
    this.showBanner(
      `🚨 ${scenario.title} ${scenario.promptHint}!`,
      TE_MOTION.bannerImportantDurationMs,
    )
  }

  private openScanner(): void {
    if (this.collapse.isActive() || this.judgeInFlight || this.isPenaltyActive()) return
    this.input.cancelAll()
    this.scannerModal.open()
  }

  private handleGoalSlotTap(): void {
    const snap = this.progression.getState()
    if (snap.activePenaltyId !== null) {
      const scenario = getPenaltyScenarioById(snap.activePenaltyId)
      this.vibrate('tick')
      this.showBanner(
        scenario
          ? `🚨 ${scenario.promptHint} → ${scenario.result.name}`
          : 'Соедини оба элемента в колбе!',
        TE_MOTION.bannerDurationMs,
      )
      return
    }
    if (Math.round(snap.resonance) >= 100 && !this.collapse.isActive()) {
      this.vibrate('tick')
      this.showBanner(
        '⚡ Резонанс 100%! Нажми «💥 ЗАПУСТИТЬ КОЛЛАПС!» прямо под строкой!',
        TE_MOTION.bannerImportantDurationMs,
      )
      this.topPanelCard?.animateFrom({
        opacity: 0.7,
        duration: 220,
        easing: 'outCubic',
      })
      return
    }
    const onboarding = getOnboardingGoal(snap)
    if (!onboarding.isComplete) {
      if (onboarding.stepId === 'shake') {
        this.triggerOverheatShake()
        return
      }
      this.vibrate('tick')
      this.showBanner(onboarding.hintText, TE_MOTION.bannerDurationMs)
      return
    }
    const order = this.resolveActiveOrder(snap)
    this.vibrate('tick')
    this.showBanner(getOrderSoftHint(order), TE_MOTION.bannerImportantDurationMs)
  }

  private refreshHudFromProgression(): void {
    const snap = this.progression.getState()
    const totalDiscovered = snap.discoveredOrder.length
    const pct = Math.max(0, Math.min(100, Math.round(snap.resonance)))
    const prevMode = this.hudGoalMode.value
    this.hudResonancePct.value = pct
    this.hudCollapseReady.value =
      pct >= 100 && !this.collapse.isActive() && snap.activePenaltyId === null
    this.hudResonance.value = `Рез: ${pct}% · ${totalDiscovered} откр.`

    const penaltyScenario = getPenaltyScenarioById(snap.activePenaltyId)
    if (penaltyScenario) {
      this.hudGoalMode.value = 'penalty'
      this.hudGoalHeader.value = '🚨 НАКАЗАНИЕ · СЛОЖИ, КТО ТЫ!'
      this.hudGoalPrompt.value = `${penaltyScenario.promptHint} → ${penaltyScenario.result.name}`
      this.hudOrderPatience.value = 0
      this.hudOnboardingStep.value = null
      this.hudIsScannerOrder.value = false
    } else if (pct >= 100 && !this.collapse.isActive()) {
      this.hudGoalMode.value = 'collapse'
      this.hudGoalHeader.value = '⚡ РЕЗОНАНС 100% · ВЫКУЙ АРТЕФАКТ И МУТАТОР!'
      this.hudGoalPrompt.value = ''
      this.hudOrderPatience.value = JUDGE_PATIENCE.MAX_LAMPS
      this.hudOnboardingStep.value = null
      this.hudIsScannerOrder.value = false
    } else {
      const onboarding = getOnboardingGoal(snap)
      if (!onboarding.isComplete) {
        this.hudGoalMode.value = 'onboarding'
        this.hudGoalHeader.value = `ОНБОРДИНГ ${onboarding.stepNumber}/${onboarding.totalSteps} · ${onboarding.title}`
        this.hudGoalPrompt.value = onboarding.shortPrompt
        this.hudOrderPatience.value = JUDGE_PATIENCE.MAX_LAMPS
        this.hudOnboardingStep.value = onboarding.stepId
        this.hudIsScannerOrder.value = false
      } else {
        const order = this.resolveActiveOrder(snap)
        this.hudGoalMode.value = 'order'
        this.hudGoalHeader.value = `ЗАКАЗ · ${order.caller.toUpperCase()}`
        this.hudGoalPrompt.value = order.shortPrompt
        this.hudOrderPatience.value = snap.orderPatience
        this.hudOnboardingStep.value = null
        this.hudIsScannerOrder.value = Boolean(order.isScannerOrder)
      }
    }

    const isCollapseNow = this.hudGoalMode.value === 'collapse'
    this.syncCollapsePulse(isCollapseNow)
    if (isCollapseNow && prevMode !== 'collapse') {
      this.topPanelCard?.animateFrom({
        opacity: 0.65,
        duration: 240,
        easing: 'outCubic',
      })
    }

    const mutator = getMutatorById(snap.activeMutatorId)
    if (mutator) {
      this.hudMutatorBadge.value = formatMutatorBadgeTag(mutator.badge)
      this.hudMutatorColor.value = mutator.accentColor
    } else {
      this.hudMutatorBadge.value = ''
    }

    const curated: ElementDef[] = []
    const isotopes: ElementDef[] = []
    for (const id of snap.discoveredOrder) {
      const el = snap.discoveredElements[id]
      if (!el) continue
      if (isFallbackElement(el)) {
        isotopes.push(el)
      } else {
        curated.push(el)
      }
    }
    this.dockElements.value = [...curated, ...isotopes]
    this.hudDiscoveredCount.value = this.dockElements.value.length
    this.syncRecentQuickElement(snap)
    this.refreshQuestCoach(Date.now())
  }

  private handleSkipOrder(): void {
    if (
      this.collapse.isActive() ||
      this.judgeInFlight ||
      this.isPenaltyActive() ||
      !this.isOnboardingComplete()
    ) {
      return
    }
    const nextSnap = this.progression.skipCurrentOrder()
    this.persistProgression()
    this.refreshHudFromProgression()
    this.vibrate('tick')
    const order = this.resolveActiveOrder(nextSnap)
    this.showBanner(`Новый заказ: ${order.shortPrompt}`, 1800)
  }

  private submitBodyToOrder(
    body: ColliderBody,
    fxX: number,
    fxY: number,
    refundCharge: boolean,
  ): void {
    if (
      body.inPlasma ||
      this.collapse.isActive() ||
      this.judgeInFlight ||
      this.isPenaltyActive() ||
      !this.isOnboardingComplete()
    ) {
      return
    }

    this.input.cancelAll()
    const element = body.element
    const snap = this.progression.getState()
    const order = this.resolveActiveOrder(snap)
    const starterIds = Array.isArray(this.seed.starters) ? this.seed.starters : []
    const isRawStarter = starterIds.indexOf(element.id) !== -1
    const isDuplicate = snap.orderSubmittedIds.indexOf(element.id) !== -1
    const attemptNumber = Math.max(1, JUDGE_PATIENCE.MAX_LAMPS - snap.orderPatience + 1)
    const moodSeed =
      snap.collapseCycle * 31 +
      snap.currentOrderIndex * 17 +
      snap.penaltyCount * 7 +
      attemptNumber
    const judgeContext: JudgeAttemptContext = {
      attempt_number: attemptNumber,
      recent_verdicts: snap.recentJudgeVerdicts,
      is_raw_starter: isRawStarter,
      is_duplicate: isDuplicate,
      mood_seed: moodSeed,
    }

    this.destroyBody(body)
    this.spawnShockwave(fxX, fxY, TE_THEME.accent.phosphor, body.radius, 2.9, 260)
    if (refundCharge) {
      this.setFeedCharges(this.feedCharges + REACTOR_FEED.VENT_REFUND)
    }
    if (this.bodies.length === 0 && this.feedCharges < 1) {
      this.setFeedCharges(1)
    }

    this.vibrate('light')
    this.audio.playSfx('charge')

    this.judgeInFlight = true
    const reqSeq = ++this.judgeRequestSeq
    this.judgeModal.openLoading(order, element, snap.orderPatience)

    void judgeOrderWithFallback(
      order,
      element,
      this.transport ?? null,
      this.seed.starters,
      judgeContext,
    )
      .then((judgeResult) => {
        if (reqSeq !== this.judgeRequestSeq) return
        this.judgeInFlight = false
        const attemptResult: OrderPenaltyResult = this.progression.applyOrderAttempt(
          order.id,
          element,
          judgeResult,
          this.seed.starters,
        )
        this.persistProgression()
        if (!attemptResult.orderAdvanced) {
          this.refreshHudFromProgression()
        }

        if (attemptResult.isStrike) {
          this.vibrate('heavy')
          this.audio.playSfx('boom')
        } else if (judgeResult.score >= 55) {
          this.vibrate('success')
          this.audio.playSfx('discover')
        } else {
          this.vibrate('medium')
          this.audio.playSfx('boom')
        }
        this.judgeModal.setResult(judgeResult, attemptResult)
      })
      .catch(() => {
        if (reqSeq !== this.judgeRequestSeq) return
        this.judgeInFlight = false
        this.judgeModal.close()
      })
  }

  private handleAfterJudgeModal(): void {
    this.refreshHudFromProgression()
    const snap = this.progression.getState()
    if (snap.activePenaltyId !== null) {
      const scenario = getPenaltyScenarioById(snap.activePenaltyId)
      if (scenario && !this.hasPenaltyOrbsInFlask(scenario)) {
        this.enterPenaltyMiniScene(scenario)
      }
      return
    }
    if (Math.round(snap.resonance) >= 100) {
      this.showBanner(
        '⚡ РЕЗОНАНС 100%! Нажми «💥 ЗАПУСТИТЬ КОЛЛАПС!» наверху!',
        TE_MOTION.bannerImportantDurationMs,
      )
      this.topPanelCard?.animateFrom({
        opacity: 0.55,
        transform: 'scale(0.98)',
        duration: 260,
        easing: 'outCubic',
      })
      return
    }
    this.maybeShowResonance80Hint(snap)
  }

  private startCollapseSequence(): void {
    if (this.collapse.isActive() || this.isPenaltyActive()) return
    const snap = this.progression.getState()
    if (Math.round(snap.resonance) < 100) return

    this.input.cancelAll()
    this.hitStop.reset()
    this.hideLiveVisualOverlays()
    this.hudCollapseReady.value = false
    this.syncCollapsePulse(false)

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

  private findFreeSpawnPoint(radius: number): [number, number] {
    const centerX = (this.bounds.left + this.bounds.right) * 0.5
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
    const minX = this.bounds.left + this.bounds.innerSidePad + radius + 4
    const maxX = this.bounds.right - this.bounds.innerSidePad - radius - 4
    const minY = this.bounds.bottom + this.bounds.innerBottomPad + radius + 4
    const maxY = this.bounds.top - this.bounds.innerTopPad - radius - 4

    const activeBodies = this.bodies.filter((b) => !b.inPlasma)
    const baseAngle = (this.nextInstanceId * 2.39996) % (Math.PI * 2)

    const isClear = (px: number, py: number): { ok: boolean; minMargin: number } => {
      let minMargin = Infinity
      for (const other of activeBodies) {
        const oPos = other.root.position
        const required = radius + other.radius + 8
        const margin = Math.hypot(px - oPos.x, py - oPos.y) - required
        if (margin < minMargin) {
          minMargin = margin
        }
      }
      return { ok: minMargin >= 0, minMargin }
    }

    let bestX = centerX
    let bestY = centerY
    let bestMargin = -Infinity

    const maxSpiralR = Math.hypot(maxX - minX, maxY - minY) * 0.55
    for (let step = 0; step < 36; step++) {
      const ringR = step === 0 ? 0 : 28 + step * 9
      if (ringR > maxSpiralR) break
      const angle = baseAngle + step * 2.39996
      const candX = Math.max(minX, Math.min(maxX, centerX + Math.cos(angle) * ringR))
      const candY = Math.max(minY, Math.min(maxY, centerY + Math.sin(angle) * ringR))
      const check = isClear(candX, candY)
      if (check.ok) {
        return [candX, candY]
      }
      if (check.minMargin > bestMargin) {
        bestMargin = check.minMargin
        bestX = candX
        bestY = candY
      }
    }

    const cols = 5
    const rows = 7
    for (let r = 0; r < rows; r++) {
      const py = minY + ((maxY - minY) * (r + 0.5)) / rows
      for (let c = 0; c < cols; c++) {
        const px = minX + ((maxX - minX) * (c + 0.5)) / cols
        const check = isClear(px, py)
        if (check.ok) {
          return [px, py]
        }
        if (check.minMargin > bestMargin) {
          bestMargin = check.minMargin
          bestX = px
          bestY = py
        }
      }
    }

    return [bestX, bestY]
  }

  private trySpawnFromUser(el: ElementDef): boolean {
    if (this.collapse.isActive() || this.isPenaltyActive()) {
      if (this.isPenaltyActive()) {
        this.vibrate('tick')
        this.showBanner('Сначала сложи оба элемента наказания в колбе!', 2000)
      }
      return false
    }
    if (this.feedCharges < 1) {
      this.vibrate('tick')
      this.showBanner('Инжектор заряжается — соедини 2 шара в колбе (+1 ⚡)!', 2200)
      return false
    }

    this.setFeedCharges(this.feedCharges - 1)
    const radius = clampElementRadius(el.radius)
    const [sx, sy] = this.findFreeSpawnPoint(radius)
    this.spawnElement(el, sx, sy, 0, 20)
    this.recordRecentElement(el)
    this.vibrate('tick')
    this.audio.playSfx('clink')
    return true
  }

  private getVentSlotCenter(): [number, number] {
    const innerRight = this.bounds.right - this.bounds.innerSidePad
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
    return [innerRight - 29, centerY]
  }

  private getDeliverSlotCenter(): [number, number] {
    const innerLeft = this.bounds.left + this.bounds.innerSidePad
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
    return [innerLeft + 29, centerY]
  }

  private isPointInVentZone(worldX: number, worldY: number): boolean {
    const [ventX, ventY] = this.getVentSlotCenter()
    return Math.abs(worldX - ventX) <= 42 && Math.abs(worldY - ventY) <= 56
  }

  private isPointInDeliverZone(worldX: number, worldY: number): boolean {
    const [deliverX, deliverY] = this.getDeliverSlotCenter()
    return Math.abs(worldX - deliverX) <= 42 && Math.abs(worldY - deliverY) <= 56
  }

  private handleDragRelease(
    body: ColliderBody,
    worldX: number,
    worldY: number,
    releaseSpeed: number,
  ): boolean {
    if (body.inPlasma) return false

    // Protect the 2 penalty elements from accidental venting or submission during "Сложи, кто ты".
    if (this.isPenaltyActive()) {
      if (this.isPointInVentZone(worldX, worldY) || this.isPointInDeliverZone(worldX, worldY)) {
        this.vibrate('tick')
        this.showBanner('Нельзя выкинуть — соедини оба элемента!', 1800)
      }
      return false
    }

    if (
      this.isPointInDeliverZone(worldX, worldY) &&
      releaseSpeed < SLOT_MAX_RELEASE_SPEED &&
      !this.judgeInFlight &&
      !this.collapse.isActive() &&
      this.isOnboardingComplete()
    ) {
      const pos = body.root.position
      this.submitBodyToOrder(body, pos.x, pos.y, true)
      return true
    }

    if (this.isPointInVentZone(worldX, worldY) && releaseSpeed < SLOT_MAX_RELEASE_SPEED) {
      const pos = body.root.position
      this.destroyBody(body)
      this.spawnShockwave(pos.x, pos.y, '#D946EF', body.radius, 2.6, 220)
      this.setFeedCharges(this.feedCharges + REACTOR_FEED.VENT_REFUND)
      this.vibrate('light')
      this.showBanner('Элемент убран в шлюз (+1 ⚡)', 1600)
      return true
    }
    return false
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
      opacity: TE_THEME.glowOpacity,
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
      color: TE_THEME.text.onSignal,
      outline: { width: 0.14, color: TE_THEME.text.outline },
      z: 3,
    })

    const nameLabel = new Text2D({
      font: this.fonts.regular,
      text: truncateLabel(el.name, 22),
      fontSize: 11,
      color: TE_THEME.text.primary,
      outline: { width: 0.12, color: TE_THEME.text.outline },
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

    const activeMutator = this.progression.getState().activeMutatorId
    const initialBounce =
      activeMutator === 'explosive_bounce'
        ? EXPLOSIVE_BOUNCE_RESTITUTION
        : DEFAULT_BOUNCE_RESTITUTION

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
        bounce: initialBounce,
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

    const nowBornMs = Date.now()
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
      bornAtMs: nowBornMs,
      lastTouchedAtMs: nowBornMs,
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
      sparkBoostedUntilMs: activeMutator === 'chain_chaos' ? nowBornMs + 2500 : 0,
      sparkSourceElementId: null,
      lastBounceBoostAtMs: 0,
    }

    this.bodies.push(body)
    this.nodeToBody.set(root, body)

    root.addEventListener('enter', (other, contact) => {
      this.handleBodyEnter(body, other, contact)
    })

    this.refreshQuestCoach(Date.now())
    return body
  }

  private createBehaviorAuraPath(el: ElementDef, radius: number): Path2D {
    const color = TE_THEME.behavior[el.behavior] ?? TE_THEME.behavior.neutral
    let path: Path2D
    if (el.behavior === 'time_slow') {
      path = Path2D.circle(PHYSICS_CONSTANTS.TIME_SLOW_RADIUS_PX, {
        stroke: { width: 1.5, units: 'px', color },
      })
    } else if (el.behavior === 'gravity_well') {
      path = Path2D.circle(radius + 16, {
        stroke: { width: 2, units: 'px', color },
      })
    } else if (el.behavior === 'repel') {
      path = Path2D.circle(radius + 12, {
        stroke: { width: 1.5, units: 'px', color },
      })
    } else if (el.behavior === 'unstable') {
      path = Path2D.circle(radius + 8, {
        stroke: { width: 2.5, units: 'px', color },
      })
    } else if (el.behavior === 'chain_spark') {
      path = Path2D.line(buildArcPoints(radius + 7, 0, Math.PI * 1.4, 12), {
        width: 2.5,
        units: 'px',
        color,
        cap: 'round',
      })
    } else if (el.behavior === 'orbit') {
      path = Path2D.line(buildArcPoints(radius + 9, 0, Math.PI * 1.25, 14), {
        width: 2,
        units: 'px',
        color,
        cap: 'round',
      })
    } else {
      path = Path2D.line(buildArcPoints(radius + 5, 0, Math.PI * 0.9, 12), {
        width: 1.8,
        units: 'px',
        color,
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
    this.refreshQuestCoach(Date.now())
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

    const nowMs = Date.now()
    const activeMutator = this.progression.getState().activeMutatorId
    if (!bodyB) {
      if (
        activeMutator === 'explosive_bounce' &&
        !bodyA.inPlasma &&
        !bodyA.isDragging &&
        !this.pendingBounceBoosts.includes(bodyA) &&
        nowMs - bodyA.lastBounceBoostAtMs >= EXPLOSIVE_BOUNCE_COOLDOWN_MS
      ) {
        const physA = bodyA.root.get(Physics2D)
        const v = physA ? physA.velocity : { x: 0, y: 0 }
        const speed = Math.hypot(v.x, v.y)
        if (speed >= EXPLOSIVE_BOUNCE_MIN_SPEED && speed < EXPLOSIVE_BOUNCE_SPEED_CAP) {
          this.pendingBounceBoosts.push(bodyA)
        }
      }
      return
    }
    // Deduplicate symmetric pair collision callbacks.
    if (bodyA.instanceId >= bodyB.instanceId) return
    if (bodyA.inPlasma || bodyB.inPlasma) return

    const behaviorCb = this.getBehaviorCallbacks()

    // Trigger chain_spark on contact (respects per-body cooldown & TTL=2).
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

    const impactThreshold =
      activeMutator === 'heavy_anvil' ? HEAVY_ANVIL_IMPACT_SPEED : PHYSICS_CONSTANTS.V_IMPACT

    // Route energetic Vortex core collisions to 'centrifuge' so 'impact' never steals the burst.
    const vortexWantsMerge =
      this.vortex.activeRemainingMs > 0 &&
      this.vortex.mergesInCycle < PHYSICS_CONSTANTS.CENTRIFUGE_MAX_MERGES_PER_CYCLE
    if (
      vortexWantsMerge &&
      !this.isImmune(bodyA, nowMs) &&
      !this.isImmune(bodyB, nowMs) &&
      this.plasmas.length < PHYSICS_CONSTANTS.MAX_PARALLEL_PLASMAS
    ) {
      const centerX = (this.bounds.left + this.bounds.right) * 0.5
      const centerY = (this.bounds.top + this.bounds.bottom) * 0.5
      const coreZoneSq = (VORTEX_CORE_RADIUS_PX * 1.4) ** 2
      const posA = bodyA.root.position
      const posB = bodyB.root.position
      const inCoreZone =
        (posA.x - centerX) ** 2 + (posA.y - centerY) ** 2 <= coreZoneSq &&
        (posB.x - centerX) ** 2 + (posB.y - centerY) ** 2 <= coreZoneSq
      if (inCoreZone && (relSpeed >= 120 || relSpeed >= impactThreshold)) {
        const alreadyQueued = this.pendingImpactPlasmas.some(
          (item) =>
            (item.bodyA.instanceId === bodyA.instanceId && item.bodyB.instanceId === bodyB.instanceId) ||
            (item.bodyA.instanceId === bodyB.instanceId && item.bodyB.instanceId === bodyA.instanceId),
        )
        if (!alreadyQueued) {
          this.pendingImpactPlasmas.push({
            bodyA,
            bodyB,
            chainSparkSourceId: null,
            condition: 'centrifuge',
          })
        }
        return
      }
    }

    // High-energy impact synthesis: enqueue for updateBefore() instead of disabling Physics2D inside Box2D enter callback.
    if (
      relSpeed >= impactThreshold &&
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
        this.pendingImpactPlasmas.push({ bodyA, bodyB, chainSparkSourceId, condition: 'impact' })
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
        !this.isPenaltyActive() &&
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

    // Intercept synthesis inside the "Сложи, кто ты" penalty mini-scene offline (zero network call).
    const activePenaltyId = this.progression.getState().activePenaltyId
    if (activePenaltyId !== null) {
      const penaltyResultEl = resolvePenaltySynthesis(
        activePenaltyId,
        bodyA.element.id,
        bodyB.element.id,
      )
      if (penaltyResultEl) {
        plasma.resolved = {
          key: `${bodyA.element.id}+${bodyB.element.id}:${condition}`,
          element: penaltyResultEl,
          condition,
          is_first_discovery: false,
          cached: true,
          source: 'seed',
        }
        plasma.resolveDone = true
        return
      }
      plasma.resolved = this.reactionEngine.resolveOfflineOnly(
        bodyA.element,
        bodyB.element,
        condition,
      )
      plasma.resolveDone = true
      return
    }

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

    // Complete "Сложи, кто ты" penalty mini-scene offline and restore 4 starters + unlocked controls cleanly.
    const activePenaltyId = this.progression.getState().activePenaltyId
    if (activePenaltyId !== null) {
      const scenario = getPenaltyScenarioById(activePenaltyId)
      this.progression.completePenaltyScenario()
      this.persistProgression()
      this.setFeedCharges(REACTOR_FEED.MAX_CHARGES)
      this.syncActiveMutatorModifiers()
      this.spawnStarters()

      const resultRadius = clampElementRadius(result.element.radius)
      const [rx, ry] = this.findFreeSpawnPoint(resultRadius)
      this.spawnElement(result.element, rx, ry, 0, 28)
      this.spawnShockwave(rx, ry, result.element.color_primary, 26, 3.4, 340)

      this.refreshHudFromProgression()
      this.shake.trigger(9, 0.24)
      this.vibrate('success')
      this.audio.playSfx('discover')
      this.showFlavorToast(result.element, false, '🚨 СЛОЖИ, КТО ТЫ', TE_MOTION.toastNewDurationMs)
      this.showBanner(
        scenario ? scenario.roast : result.element.flavor,
        TE_MOTION.bannerImportantDurationMs,
      )
      return
    }

    const prevOnboarding = getOnboardingGoal(this.progression.getState())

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
    this.setFeedCharges(this.feedCharges + REACTOR_FEED.SYNTHESIS_REFUND)

    let completedQuestTitle: string | null = null
    let hit100 = false

    if (plasma.condition === 'centrifuge') {
      const evRes = this.emitPhysicsEvent(
        {
          type: 'centrifuge_merged',
          aId: aEl.id,
          bId: bEl.id,
          resultElementId: result.element.id,
        },
        true,
      )
      if (evRes.completedQuestTitle) completedQuestTitle = evRes.completedQuestTitle
      if (evRes.hit100) hit100 = true
    }

    if (plasma.chainSparkSourceId) {
      const evRes = this.emitPhysicsEvent(
        {
          type: 'chain_impact',
          sparkElementId: plasma.chainSparkSourceId,
          resultElementId: result.element.id,
        },
        true,
      )
      if (evRes.completedQuestTitle) completedQuestTitle = evRes.completedQuestTitle
      if (evRes.hit100) hit100 = true
    }

    const nowMs = Date.now()
    let comboBonus = 0
    if (
      this.lastSynthCondition !== null &&
      this.lastSynthCondition !== plasma.condition &&
      nowMs <= this.modeComboUntilMs
    ) {
      this.modeComboStreak = Math.min(3, Math.max(2, this.modeComboStreak + 1))
      this.modeComboUntilMs = nowMs + REACTOR_FEED.MODE_COMBO_WINDOW_MS
      const comboRes = this.emitPhysicsEvent(
        { type: 'mode_combo', streak: this.modeComboStreak },
        true,
      )
      comboBonus = comboRes.resonanceDelta
      if (comboRes.hit100) hit100 = true
    } else {
      this.modeComboStreak = 1
      this.modeComboUntilMs = nowMs + REACTOR_FEED.MODE_COMBO_WINDOW_MS
    }
    this.lastSynthCondition = plasma.condition

    const resultBehavior = result.element.behavior
    const hadBehaviorBefore =
      (resultBehavior === 'gravity_well' || resultBehavior === 'orbit') &&
      Object.values(this.progression.getState().discoveredElements).some(
        (el) => el.behavior === resultBehavior,
      )

    const update = this.progression.recordDiscovery(result, aEl, bEl)
    this.recordRecentElement(result.element)
    this.persistProgression()
    this.refreshHudFromProgression()

    const nextOnboarding = getOnboardingGoal(update.snapshot)
    const onboardingJustCompleted = !prevOnboarding.isComplete && nextOnboarding.isComplete

    if (Math.round(update.snapshot.resonance) >= 100 && update.resonanceDelta > 0) {
      hit100 = true
    }

    const behIcon = (BEHAVIOR_META[result.element.behavior] ?? BEHAVIOR_META.neutral).icon
    const modeTag = CONDITION_LABELS_RU[plasma.condition] ?? plasma.condition
    const comboTag = comboBonus > 0 ? ` • Комбо x${this.modeComboStreak} (+${comboBonus}%)` : ''

    // Show prominent Thermal-Printer flavor toast on EVERY synthesis result.
    this.showFlavorToast(result.element, update.isNewElement, `${modeTag}${comboTag}`)

    if (hit100) {
      this.vibrate('success')
      this.audio.playSfx('discover')
      this.showBanner(
        '⚡ РЕЗОНАНС 100%! Нажми «💥 ЗАПУСТИТЬ КОЛЛАПС!» наверху!',
        TE_MOTION.bannerImportantDurationMs,
      )
    } else if (onboardingJustCompleted) {
      this.celebrateOnboardingComplete()
    } else if (completedQuestTitle) {
      this.vibrate('success')
      this.audio.playSfx('discover')
      this.showBanner(
        `Квест выполнен: ${completedQuestTitle}! (${behIcon} ${result.element.name})`,
        TE_MOTION.bannerImportantDurationMs,
      )
    } else if (!prevOnboarding.isComplete && nextOnboarding.stepNumber > prevOnboarding.stepNumber) {
      this.vibrate('success')
      this.audio.playSfx('discover')
      this.showBanner(
        `✅ Шаг ${prevOnboarding.stepNumber}/4 → ${nextOnboarding.title}: ${nextOnboarding.shortPrompt}`,
        TE_MOTION.bannerImportantDurationMs,
      )
    } else if (
      (result.element.behavior === 'gravity_well' || result.element.behavior === 'orbit') &&
      !hadBehaviorBefore &&
      !this.shownPhysicsWowBanners.has(result.element.behavior)
    ) {
      this.shownPhysicsWowBanners.add(result.element.behavior)
      this.vibrate('success')
      this.audio.playSfx('discover')
      this.showBanner(
        result.element.behavior === 'gravity_well'
          ? '◎ Грави-ядро притягивает шары! Сделай ↻ Орбиту (Воздух+Воздух в Вихре), чтобы закрутить спутник!'
          : '↻ Орбита запущена! Положи рядом ◎ Грави-ядро (Земля+Земля в Вихре) — шары встанут в систему!',
        TE_MOTION.bannerImportantDurationMs,
      )
    } else if (update.isNewElement) {
      this.vibrate('success')
      this.audio.playSfx('discover')
      this.maybeShowResonance80Hint(update.snapshot)
    } else {
      this.vibrate('medium')
      this.audio.playSfx('clink')
      this.maybeShowResonance80Hint(update.snapshot)
    }

    const perfEffect = pickPerformanceEffect(result.element, plasma.condition, update.isNewElement)
    this.performance.tryTrigger(perfEffect, spawnX, spawnY, this.bodies, nowMs, {
      onShake: (intensity, dur) => this.shake.trigger(intensity, dur),
      onHitStop: (durMs) => this.hitStop.trigger(durMs),
      onVibrate: (style) => this.vibrate(style),
      onBanner: (text, durMs) => this.showBanner(text, durMs),
    })
  }

  private updateGentlePairs(dt: number, nowMs: number): void {
    // Pause gentle charging during an active Vortex burst so centrifuge owns the merge.
    if (
      this.vortex.activeRemainingMs > 0 &&
      this.vortex.mergesInCycle < PHYSICS_CONSTANTS.CENTRIFUGE_MAX_MERGES_PER_CYCLE
    ) {
      for (const pair of this.gentlePairs.values()) {
        if (pair.arcPath) {
          this.scene.remove(pair.arcPath)
          pair.arcPath.destroy()
        }
      }
      this.gentlePairs.clear()
      return
    }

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
                color: TE_THEME.accent.phosphor,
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
    if (
      this.isPenaltyActive() ||
      this.collapse.isActive() ||
      this.vortex.activeRemainingMs > 0 ||
      this.vortex.cooldownRemainingMs > 0
    ) {
      return
    }
    const freeBodies = this.bodies.filter((b) => !b.inPlasma)
    if (freeBodies.length < 2) {
      this.vibrate('tick')
      this.showBanner('Для Вихря нужно минимум 2 шара — выпусти из дока!', 2000)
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
      color: TE_THEME.accent.signal,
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

      const isTurboVortex = this.progression.getState().activeMutatorId === 'turbo_vortex'
      const vortexScale = isTurboVortex ? 1.25 : 1.0
      const damp = Math.max(0, 1 - 2.6 * dt)

      // Apply convergent spiral-in damping + centripetal pull so bodies meet reliably at the eye.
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
        const pull = (760 + dist * 2.4) * vortexScale * dt
        const swirl = Math.min(320, dist * 1.65) * vortexScale * dt
        phys.velocity = clampVelocityVec(
          vel.x * damp + nx * pull + tx * swirl,
          vel.y * damp + ny * pull + ty * swirl,
        )
        phys.awake = true
      }

      // Gently attract the 2 eligible bodies closest to center toward their midpoint, then merge best core pair.
      if (
        this.vortex.mergesInCycle < PHYSICS_CONSTANTS.CENTRIFUGE_MAX_MERGES_PER_CYCLE &&
        this.plasmas.length < PHYSICS_CONSTANTS.MAX_PARALLEL_PLASMAS
      ) {
        const eligible: Array<{ body: ColliderBody; distSq: number }> = []
        for (const body of this.bodies) {
          if (body.inPlasma || body.isDragging || this.isImmune(body, nowMs)) continue
          const p = body.root.position
          const dSq = (p.x - centerX) ** 2 + (p.y - centerY) ** 2
          eligible.push({ body, distSq: dSq })
        }
        if (eligible.length >= 2) {
          eligible.sort((left, right) => left.distSq - right.distSq)
          const pairA = eligible[0].body
          const pairB = eligible[1].body
          const pA = pairA.root.position
          const pB = pairB.root.position
          const midX = (pA.x + pB.x) * 0.5
          const midY = (pA.y + pB.y) * 0.5
          const attractStep = 260 * vortexScale * dt
          const pullTowardMid = (target: ColliderBody, txPos: number, tyPos: number): void => {
            const phys = target.root.get(Physics2D)
            if (!phys) return
            const dxM = midX - txPos
            const dyM = midY - tyPos
            const dM = Math.sqrt(dxM * dxM + dyM * dyM)
            if (dM < 2) return
            const v = phys.velocity
            phys.velocity = clampVelocityVec(
              v.x + (dxM / dM) * attractStep,
              v.y + (dyM / dM) * attractStep,
            )
            phys.awake = true
          }
          pullTowardMid(pairA, pA.x, pA.y)
          pullTowardMid(pairB, pB.x, pB.y)
        }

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
            if ((pb.x - centerX) ** 2 + (pb.y - centerY) ** 2 > VORTEX_CORE_RADIUS_PX ** 2) continue
            const dx = pb.x - pa.x
            const dy = pb.y - pa.y
            const maxTouch = (a.radius + b.radius) * 1.75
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
        } else {
          this.vortex.bestPairContactMs = Math.max(0, this.vortex.bestPairContactMs - dtMs * 1.5)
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
        const isTurboVortex = this.progression.getState().activeMutatorId === 'turbo_vortex'
        this.vortex.cooldownRemainingMs = isTurboVortex
          ? PHYSICS_CONSTANTS.CENTRIFUGE_COOLDOWN_MS * 0.65
          : PHYSICS_CONSTANTS.CENTRIFUGE_COOLDOWN_MS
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
    this.overheatFlashRemainingMs = 500
    if (this.overheatFramePath) {
      this.overheatFramePath.visible = true
    }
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
    const hadBannerBefore = this.bannerRemainingMs
    const prevText = this.hudBanner.value
    this.emitPhysicsEvent({ type: 'overheat_shake' })
    if (this.bannerRemainingMs <= 0 || (this.bannerRemainingMs === hadBannerBefore && this.hudBanner.value === prevText)) {
      this.showBanner('🔥 Перегрев реактора от встряски!', 1800)
    }
  }

  private resetChamber(): void {
    if (this.isPenaltyActive()) {
      this.vibrate('tick')
      this.showBanner('Сначала сложи оба элемента наказания в колбе!', 2000)
      return
    }
    this.clearFlaskEntities()

    this.lastSynthCondition = null
    this.modeComboStreak = 0
    this.modeComboUntilMs = 0
    this.setFeedCharges(REACTOR_FEED.MAX_CHARGES)

    this.motion.recenter()
    this.progression.resetFlaskOnly()
    this.syncActiveMutatorModifiers()
    this.spawnStarters()
    this.refreshHudFromProgression()
    this.vibrate('light')
    this.showBanner('Колба сброшена (Кодекс сохранён)', 1800)
  }

  private emitPhysicsEvent(
    event: PhysicsEvent,
    suppressBanner = false,
  ): { resonanceDelta: number; completedQuestTitle: string | null; hit100: boolean } {
    const prevOnboarding = getOnboardingGoal(this.progression.getState())
    const update = this.progression.recordPhysicsEvent(event)
    const nextOnboarding = getOnboardingGoal(update.snapshot)
    const onboardingChanged =
      prevOnboarding.completedCount !== nextOnboarding.completedCount ||
      prevOnboarding.isComplete !== nextOnboarding.isComplete
    let hit100 = false
    if (update.resonanceDelta > 0 || update.completedQuest || onboardingChanged) {
      this.persistProgression()
      this.refreshHudFromProgression()
      hit100 = Math.round(update.snapshot.resonance) >= 100 && update.resonanceDelta > 0
      if (!suppressBanner) {
        if (hit100) {
          this.vibrate('success')
          this.audio.playSfx('discover')
          this.showBanner(
            '⚡ РЕЗОНАНС 100%! Нажми «💥 ЗАПУСТИТЬ КОЛЛАПС!» наверху!',
            TE_MOTION.bannerImportantDurationMs,
          )
        } else if (!prevOnboarding.isComplete && nextOnboarding.isComplete) {
          this.celebrateOnboardingComplete()
        } else if (update.completedQuest) {
          this.vibrate('success')
          this.audio.playSfx('discover')
          this.showBanner(
            `Квест выполнен: ${update.completedQuest.title}!`,
            TE_MOTION.bannerImportantDurationMs,
          )
        } else if (
          !prevOnboarding.isComplete &&
          nextOnboarding.stepNumber > prevOnboarding.stepNumber
        ) {
          this.vibrate('success')
          this.audio.playSfx('discover')
          this.showBanner(
            `✅ Шаг ${prevOnboarding.stepNumber}/4 → ${nextOnboarding.title}: ${nextOnboarding.shortPrompt}`,
            TE_MOTION.bannerImportantDurationMs,
          )
        } else {
          this.maybeShowResonance80Hint(update.snapshot)
        }
      }
    }
    return {
      resonanceDelta: update.resonanceDelta,
      completedQuestTitle: update.completedQuest ? update.completedQuest.title : null,
      hit100,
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
    const chainChaos = this.progression.getState().activeMutatorId === 'chain_chaos'
    return {
      chainChaos,
      chamberCenter: {
        x: (this.bounds.left + this.bounds.right) * 0.5,
        y: (this.bounds.top + this.bounds.bottom) * 0.5,
      },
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
    this.codexModal = createCodexModal(this.seed, {
      onSpawnElement: (el) => this.trySpawnFromUser(el),
    })
    this.elementTrayModal = createElementTrayModal({
      onSpawn: (el) => this.trySpawnFromUser(el),
    })
    this.judgeModal = createJudgeModal({
      onShare: (order, element, result, attemptResult) => {
        void shareJudgeCard(order, element, result, attemptResult)
      },
      onNextOrder: () => {
        this.handleAfterJudgeModal()
      },
      onRetryOrder: () => {
        const snap = this.progression.getState()
        this.showBanner(
          `Минус ${JUDGE_PATIENCE.STRIKE_PENALTY_DELTA}% резонанса · Попыток: ${snap.orderPatience}/${JUDGE_PATIENCE.MAX_LAMPS}`,
          TE_MOTION.bannerDurationMs,
        )
      },
      onAcceptPenalty: (scenario) => {
        this.enterPenaltyMiniScene(scenario)
      },
      onClose: () => {
        this.handleAfterJudgeModal()
      },
    })
    this.scannerModal = createScannerModal({
      transport: this.transport ?? null,
      onScanned: (payload) => this.handleScannedElement(payload),
    })
    this.mutatorModal = createMutatorModal({
      seed: this.seed,
      onSelect: (mutator: MutatorDef) => {
        this.progression.setActiveMutator(mutator.id)
        const unlockEl = this.seed.elements[mutator.unlockElementId]
        if (unlockEl) {
          this.progression.unlockElement(unlockEl)
        }
        this.persistProgression()
        this.resetChamber()
        this.syncActiveMutatorModifiers()

        if (unlockEl) {
          const radius = clampElementRadius(unlockEl.radius)
          const [sx, sy] = this.findFreeSpawnPoint(radius)
          this.spawnElement(unlockEl, sx, sy, 0, 35)
          this.spawnShockwave(sx, sy, unlockEl.color_primary, 22, 3.0, 300)
          this.recordRecentElement(unlockEl)
          this.refreshHudFromProgression()
          this.vibrate('success')
          this.audio.playSfx('discover')
          this.showFlavorToast(
            unlockEl,
            true,
            '★ СТИХИЯ',
            TE_MOTION.toastNewDurationMs,
            `ОТКРЫТА СТИХИЯ: ${unlockEl.name}`,
          )
          this.showBanner(
            `МУТАТОР: ${mutator.badge} ${mutator.name}`,
            TE_MOTION.bannerImportantDurationMs,
          )
        } else {
          this.refreshHudFromProgression()
          this.vibrate('success')
          this.audio.playSfx('discover')
          this.showBanner(
            `МУТАТОР АКТИВЕН: ${mutator.badge} ${mutator.name}`,
            TE_MOTION.bannerImportantDurationMs,
          )
        }
      },
      onSkip: () => {
        this.progression.setActiveMutator(null)
        this.persistProgression()
        this.resetChamber()
        this.syncActiveMutatorModifiers()
        this.refreshHudFromProgression()
      },
    })
    this.collapseModal = createCollapseModal({
      totalArtifacts: Array.isArray(this.seed.super_artifacts)
        ? this.seed.super_artifacts.length
        : 7,
      onShare: (result) => {
        void shareCollapseCard(result)
      },
      onSandbox: () => {
        this.progression.markSandboxMode()
        this.persistProgression()
        const snap = this.progression.getState()
        const choices = pickMutatorChoices(
          snap.activeMutatorId,
          snap.collapseCycle,
          snap.discoveredOrder,
        )
        this.mutatorModal.open(choices, snap.collapseCycle, snap.discoveredOrder)
      },
    })

    // Unified Top Goal Slot (Penalty alert / Collapse 100% CTA / Onboarding 4/4 / Quantum Orders + clean retry counter)
    const goalHeaderRow = UIRow(
      UIText(() => this.hudGoalHeader.value)
        .named('hud_order_caller')
        .style({
          fontSize: 10,
          color: () =>
            this.hudGoalMode.value === 'penalty'
              ? TE_THEME.accent.danger
              : TE_THEME.accent.amber,
          fontWeight: 'bold',
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          textWrap: 'nowrap',
          lineClamp: 1,
          textOverflow: 'ellipsis',
        }),
      UIText(() => `Попытки ${this.hudOrderPatience.value}/${JUDGE_PATIENCE.MAX_LAMPS}`)
        .named('hud_order_patience')
        .style({
          display: () =>
            this.hudGoalMode.value === 'order' &&
            this.hudOrderPatience.value < JUDGE_PATIENCE.MAX_LAMPS
              ? 'flex'
              : 'none',
          fontSize: 9.5,
          fontWeight: 'bold',
          color: () =>
            this.hudOrderPatience.value <= 1 ? TE_THEME.accent.danger : TE_THEME.accent.amber,
          backgroundColor: TE_THEME.bg.surfaceElevated,
          borderWidth: 1,
          borderColor: () =>
            this.hudOrderPatience.value <= 1 ? TE_THEME.accent.danger : TE_THEME.accent.amber,
          borderRadius: TE_THEME.radius.sm,
          paddingHorizontal: 6,
          paddingVertical: 2,
          flexShrink: 0,
          textWrap: 'nowrap',
        }),
    ).style({
      gap: 6,
      alignItems: 'center',
      justifyContent: 'space-between',
    })

    const orderInfoBtn = UIButton(
      goalHeaderRow,
      UIText(() => this.hudGoalPrompt.value)
        .named('hud_order_prompt')
        .style({
          display: () => (this.hudGoalPrompt.value.length > 0 ? 'flex' : 'none'),
          fontSize: 11.5,
          color: () =>
            this.hudGoalMode.value === 'penalty' ? TE_THEME.accent.amber : TE_THEME.text.primary,
          fontWeight: 'bold',
          flexShrink: 1,
          minWidth: 0,
          textWrap: 'wrap',
        }),
    )
      .named('btn_goal_slot')
      .style({
        flexDirection: 'column',
        gap: 2,
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        alignItems: 'stretch',
        justifyContent: 'center',
        backgroundColor: () => {
          if (this.hudGoalMode.value === 'penalty') return '#2B1816'
          if (this.hudGoalMode.value === 'onboarding' && this.hudOnboardingStep.value === 'shake') {
            return '#262013'
          }
          if (this.hudGoalMode.value === 'order') return TE_THEME.bg.surface
          return 'transparent'
        },
        borderWidth: () =>
          this.hudGoalMode.value === 'penalty' ||
          this.hudGoalMode.value === 'order' ||
          (this.hudGoalMode.value === 'onboarding' && this.hudOnboardingStep.value === 'shake')
            ? 1
            : 0,
        borderColor: () => {
          if (this.hudGoalMode.value === 'penalty') return TE_THEME.accent.danger
          if (
            (this.hudGoalMode.value === 'order' && this.hudIsScannerOrder.value) ||
            (this.hudGoalMode.value === 'onboarding' && this.hudOnboardingStep.value === 'shake')
          ) {
            return TE_THEME.accent.amber
          }
          if (this.hudGoalMode.value === 'order') return TE_THEME.border.hairline
          return 'transparent'
        },
        borderRadius: TE_THEME.radius.md,
        paddingHorizontal: () =>
          this.hudGoalMode.value === 'penalty' ||
          this.hudGoalMode.value === 'order' ||
          (this.hudGoalMode.value === 'onboarding' && this.hudOnboardingStep.value === 'shake')
            ? 9
            : 0,
        paddingVertical: () =>
          this.hudGoalMode.value === 'penalty' ||
          this.hudGoalMode.value === 'order' ||
          (this.hudGoalMode.value === 'onboarding' && this.hudOnboardingStep.value === 'shake')
            ? 6
            : 0,
      })
      .onClick(() => this.handleGoalSlotTap())

    const skipOrderBtn = UIButton(
      UIText('Другой').style({
        fontSize: 10.5,
        color: TE_THEME.text.secondary,
        fontWeight: 'bold',
        textWrap: 'nowrap',
      }),
    )
      .named('btn_order_skip')
      .style({
        display: () => (this.hudGoalMode.value === 'order' ? 'flex' : 'none'),
        minHeight: 36,
        backgroundColor: TE_THEME.bg.surfaceElevated,
        borderWidth: 1,
        borderColor: TE_THEME.border.strong,
        paddingHorizontal: 9,
        paddingVertical: 6,
        borderRadius: TE_THEME.radius.md,
        justifyContent: 'center',
        alignItems: 'center',
        flexShrink: 0,
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => this.handleSkipOrder())

    const collapseCtaBtn = UIButton(
      UIText('💥 ЗАПУСТИТЬ КОЛЛАПС!').style({
        fontSize: 13,
        fontWeight: 'bold',
        color: TE_THEME.text.onAccent,
        textWrap: 'nowrap',
      }),
    )
      .named('btn_collapse')
      .style({
        display: () => (this.hudGoalMode.value === 'collapse' ? 'flex' : 'none'),
        minHeight: TE_LAYOUT.minTouchHeight,
        backgroundColor: TE_THEME.accent.amber,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: TE_THEME.radius.md,
        justifyContent: 'center',
        alignItems: 'center',
        $pressed: TE_MOTION.pressed,
      })
      .onLayout((box) => {
        if (box.width > 0 && this.hudGoalMode.value === 'collapse') {
          this.syncCollapsePulse(true)
        }
      })
      .onClick(() => this.startCollapseSequence())
    this.collapseCtaBtn = collapseCtaBtn

    const orderRadioBar = UIColumn(
      UIRow(orderInfoBtn, skipOrderBtn).style({
        gap: 6,
        alignItems: 'center',
      }),
      collapseCtaBtn,
    ).style({
      gap: 6,
      alignItems: 'stretch',
    })

    const resonanceFill = UIBox().style({
      height: 6,
      width: () => `${this.hudResonancePct.value}%`,
      backgroundColor: () =>
        this.hudResonancePct.value >= 100 ? TE_THEME.accent.amber : TE_THEME.accent.phosphor,
      borderRadius: TE_THEME.radius.sm,
    })

    const resonanceTrack = UIBox(resonanceFill).style({
      height: 6,
      backgroundColor: TE_THEME.bg.track,
      borderRadius: TE_THEME.radius.sm,
      alignItems: 'flex-start',
      justifyContent: 'flex-start',
    })

    const codexBtn = UIButton(
      UIText('Кодекс').style({
        fontSize: 11,
        color: TE_THEME.text.primary,
        fontWeight: 'bold',
      }),
    )
      .named('btn_codex')
      .style({
        backgroundColor: TE_THEME.bg.surfaceElevated,
        borderWidth: 1,
        borderColor: TE_THEME.border.strong,
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderRadius: TE_THEME.radius.md,
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => {
        this.input.cancelAll()
        this.codexModal.open(
          this.progression.getState(),
          this.bodies.filter((b) => !b.inPlasma).map((b) => b.element),
        )
      })

    const soundBtn = UIButton(
      UIText(() => this.hudSoundLabel.value).style({
        fontSize: 11,
        color: TE_THEME.text.secondary,
      }),
    )
      .named('btn_sound')
      .style({
        backgroundColor: TE_THEME.bg.surface,
        borderWidth: 1,
        borderColor: TE_THEME.border.hairline,
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderRadius: TE_THEME.radius.md,
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => {
        const enabled = this.audio.toggleSound()
        this.hudSoundLabel.value = enabled ? 'Звук' : 'Тихо'
      })

    const dbgBtn = UIButton(
      UIText(() => (this.hudDebugHitboxes.value ? 'DBG:ON' : 'DBG')).style({
        fontSize: 11,
        color: TE_THEME.text.primary,
        fontWeight: 'bold',
      }),
    )
      .named('btn_dbg')
      .style({
        backgroundColor: () =>
          this.hudDebugHitboxes.value ? TE_THEME.accent.phosphor : TE_THEME.bg.surface,
        borderWidth: 1,
        borderColor: TE_THEME.border.hairline,
        padding: 6,
        borderRadius: TE_THEME.radius.md,
      })
      .onClick(() => this.toggleDebugHitboxes())

    const mutatorBadgePill = UIRow(
      UIBox().style({
        width: 6,
        height: 6,
        borderRadius: TE_THEME.radius.pill,
        backgroundColor: () => this.hudMutatorColor.value,
        flexShrink: 0,
      }),
      UIText(() => this.hudMutatorBadge.value).style({
        fontSize: 10,
        fontWeight: 'bold',
        color: TE_THEME.text.primary,
        textWrap: 'nowrap',
      }),
    )
      .named('hud_mutator_badge')
      .style({
        display: () => (this.hudMutatorBadge.value.length > 0 ? 'flex' : 'none'),
        backgroundColor: TE_THEME.bg.surfaceElevated,
        borderWidth: 1,
        borderColor: () => this.hudMutatorColor.value,
        borderRadius: TE_THEME.radius.md,
        paddingHorizontal: 7,
        paddingVertical: 4,
        gap: 5,
        alignItems: 'center',
        flexShrink: 0,
      })

    const statusRow = UIRow(
      UIText(() => this.hudResonance.value)
        .named('hud_resonance')
        .style({
          fontSize: 11,
          color: TE_THEME.accent.phosphor,
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
        }),
      mutatorBadgePill,
      codexBtn,
      soundBtn,
      SHOW_DEBUG_HUD ? dbgBtn : null,
    ).style({ gap: 6, alignItems: 'center' })

    const topPanelCard = UIColumn(orderRadioBar, resonanceTrack, statusRow).style({
      gap: 6,
      backgroundColor: TE_THEME.bg.panel,
      borderWidth: () =>
        this.hudGoalMode.value === 'collapse' || this.hudGoalMode.value === 'penalty' ? 2 : 1,
      borderColor: () =>
        this.hudGoalMode.value === 'penalty'
          ? TE_THEME.accent.danger
          : this.hudGoalMode.value === 'collapse' ||
              (this.hudGoalMode.value === 'order' && this.hudIsScannerOrder.value)
            ? TE_THEME.accent.amber
            : TE_THEME.border.hairline,
      padding: 10,
      borderRadius: TE_THEME.radius.lg,
      alignItems: 'stretch',
    })
    this.topPanelCard = topPanelCard

    const topPanel = UIWidget(topPanelCard)
      .style({
        left: TE_LAYOUT.hudSideInset,
        right: TE_LAYOUT.hudSideInset,
        top: 'comfort-top',
      })
      .onLayout((box) => {
        const topBottom = Math.max(120, Math.round(box.top + box.height + 8))
        this.topPanelBottomPx.value = topBottom
        this.measuredTopMarginPx = topBottom + 2
        this.chamberLayoutDirty = true
      })

    // Animated non-blocking Thermal-Printer flavor toast positioned cleanly below topPanel (tap to dismiss)
    const toastDismissBtn = UIButton(
      UIBox().style({
        width: 4,
        alignSelf: 'stretch',
        backgroundColor: () => this.toastAccent.value,
        borderRadius: TE_THEME.radius.sm,
        flexShrink: 0,
      }),
      UIColumn(
        UIRow(
          UIText(() => this.toastCode.value).style({
            fontSize: 11,
            fontWeight: 'bold',
            color: TE_THEME.text.onAccent,
            backgroundColor: () => this.toastAccent.value,
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: TE_THEME.radius.sm,
            flexShrink: 0,
          }),
          UIText(() => this.toastName.value).style({
            fontSize: 13.5,
            fontWeight: 'bold',
            color: TE_THEME.text.primary,
            flexGrow: 1,
            flexShrink: 1,
            minWidth: 0,
            textWrap: 'wrap',
          }),
          UIText(() => (this.toastIsNew.value ? '★ НОВОЕ' : this.toastModeTag.value)).style({
            fontSize: 9.5,
            fontWeight: 'bold',
            color: () => (this.toastIsNew.value ? TE_THEME.text.onAccent : TE_THEME.text.secondary),
            backgroundColor: () =>
              this.toastIsNew.value ? TE_THEME.accent.amber : TE_THEME.bg.surfaceElevated,
            paddingHorizontal: 5,
            paddingVertical: 2,
            borderRadius: TE_THEME.radius.sm,
            flexShrink: 0,
          }),
        ).style({
          gap: 6,
          alignItems: 'center',
          minWidth: 0,
        }),
        UIText(() => this.toastFlavor.value).style({
          fontSize: 12.5,
          color: TE_THEME.text.secondary,
          flexShrink: 1,
          minWidth: 0,
          textWrap: 'wrap',
        }),
      ).style({
        gap: 4,
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        alignItems: 'stretch',
      }),
    )
      .named('btn_toast_dismiss')
      .style({
        alignSelf: 'stretch',
        overflow: 'hidden',
        minWidth: 0,
        gap: 9,
        alignItems: 'center',
        justifyContent: 'flex-start',
        backgroundColor: TE_THEME.bg.panel,
        borderWidth: 1,
        borderColor: TE_THEME.border.strong,
        borderRadius: TE_THEME.radius.md,
        paddingHorizontal: 10,
        paddingVertical: 8,
        pointerEvents: () => (this.toastVisible.value ? 'all' : 'none'),
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => {
        if (!this.toastVisible.value) return
        this.toastVisible.value = false
        this.toastRemainingMs = 0
      })

    const flavorToast = UIWidget(toastDismissBtn)
      .named('hud_flavor_toast')
      .style({
        display: 'none',
        left: TE_LAYOUT.hudSideInset,
        right: TE_LAYOUT.hudSideInset,
        top: () => this.topPanelBottomPx.value,
        opacity: 0,
        transform: 'translateY(-12px)',
        pointerEvents: 'none',
        $visible: {
          display: 'flex',
          opacity: 1,
          transform: 'translateY(0px)',
          pointerEvents: 'all',
          duration: TE_MOTION.toastEnterMs,
          easing: 'outCubic',
        },
      })
      .class({ visible: () => this.toastVisible.value })

    // Floating status/hint banner (bottom-aligned above bottomBar with $visible fade+slide animation)
    const banner = UIWidget(
      UIText(() => this.hudBanner.value)
        .named('hud_banner')
        .style({
          fontSize: 12,
          color: TE_THEME.accent.amber,
          backgroundColor: TE_THEME.bg.panel,
          borderWidth: 1,
          borderColor: TE_THEME.border.strong,
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: TE_THEME.radius.md,
          flexShrink: 1,
          minWidth: 0,
          textWrap: 'wrap',
          textAlign: 'center',
        }),
    )
      .style({
        display: 'none',
        left: TE_LAYOUT.hudSideInset + 8,
        right: TE_LAYOUT.hudSideInset + 8,
        bottom: () => this.bottomBarClearancePx.value,
        pointerEvents: 'none',
        opacity: 0,
        transform: 'translateY(10px)',
        $visible: {
          display: 'flex',
          opacity: 1,
          transform: 'translateY(0px)',
          duration: TE_MOTION.bannerEnterMs,
          easing: 'outCubic',
        },
      })
      .class({ visible: () => this.hudBanner.value.length > 0 })

    // Compact non-scrolling Quick Dock: 4 pinned starters + recent crafted/scanned chip + ⊞ ВСЕ (N) sheet button
    const starterDockButtons = getStarterElements(this.seed).map((el) =>
      UIButton(
        UIBox(
          UIText(el.code).style({
            fontSize: 10,
            fontWeight: 'bold',
            color: TE_THEME.text.onAccent,
            textWrap: 'nowrap',
          }),
        ).style({
          backgroundColor: el.color_primary,
          paddingHorizontal: 6,
          paddingVertical: 1,
          borderRadius: TE_THEME.radius.sm,
        }),
        UIText(el.name).style({
          fontSize: 9,
          fontWeight: 'bold',
          color: TE_THEME.text.secondary,
          width: '100%',
          maxWidth: '100%',
          minWidth: 0,
          textWrap: 'nowrap',
          lineClamp: 1,
          textOverflow: 'ellipsis',
          textAlign: 'center',
        }),
      )
        .named(`dock_${el.id}`)
        .style({
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          overflow: 'hidden',
          gap: 2,
          flexGrow: 1,
          flexBasis: 0,
          minWidth: 0,
          minHeight: 42,
          paddingHorizontal: 4,
          paddingVertical: 4,
          backgroundColor: TE_THEME.bg.dockChip,
          borderRadius: TE_THEME.radius.md,
          borderWidth: 1,
          borderColor: TE_THEME.border.hairline,
          pointerEvents: () => (this.hudGoalMode.value === 'penalty' ? 'none' : 'all'),
          $pressed: TE_MOTION.pressed,
        })
        .onClick(() => {
          this.trySpawnFromUser(el)
        }),
    )

    const recentQuickBtn = UIButton(
      UIRow(
        UIBox(
          UIText(() => this.recentQuickElement.value?.code ?? '').style({
            fontSize: 9.5,
            fontWeight: 'bold',
            color: TE_THEME.text.onAccent,
            textWrap: 'nowrap',
          }),
        ).style({
          backgroundColor: () =>
            this.recentQuickElement.value?.color_primary ?? TE_THEME.bg.surfaceElevated,
          paddingHorizontal: 5,
          paddingVertical: 1,
          borderRadius: TE_THEME.radius.sm,
          flexShrink: 0,
        }),
        UIText(() => {
          const el = this.recentQuickElement.value
          if (!el) return ''
          return (BEHAVIOR_META[el.behavior] ?? BEHAVIOR_META.neutral).icon
        }).style({
          fontSize: 10,
          color: () => {
            const el = this.recentQuickElement.value
            if (!el || el.behavior === 'neutral') return TE_THEME.text.muted
            return (BEHAVIOR_META[el.behavior] ?? BEHAVIOR_META.neutral).accentColor
          },
          flexShrink: 0,
        }),
      ).style({
        gap: 3,
        alignItems: 'center',
        justifyContent: 'center',
      }),
      UIText(() => {
        const el = this.recentQuickElement.value
        return el ? truncateLabel(el.name, 10) : ''
      }).style({
        fontSize: 9,
        fontWeight: 'bold',
        color: TE_THEME.text.primary,
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        textWrap: 'nowrap',
        lineClamp: 1,
        textOverflow: 'ellipsis',
        textAlign: 'center',
      }),
    )
      .named('btn_dock_recent')
      .style({
        display: () => (this.recentQuickElement.value ? 'flex' : 'none'),
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        overflow: 'hidden',
        gap: 2,
        flexGrow: 1.4,
        flexBasis: 0,
        minWidth: 0,
        minHeight: 42,
        paddingHorizontal: 5,
        paddingVertical: 4,
        backgroundColor: TE_THEME.bg.surface,
        borderRadius: TE_THEME.radius.md,
        borderWidth: 1,
        borderColor: TE_THEME.border.strong,
        pointerEvents: () => (this.hudGoalMode.value === 'penalty' ? 'none' : 'all'),
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => {
        const el = this.recentQuickElement.value
        if (el) {
          this.trySpawnFromUser(el)
        }
      })

    const elementTrayBtn = UIButton(
      UIText(() => `⊞ ВСЕ (${this.hudDiscoveredCount.value})`).style({
        fontSize: 11,
        fontWeight: 'bold',
        color: TE_THEME.accent.amber,
        textWrap: 'nowrap',
      }),
    )
      .named('btn_element_tray')
      .style({
        minHeight: 42,
        paddingHorizontal: 10,
        backgroundColor: TE_THEME.bg.surfaceElevated,
        borderWidth: 1.5,
        borderColor: TE_THEME.accent.amber,
        borderRadius: TE_THEME.radius.md,
        justifyContent: 'center',
        alignItems: 'center',
        flexShrink: 0,
        pointerEvents: () => (this.hudGoalMode.value === 'penalty' ? 'none' : 'all'),
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => {
        if (this.collapse.isActive() || this.isPenaltyActive()) {
          if (this.isPenaltyActive()) {
            this.vibrate('tick')
            this.showBanner(
              'Сначала сложи оба элемента наказания в колбе!',
              TE_MOTION.bannerDurationMs,
            )
          }
          return
        }
        this.input.cancelAll()
        this.vibrate('tick')
        this.elementTrayModal.open(
          this.dockElements.value,
          this.seed.starters,
          this.feedCharges,
          REACTOR_FEED.MAX_CHARGES,
          this.recentElementIds,
        )
      })

    const quickDock = UIRow(
      ...starterDockButtons,
      recentQuickBtn,
      elementTrayBtn,
    ).style({
      gap: 6,
      alignItems: 'center',
      opacity: () => (this.hudGoalMode.value === 'penalty' ? 0.3 : 1),
      pointerEvents: () => (this.hudGoalMode.value === 'penalty' ? 'none' : 'all'),
    })

    const feedChargesBadge = UIBox(
      UIText(() => this.hudFeedCharges.value).style({
        fontSize: 11,
        fontWeight: 'bold',
        color: TE_THEME.accent.amber,
        textWrap: 'nowrap',
      }),
    )
      .named('hud_feed_charges')
      .style({
        minHeight: TE_LAYOUT.minTouchHeight,
        backgroundColor: TE_THEME.bg.panel,
        paddingHorizontal: 10,
        borderRadius: TE_THEME.radius.md,
        borderWidth: 1,
        borderColor: TE_THEME.border.hairline,
        flexShrink: 0,
      })

    const scanBtn = UIButton(
      UIText('📷 ЧИТ-СКАН').style({
        fontSize: 11,
        color: () =>
          this.hudGoalMode.value === 'order' && this.hudIsScannerOrder.value
            ? TE_THEME.text.onAccent
            : TE_THEME.text.primary,
        fontWeight: 'bold',
        textWrap: 'nowrap',
      }),
    )
      .named('btn_scan')
      .style({
        flexGrow: 1.15,
        flexBasis: 0,
        minWidth: 0,
        minHeight: TE_LAYOUT.minTouchHeight,
        backgroundColor: () =>
          this.hudGoalMode.value === 'order' && this.hudIsScannerOrder.value
            ? TE_THEME.accent.amber
            : TE_THEME.bg.surfaceElevated,
        borderWidth: () =>
          this.hudGoalMode.value === 'order' && this.hudIsScannerOrder.value ? 2 : 1,
        borderColor: () =>
          this.hudGoalMode.value === 'order' && this.hudIsScannerOrder.value
            ? '#FFE082'
            : TE_THEME.border.strong,
        paddingHorizontal: 8,
        borderRadius: TE_THEME.radius.md,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: () => (this.hudGoalMode.value === 'penalty' ? 0.35 : 1),
        pointerEvents: () => (this.hudGoalMode.value === 'penalty' ? 'none' : 'all'),
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => this.openScanner())

    const vortexBtn = UIButton(
      UIText(() => this.hudVortexLabel.value).style({
        fontSize: 11,
        color: TE_THEME.text.onSignal,
        fontWeight: 'bold',
        textWrap: 'nowrap',
      }),
    )
      .named('btn_vortex')
      .style({
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 0,
        minHeight: TE_LAYOUT.minTouchHeight,
        backgroundColor: TE_THEME.accent.signal,
        paddingHorizontal: 8,
        borderRadius: TE_THEME.radius.md,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: () => (this.hudGoalMode.value === 'penalty' ? 0.35 : 1),
        pointerEvents: () => (this.hudGoalMode.value === 'penalty' ? 'none' : 'all'),
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => this.triggerVortexBurst())

    const resetBtn = UIButton(
      UIText('Сброс').style({
        fontSize: 11,
        color: TE_THEME.text.primary,
        fontWeight: 'bold',
        textWrap: 'nowrap',
      }),
    )
      .named('btn_reset')
      .style({
        flexGrow: 0.9,
        flexBasis: 0,
        minWidth: 0,
        minHeight: TE_LAYOUT.minTouchHeight,
        backgroundColor: TE_THEME.bg.surface,
        borderWidth: 1,
        borderColor: TE_THEME.border.strong,
        paddingHorizontal: 8,
        borderRadius: TE_THEME.radius.md,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: () => (this.hudGoalMode.value === 'penalty' ? 0.35 : 1),
        pointerEvents: () => (this.hudGoalMode.value === 'penalty' ? 'none' : 'all'),
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => this.resetChamber())

    const bottomBar = UIWidget(
      UIColumn(
        quickDock,
        UIRow(feedChargesBadge, vortexBtn, scanBtn, resetBtn).style({
          gap: 6,
          alignItems: 'center',
        }),
      ).style({ gap: 8 }),
    )
      .style({
        left: TE_LAYOUT.hudSideInset,
        right: TE_LAYOUT.hudSideInset,
        bottom: 'comfort-bottom',
      })
      .onLayout((box) => {
        this.lastBottomBarTopPx = box.top
        this.lastBottomBarHeightPx = box.height
        const fallbackClearance = Math.round(box.height + TE_LAYOUT.comfortBottom + 10)
        const measuredFromBottom =
          device.height > 0 && box.top > 0 ? Math.round(device.height - box.top + 10) : 0
        this.bottomBarClearancePx.value = Math.max(124, fallbackClearance, measuredFromBottom)
        this.chamberLayoutDirty = true
      })

    this.scene.widgets.append(
      topPanel,
      flavorToast,
      banner,
      bottomBar,
      this.elementTrayModal.modal,
      this.codexModal.modal,
      this.collapseModal.modal,
      this.judgeModal.modal,
      this.mutatorModal.modal,
      this.scannerModal.modal,
    )
  }

  private drainPendingBounceBoosts(nowMs = Date.now()): void {
    if (this.pendingBounceBoosts.length === 0) {
      return
    }
    const isExplosive = this.progression.getState().activeMutatorId === 'explosive_bounce'
    while (this.pendingBounceBoosts.length > 0) {
      const body = this.pendingBounceBoosts.shift()
      if (!body || !isExplosive || body.inPlasma || body.isDragging) continue
      if (nowMs - body.lastBounceBoostAtMs < EXPLOSIVE_BOUNCE_COOLDOWN_MS) continue
      const phys = body.root.get(Physics2D)
      if (!phys) continue
      const vel = phys.velocity
      const speed = Math.hypot(vel.x, vel.y)
      if (speed < EXPLOSIVE_BOUNCE_MIN_SPEED || speed >= EXPLOSIVE_BOUNCE_SPEED_CAP) continue
      const boost = Math.min(EXPLOSIVE_BOUNCE_SPEED_CAP, speed * 1.08 + 18)
      const scale = boost / speed
      phys.velocity = [vel.x * scale, vel.y * scale]
      phys.awake = true
      body.lastBounceBoostAtMs = nowMs
    }
  }

  private drainPendingImpactPlasmas(): void {
    while (this.pendingImpactPlasmas.length > 0) {
      const pending = this.pendingImpactPlasmas.shift()
      if (!pending) continue
      const { bodyA, bodyB, chainSparkSourceId } = pending
      const cond: Condition = pending.condition ?? 'impact'
      if (this.plasmas.length >= PHYSICS_CONSTANTS.MAX_PARALLEL_PLASMAS) continue
      if (bodyA.inPlasma || bodyB.inPlasma) continue
      if (!this.bodies.includes(bodyA) || !this.bodies.includes(bodyB)) continue

      if (cond === 'centrifuge') {
        if (this.vortex.mergesInCycle >= PHYSICS_CONSTANTS.CENTRIFUGE_MAX_MERGES_PER_CYCLE) continue
        const midX = (bodyA.root.position.x + bodyB.root.position.x) * 0.5
        const midY = (bodyA.root.position.y + bodyB.root.position.y) * 0.5
        this.vortex.mergesInCycle += 1
        this.vibrate('medium')
        this.spawnShockwave(midX, midY, TE_THEME.accent.signal, 22, 2.4, 240)
        this.startPlasma(bodyA, bodyB, 'centrifuge', null)
        continue
      }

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

  private syncChamberLayoutIfNeeded(): void {
    const liveW = device.width > 0 ? device.width : this.measuredScreenW
    const liveH = device.height > 0 ? device.height : this.measuredScreenH
    if (liveW > 0 && liveW !== this.measuredScreenW) {
      this.measuredScreenW = liveW
      this.chamberLayoutDirty = true
    }
    if (liveH > 0 && liveH !== this.measuredScreenH) {
      this.measuredScreenH = liveH
      this.chamberLayoutDirty = true
    }
    if (!this.chamberLayoutDirty) {
      return
    }

    const screenW = this.measuredScreenW
    const screenH = this.measuredScreenH
    if (screenW <= 0 || screenH <= 0) {
      return
    }
    this.chamberLayoutDirty = false

    let bottomMarginPx: number | undefined
    if (this.lastBottomBarHeightPx > 0) {
      const fallbackClearance = Math.round(this.lastBottomBarHeightPx + TE_LAYOUT.comfortBottom + 10)
      const measuredFromBottom =
        this.lastBottomBarTopPx > 0 ? Math.round(screenH - this.lastBottomBarTopPx + 10) : 0
      const clearance = Math.max(124, fallbackClearance, measuredFromBottom)
      this.bottomBarClearancePx.value = clearance
      bottomMarginPx = clearance
    }

    const nextBounds = computeChamberBounds(
      screenW,
      screenH,
      this.measuredTopMarginPx,
      bottomMarginPx,
    )

    if (!applyChamberBounds(this.bounds, nextBounds)) {
      return
    }

    for (const node of this.chamberWallNodes) {
      this.scene.remove(node)
      node.destroy()
    }
    this.chamberWallNodes = createChamberWalls(this.scene, this.bounds)

    const centerX = (this.bounds.left + this.bounds.right) * 0.5
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5

    if (this.overheatFramePath) {
      const wasVisible = this.overheatFramePath.visible
      this.scene.remove(this.overheatFramePath)
      this.overheatFramePath.destroy()
      this.overheatFramePath = Path2D.roundRect([this.bounds.width, this.bounds.height], 24, {
        position: [centerX, centerY],
        stroke: { width: 4, units: 'px', color: TE_THEME.accent.danger },
      })
      this.overheatFramePath.z = 8
      this.overheatFramePath.visible = wasVisible
      this.scene.add(this.overheatFramePath)
    }

    if (this.dbgWallsPath) {
      const wasVisible = this.dbgWallsPath.visible
      const innerBottom = this.bounds.bottom + this.bounds.innerBottomPad
      const innerTop = this.bounds.top - this.bounds.innerTopPad
      const innerLeft = this.bounds.left + this.bounds.innerSidePad
      const innerRight = this.bounds.right - this.bounds.innerSidePad
      this.scene.remove(this.dbgWallsPath)
      this.dbgWallsPath.destroy()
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
      this.dbgWallsPath.visible = wasVisible
      this.scene.add(this.dbgWallsPath)
    }

    const [ventX, ventY] = this.getVentSlotCenter()
    if (this.ventPath) this.ventPath.position = [ventX, ventY]
    if (this.ventIconA) this.ventIconA.position = [ventX, ventY + 11]
    if (this.ventIconB) this.ventIconB.position = [ventX, ventY + 11]
    if (this.ventSubLabel) this.ventSubLabel.position = [ventX, ventY - 15]

    const [deliverX, deliverY] = this.getDeliverSlotCenter()
    if (this.deliverGatePath) this.deliverGatePath.position = [deliverX, deliverY]
    if (this.deliverIcon) this.deliverIcon.position = [deliverX, deliverY + 11]
    if (this.deliverGateSubLabel) this.deliverGateSubLabel.position = [deliverX, deliverY - 15]

    for (const body of this.bodies) {
      if (body.inPlasma) continue
      clampBodyToChamber(body.root, body.radius, this.bounds, FREE_FLIGHT_MAX_SPEED, body.isDragging)
    }
  }

  updateBefore(dt: number): void {
    this.syncChamberLayoutIfNeeded()
    if (!this.startersSpawned) {
      this.startersSpawned = true
      this.spawnInitialBodies()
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

    // Drain impact collisions and explosive bounce boosts queued during the previous Box2D step.
    this.drainPendingImpactPlasmas()
    this.drainPendingBounceBoosts(nowMs)

    // Feed world gravity and velocity inputs strictly BEFORE Box2D steps.
    Physics2D.gravity = this.computeEffectiveGravity()
    if (this.motion.detectOverheatShake(safeDt)) {
      this.triggerOverheatShake()
    }

    this.input.update(safeDt)
    this.performance.updateBefore(safeDt, this.bodies, {
      onShake: (intensity, dur) => this.shake.trigger(intensity, dur),
    })
    updateElementBehaviors(this.bodies, safeDt, nowMs, this.getBehaviorCallbacks())
    this.updateVortex(safeDt, nowMs)

    for (const body of this.bodies) {
      if (body.inPlasma || body.isDragging) continue
      clampBodyVelocity(body.root, FREE_FLIGHT_MAX_SPEED)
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
    const dtMs = safeDt * 1000

    // 2. Post-step gentle synthesis charging & active plasma animation + chamber performances
    this.updateGentlePairs(safeDt, nowMs)
    this.updatePlasmas(safeDt)
    this.performance.update(safeDt)

    // 2.5 Recharge Reactor Feed charges (1 charge per 1600ms)
    if (this.feedCharges < REACTOR_FEED.MAX_CHARGES) {
      this.feedRechargeAccumMs += dtMs
      while (
        this.feedRechargeAccumMs >= REACTOR_FEED.RECHARGE_MS &&
        this.feedCharges < REACTOR_FEED.MAX_CHARGES
      ) {
        this.feedRechargeAccumMs -= REACTOR_FEED.RECHARGE_MS
        this.setFeedCharges(this.feedCharges + 1)
      }
    } else {
      this.feedRechargeAccumMs = 0
    }

    // 3. Emergency tunnel rescue + visual rotation (labels stay upright) + spark glow pulse
    for (const body of this.bodies) {
      if (body.inPlasma) continue
      clampBodyToChamber(body.root, body.radius, this.bounds, FREE_FLIGHT_MAX_SPEED, body.isDragging)
      body.visualSpinDeg = (body.visualSpinDeg + body.spinRateDegPerSec * safeDt) % 360
      body.shapeSprite.rotation = body.visualSpinDeg

      const targetGlowOpacity = nowMs <= body.sparkBoostedUntilMs ? 0.65 : TE_THEME.glowOpacity
      if (body.glowSprite.opacity !== targetGlowOpacity) {
        body.glowSprite.opacity = targetGlowOpacity
      }

      // Subtle rotation on aura arcs
      if (
        body.element.behavior === 'neutral' ||
        body.element.behavior === 'orbit' ||
        body.element.behavior === 'chain_spark'
      ) {
        body.auraPath.rotation = (body.auraPath.rotation + 45 * safeDt) % 360
      }
    }

    // 3.5 Side slots (Vent right / Deliver left) visibility while dragging + overheat flash timer
    const hasDrag = this.input.hasActiveDrag()
    const inPenalty = this.isPenaltyActive()
    if (this.ventPath) {
      const showVent = hasDrag && !inPenalty
      if (this.ventPath.visible !== showVent) {
        this.ventPath.visible = showVent
      }
      if (this.ventIconA && this.ventIconA.visible !== showVent) {
        this.ventIconA.visible = showVent
      }
      if (this.ventIconB && this.ventIconB.visible !== showVent) {
        this.ventIconB.visible = showVent
      }
      if (this.ventSubLabel && this.ventSubLabel.visible !== showVent) {
        this.ventSubLabel.visible = showVent
      }
      if (showVent) {
        const nearVent = this.input
          .getDraggedBodies()
          .some((b) => this.isPointInVentZone(b.root.position.x, b.root.position.y))
        if (nearVent !== this.ventHighlighted) {
          this.ventHighlighted = nearVent
          if (nearVent) {
            this.vibrate('tick')
          }
          const iconStroke = {
            width: 2.6,
            units: 'px' as const,
            color: nearVent ? '#FEE2E2FF' : '#F87171CC',
            cap: 'round' as const,
          }
          this.ventPath.stroke = {
            width: nearVent ? 3 : 2,
            units: 'px',
            color: nearVent ? '#F87171FF' : '#EF444499',
          }
          this.ventPath.fill = nearVent ? '#EF444455' : '#EF444424'
          if (this.ventIconA) this.ventIconA.stroke = iconStroke
          if (this.ventIconB) this.ventIconB.stroke = iconStroke
          if (this.ventSubLabel) {
            this.ventSubLabel.color = nearVent ? '#FEE2E2FF' : '#F87171CC'
          }
        }
      } else if (this.ventHighlighted) {
        this.ventHighlighted = false
        const iconStroke = {
          width: 2.6,
          units: 'px' as const,
          color: '#F87171CC',
          cap: 'round' as const,
        }
        this.ventPath.stroke = { width: 2, units: 'px', color: '#EF444499' }
        this.ventPath.fill = '#EF444424'
        if (this.ventIconA) this.ventIconA.stroke = iconStroke
        if (this.ventIconB) this.ventIconB.stroke = iconStroke
        if (this.ventSubLabel) {
          this.ventSubLabel.color = '#F87171CC'
        }
      }
    }

    if (this.deliverGatePath) {
      const showDeliver =
        hasDrag &&
        !this.judgeInFlight &&
        !this.collapse.isActive() &&
        !inPenalty &&
        this.isOnboardingComplete()
      if (this.deliverGatePath.visible !== showDeliver) {
        this.deliverGatePath.visible = showDeliver
        if (this.deliverIcon) this.deliverIcon.visible = showDeliver
        if (this.deliverGateSubLabel) this.deliverGateSubLabel.visible = showDeliver
      }
      if (showDeliver) {
        const nearDeliver = this.input
          .getDraggedBodies()
          .some((b) => this.isPointInDeliverZone(b.root.position.x, b.root.position.y))
        if (nearDeliver !== this.deliverHighlighted) {
          this.deliverHighlighted = nearDeliver
          if (nearDeliver) {
            this.vibrate('tick')
          }
          const iconColor = nearDeliver ? TE_THEME.text.primary : TE_THEME.accent.phosphor
          this.deliverGatePath.stroke = {
            width: nearDeliver ? 3 : 2,
            units: 'px',
            color: nearDeliver ? '#6EE7B7FF' : '#4D9E7AAA',
          }
          this.deliverGatePath.fill = nearDeliver ? '#4D9E7A66' : '#4D9E7A28'
          if (this.deliverIcon) {
            this.deliverIcon.stroke = {
              width: 2.6,
              units: 'px',
              color: iconColor,
              cap: 'round',
              join: 'round',
            }
          }
          if (this.deliverGateSubLabel) {
            this.deliverGateSubLabel.color = iconColor
          }
        }
      } else if (this.deliverHighlighted) {
        this.deliverHighlighted = false
        this.deliverGatePath.stroke = { width: 2, units: 'px', color: '#4D9E7AAA' }
        this.deliverGatePath.fill = '#4D9E7A28'
        if (this.deliverIcon) {
          this.deliverIcon.stroke = {
            width: 2.6,
            units: 'px',
            color: TE_THEME.accent.phosphor,
            cap: 'round',
            join: 'round',
          }
        }
        if (this.deliverGateSubLabel) {
          this.deliverGateSubLabel.color = TE_THEME.accent.phosphor
        }
      }
    }

    if (this.overheatFlashRemainingMs > 0) {
      this.overheatFlashRemainingMs = Math.max(0, this.overheatFlashRemainingMs - dtMs)
      if (this.overheatFramePath) {
        this.overheatFramePath.visible = this.overheatFlashRemainingMs > 0
      }
    }

    // 3.6 Live quest progress arcs (~20 Hz) & live Quest Coach HUD (~4 Hz)
    this.liveVisualAccumMs += dtMs
    if (this.liveVisualAccumMs >= 50) {
      this.liveVisualAccumMs = 0
      this.updateLiveQuestVisuals()
    }

    this.questRefreshAccumMs += dtMs
    if (this.questRefreshAccumMs >= 250) {
      this.questRefreshAccumMs = 0
      this.refreshQuestCoach(nowMs)
    }

    // 4. Transient VFX, Camera2D shake, banner timer & FPS HUD
    this.updateEffects(safeDt)
    this.shake.update(this.scene.camera, safeDt)

    if (this.toastRemainingMs > 0) {
      this.toastRemainingMs -= dtMs
      if (this.toastRemainingMs <= 0) {
        this.toastVisible.value = false
      }
    }

    if (this.bannerRemainingMs > 0) {
      this.bannerRemainingMs -= dtMs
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
    }
  }

  private updateLiveQuestVisuals(): void {
    let bestQuestOrbit: ColliderBody | null = null
    let fallbackSoloOrbit: ColliderBody | null = null
    let bestSlow: ColliderBody | null = null

    const resolveOrbitTetherStart = (orbitBody: ColliderBody): [number, number] | null => {
      if (orbitBody.orbitAnchorId === null) return null
      if (orbitBody.orbitAnchorId === ORBIT_CENTER_ANCHOR_ID) {
        return [
          (this.bounds.left + this.bounds.right) * 0.5,
          (this.bounds.top + this.bounds.bottom) * 0.5,
        ]
      }
      const anchor = this.bodies.find(
        (b) => !b.inPlasma && b.instanceId === orbitBody.orbitAnchorId,
      )
      if (!anchor) return null
      const aPos = anchor.root.position
      return [aPos.x, aPos.y]
    }

    for (const body of this.bodies) {
      if (body.inPlasma) continue
      if (body.element.behavior === 'orbit' && body.orbitAnchorId !== null) {
        if (
          body.orbitDurationSec > 0.03 &&
          (!bestQuestOrbit || body.orbitDurationSec > bestQuestOrbit.orbitDurationSec)
        ) {
          bestQuestOrbit = body
        } else if (!fallbackSoloOrbit && resolveOrbitTetherStart(body) !== null) {
          fallbackSoloOrbit = body
        }
      }
      if (
        body.element.behavior === 'unstable' &&
        body.slowedDurationSec > 0.03 &&
        (!bestSlow || body.slowedDurationSec > bestSlow.slowedDurationSec)
      ) {
        bestSlow = body
      }
    }

    const bestOrbit = bestQuestOrbit ?? fallbackSoloOrbit
    const tetherStart = bestOrbit ? resolveOrbitTetherStart(bestOrbit) : null

    if (bestOrbit && tetherStart) {
      const bPos = bestOrbit.root.position
      if (this.orbitTetherPath) {
        this.orbitTetherPath.visible = true
        this.orbitTetherPath.points = [tetherStart, [bPos.x, bPos.y]]
      }

      if (this.orbitProgressPath) {
        if (bestOrbit.orbitDurationSec > 0.03) {
          const progress = Math.min(
            1,
            bestOrbit.orbitDurationSec / RESONANCE_RULES.ORBIT_SUSTAINED_MIN_SEC,
          )
          const sweep = Math.max(0.18, progress * Math.PI * 2)
          this.orbitProgressPath.visible = true
          this.orbitProgressPath.position = [bPos.x, bPos.y]
          this.orbitProgressPath.points = buildArcPoints(
            bestOrbit.radius + 11,
            Math.PI * 0.5,
            Math.PI * 0.5 - sweep,
            ARC_SEGMENTS,
          )
        } else {
          this.orbitProgressPath.visible = false
        }
      }
    } else {
      if (this.orbitTetherPath) this.orbitTetherPath.visible = false
      if (this.orbitProgressPath) this.orbitProgressPath.visible = false
    }

    if (bestSlow && this.slowProgressPath) {
      const sPos = bestSlow.root.position
      const progress = Math.min(
        1,
        bestSlow.slowedDurationSec / RESONANCE_RULES.UNSTABLE_SLOWED_MIN_SEC,
      )
      const sweep = Math.max(0.18, progress * Math.PI * 2)
      this.slowProgressPath.visible = true
      this.slowProgressPath.position = [sPos.x, sPos.y]
      this.slowProgressPath.points = buildArcPoints(
        bestSlow.radius + 12,
        Math.PI * 0.5,
        Math.PI * 0.5 - sweep,
        ARC_SEGMENTS,
      )
    } else if (this.slowProgressPath) {
      this.slowProgressPath.visible = false
    }
  }
}
