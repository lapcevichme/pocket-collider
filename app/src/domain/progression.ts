// Pure TypeScript progression engine for Pocket Collider.
// Zero external npm imports, zero LeCodes SDK globals, no localization APIs, no top-level await.

import { JUDGE_PATIENCE, RESONANCE_RULES } from './constants'
import { QUANTUM_ORDERS, getOrderById, getPenaltyScenarioById, pickNextOrder } from './orders'
import type {
  CollapseResult,
  Condition,
  DiscoveredFormula,
  ElementBehavior,
  ElementDef,
  ElementShape,
  JudgeApiResponse,
  MutatorId,
  OnboardingProgress,
  OnboardingStepId,
  OrderPenaltyResult,
  PenaltyScenarioDef,
  PenaltyScenarioId,
  PhysicsEvent,
  ProgressionSnapshot,
  ProgressionUpdate,
  QuestDef,
  QuestProgress,
  SeedGraphData,
  SuperArtifactDef,
  SynthesisResult,
} from './types'

export interface ProgressionEngine {
  getState(): ProgressionSnapshot
  recordDiscovery(result: SynthesisResult, a: ElementDef, b: ElementDef): ProgressionUpdate
  recordPhysicsEvent(event: PhysicsEvent, nowMs?: number): ProgressionUpdate
  completeOnboardingStep(step: OnboardingStepId): ProgressionSnapshot
  recordOrderSubmission(orderId: string, judgeResult: JudgeApiResponse): ProgressionUpdate
  applyOrderAttempt(
    orderId: string,
    element: ElementDef,
    judgeResult: JudgeApiResponse,
    starterIds?: ReadonlyArray<string>,
  ): OrderPenaltyResult
  completePenaltyScenario(): ProgressionSnapshot
  skipCurrentOrder(): ProgressionSnapshot
  setActiveMutator(mutatorId: MutatorId | null): ProgressionSnapshot
  unlockElement(element: ElementDef): ProgressionUpdate
  registerScannedElement(element: ElementDef): ProgressionUpdate
  triggerCollapse(activeElements: ElementDef[]): CollapseResult
  markSandboxMode(): ProgressionSnapshot
  resetFlaskOnly(): void
  serialize(): string
}

const SNAPSHOT_VERSION = 6
const QUEST_EVENT_COOLDOWN_MS = 5000

const QUEST_IDS: ReadonlyArray<QuestDef['id']> = ['q1', 'q2', 'q3', 'q4']

const VALID_ONBOARDING_STEPS: ReadonlySet<OnboardingStepId> = new Set([
  'gentle',
  'impact',
  'centrifuge',
  'shake',
])

const VALID_MUTATOR_IDS: ReadonlySet<MutatorId> = new Set([
  'antigravity',
  'explosive_bounce',
  'hyper_magnet',
  'chain_chaos',
  'turbo_vortex',
  'heavy_anvil',
])

const VALID_SHAPES: ReadonlySet<ElementShape> = new Set([
  'orb',
  'hex',
  'crystal',
  'ring',
  'star',
  'core',
  'wave',
])

const VALID_BEHAVIORS: ReadonlySet<ElementBehavior> = new Set([
  'neutral',
  'gravity_well',
  'repel',
  'orbit',
  'unstable',
  'chain_spark',
  'time_slow',
])

const VALID_CONDITIONS: ReadonlySet<Condition> = new Set(['gentle', 'impact', 'centrifuge'])

const FALLBACK_QUESTS: Record<QuestDef['id'], QuestDef> = {
  q1: {
    id: 'q1',
    title: 'Запусти орбиту',
    hint: 'Удержи тело на орбите вокруг грави-ядра',
    type: 'state_orbit',
  },
  q2: {
    id: 'q2',
    title: 'Укроти распад',
    hint: 'Замедли нестабильный элемент куполом времени',
    type: 'state_time_slow_unstable',
  },
  q3: {
    id: 'q3',
    title: 'Цепной импульс',
    hint: 'Передай искру и запусти ударный синтез',
    type: 'state_chain_impact',
  },
  q4: {
    id: 'q4',
    title: 'Слияние в Вихре',
    hint: 'Включи Вихрь и слей пару в ядре',
    type: 'condition_centrifuge',
  },
}

const FALLBACK_ARTIFACT: SuperArtifactDef = {
  id: 'artifact_singularity_heart',
  name: 'Сердце Сингулярности',
  code: 'Sg',
  title: 'Сингулярный Алхимик',
  dominant_behavior: 'gravity_well',
  color_primary: '#A855F7',
  color_secondary: '#F3E8FF',
  flavor: 'Материя подчинилась твоей гравитации.',
}

interface PhysicsEventRule {
  eligible: boolean
  questId: QuestDef['id'] | null
  delta: number
  cooldownMs: number
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

function clampResonance(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  if (value < 0) {
    return 0
  }
  if (value > RESONANCE_RULES.MAX_RESONANCE) {
    return RESONANCE_RULES.MAX_RESONANCE
  }
  return value
}

function cloneElement(el: ElementDef): ElementDef {
  return {
    id: el.id,
    name: el.name,
    code: el.code,
    shape: el.shape,
    color_primary: el.color_primary,
    color_secondary: el.color_secondary,
    behavior: el.behavior,
    mass: el.mass,
    gravity_scale: el.gravity_scale,
    radius: el.radius,
    flavor: el.flavor,
  }
}

function cloneQuestDef(quest: QuestDef): QuestDef {
  return {
    id: quest.id,
    title: quest.title,
    hint: quest.hint,
    type: quest.type,
  }
}

function cloneArtifact(artifact: SuperArtifactDef): SuperArtifactDef {
  return {
    id: artifact.id,
    name: artifact.name,
    code: artifact.code,
    title: artifact.title,
    dominant_behavior: artifact.dominant_behavior,
    color_primary: artifact.color_primary,
    color_secondary: artifact.color_secondary,
    flavor: artifact.flavor,
  }
}

function cloneOnboarding(onboarding: OnboardingProgress): OnboardingProgress {
  return {
    gentle: onboarding.gentle,
    impact: onboarding.impact,
    centrifuge: onboarding.centrifuge,
    shake: onboarding.shake,
  }
}

function cloneSnapshot(state: ProgressionSnapshot): ProgressionSnapshot {
  const discoveredElements: Record<string, ElementDef> = {}
  const keys = Object.keys(state.discoveredElements)
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]
    discoveredElements[key] = cloneElement(state.discoveredElements[key])
  }

  return {
    version: state.version,
    resonance: state.resonance,
    collapsedOnce: state.collapsedOnce,
    sandboxMode: state.sandboxMode,
    discoveredElements,
    discoveredOrder: state.discoveredOrder.slice(),
    formulas: state.formulas.map((formula) => ({
      aId: formula.aId,
      bId: formula.bId,
      condition: formula.condition,
      resultId: formula.resultId,
    })),
    quests: state.quests.map((quest) => {
      const copy: QuestProgress = {
        id: quest.id,
        completed: quest.completed,
      }
      if (quest.completedAtMs !== undefined) {
        copy.completedAtMs = quest.completedAtMs
      }
      return copy
    }),
    unlockedArtifacts: state.unlockedArtifacts.slice(),
    activeMutatorId: state.activeMutatorId,
    completedOrderIds: state.completedOrderIds.slice(),
    currentOrderIndex: state.currentOrderIndex,
    currentOrderId: state.currentOrderId,
    recentOrderIds: state.recentOrderIds.slice(),
    orderPatience: state.orderPatience,
    orderSubmittedIds: state.orderSubmittedIds.slice(),
    activePenaltyId: state.activePenaltyId,
    penaltyCount: state.penaltyCount,
    recentJudgeVerdicts: state.recentJudgeVerdicts.slice(),
    bestJudgeScore: state.bestJudgeScore,
    collapseCycle: state.collapseCycle,
    onboarding: cloneOnboarding(state.onboarding),
  }
}

function isValidElementDef(value: unknown): value is ElementDef {
  if (!isPlainObject(value)) {
    return false
  }
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    typeof value.code === 'string' &&
    value.code.length > 0 &&
    typeof value.shape === 'string' &&
    VALID_SHAPES.has(value.shape as ElementShape) &&
    typeof value.color_primary === 'string' &&
    typeof value.color_secondary === 'string' &&
    typeof value.behavior === 'string' &&
    VALID_BEHAVIORS.has(value.behavior as ElementBehavior) &&
    typeof value.mass === 'number' &&
    Number.isFinite(value.mass) &&
    typeof value.gravity_scale === 'number' &&
    Number.isFinite(value.gravity_scale) &&
    typeof value.radius === 'number' &&
    Number.isFinite(value.radius) &&
    typeof value.flavor === 'string'
  )
}

function makeFormulaKey(aId: string, bId: string, condition: Condition, resultId: string): string {
  // Compare by Unicode code points (Android runtime lacks localization collation).
  const firstId = aId < bId ? aId : bId
  const secondId = aId < bId ? bId : aId
  return `${firstId}+${secondId}:${condition}->${resultId}`
}

function buildQuestDefMap(seed: SeedGraphData): Record<QuestDef['id'], QuestDef> {
  const map: Record<QuestDef['id'], QuestDef> = {
    q1: cloneQuestDef(FALLBACK_QUESTS.q1),
    q2: cloneQuestDef(FALLBACK_QUESTS.q2),
    q3: cloneQuestDef(FALLBACK_QUESTS.q3),
    q4: cloneQuestDef(FALLBACK_QUESTS.q4),
  }
  if (Array.isArray(seed.quests)) {
    for (let i = 0; i < seed.quests.length; i += 1) {
      const quest = seed.quests[i]
      if (quest && QUEST_IDS.indexOf(quest.id) !== -1) {
        map[quest.id] = cloneQuestDef(quest)
      }
    }
  }
  return map
}

function createInitialSnapshot(seed: SeedGraphData): ProgressionSnapshot {
  const discoveredElements: Record<string, ElementDef> = {}
  const discoveredOrder: string[] = []
  const seenIds = new Set<string>()

  if (Array.isArray(seed.starters)) {
    for (let i = 0; i < seed.starters.length; i += 1) {
      const starterId = seed.starters[i]
      if (typeof starterId === 'string' && !seenIds.has(starterId)) {
        const starterDef = seed.elements && seed.elements[starterId]
        if (isValidElementDef(starterDef)) {
          discoveredElements[starterId] = cloneElement(starterDef)
          discoveredOrder.push(starterId)
          seenIds.add(starterId)
        }
      }
    }
  }

  const quests: QuestProgress[] = QUEST_IDS.map((id) => ({
    id,
    completed: false,
  }))

  return {
    version: SNAPSHOT_VERSION,
    resonance: 0,
    collapsedOnce: false,
    sandboxMode: false,
    discoveredElements,
    discoveredOrder,
    formulas: [],
    quests,
    unlockedArtifacts: [],
    activeMutatorId: null,
    completedOrderIds: [],
    currentOrderIndex: 0,
    currentOrderId: QUANTUM_ORDERS[0].id,
    recentOrderIds: [],
    orderPatience: JUDGE_PATIENCE.MAX_LAMPS,
    orderSubmittedIds: [],
    activePenaltyId: null,
    penaltyCount: 0,
    recentJudgeVerdicts: [],
    bestJudgeScore: 0,
    collapseCycle: 1,
    onboarding: {
      gentle: false,
      impact: false,
      centrifuge: false,
      shake: false,
    },
  }
}

function hydrateSnapshot(seed: SeedGraphData, savedJson?: string | null): ProgressionSnapshot {
  const base = createInitialSnapshot(seed)
  if (typeof savedJson !== 'string' || savedJson.trim().length === 0) {
    return base
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(savedJson)
  } catch {
    return base
  }

  if (!isPlainObject(parsed)) {
    return base
  }

  if (typeof parsed.resonance === 'number' && Number.isFinite(parsed.resonance)) {
    base.resonance = clampResonance(parsed.resonance)
  }
  if (typeof parsed.collapsedOnce === 'boolean') {
    base.collapsedOnce = parsed.collapsedOnce
  }
  if (typeof parsed.sandboxMode === 'boolean') {
    base.sandboxMode = parsed.sandboxMode
  }

  // Merge valid discovered elements while preserving all starters.
  if (isPlainObject(parsed.discoveredElements)) {
    const savedKeys = Object.keys(parsed.discoveredElements)
    for (let i = 0; i < savedKeys.length; i += 1) {
      const key = savedKeys[i]
      const candidate = parsed.discoveredElements[key]
      if (isValidElementDef(candidate) && candidate.id === key && !hasOwn(base.discoveredElements, key)) {
        base.discoveredElements[key] = cloneElement(candidate)
      }
    }
  }

  // Rebuild discoveredOrder preserving saved order for valid elements and guaranteeing all starters & entries exist.
  const orderedIds: string[] = []
  const seenOrder = new Set<string>()
  const pushUniqueId = (id: unknown): void => {
    if (
      typeof id === 'string' &&
      hasOwn(base.discoveredElements, id) &&
      !seenOrder.has(id)
    ) {
      seenOrder.add(id)
      orderedIds.push(id)
    }
  }

  if (Array.isArray(parsed.discoveredOrder)) {
    for (let i = 0; i < parsed.discoveredOrder.length; i += 1) {
      pushUniqueId(parsed.discoveredOrder[i])
    }
  }
  if (Array.isArray(seed.starters)) {
    for (let i = 0; i < seed.starters.length; i += 1) {
      pushUniqueId(seed.starters[i])
    }
  }
  const allElementKeys = Object.keys(base.discoveredElements)
  for (let i = 0; i < allElementKeys.length; i += 1) {
    pushUniqueId(allElementKeys[i])
  }
  base.discoveredOrder = orderedIds

  // Merge deduplicated formulas.
  if (Array.isArray(parsed.formulas)) {
    const seenFormulas = new Set<string>()
    for (let i = 0; i < parsed.formulas.length; i += 1) {
      const item = parsed.formulas[i]
      if (
        isPlainObject(item) &&
        typeof item.aId === 'string' &&
        item.aId.length > 0 &&
        typeof item.bId === 'string' &&
        item.bId.length > 0 &&
        typeof item.resultId === 'string' &&
        item.resultId.length > 0 &&
        typeof item.condition === 'string' &&
        VALID_CONDITIONS.has(item.condition as Condition)
      ) {
        const condition = item.condition as Condition
        const formulaKey = makeFormulaKey(item.aId, item.bId, condition, item.resultId)
        if (!seenFormulas.has(formulaKey)) {
          seenFormulas.add(formulaKey)
          base.formulas.push({
            aId: item.aId,
            bId: item.bId,
            condition,
            resultId: item.resultId,
          })
        }
      }
    }
  }

  // Merge quest progress across all 4 required slots.
  if (Array.isArray(parsed.quests)) {
    const questById = new Map<QuestDef['id'], QuestProgress>()
    for (let i = 0; i < base.quests.length; i += 1) {
      questById.set(base.quests[i].id, base.quests[i])
    }
    for (let i = 0; i < parsed.quests.length; i += 1) {
      const item = parsed.quests[i]
      if (isPlainObject(item) && typeof item.id === 'string') {
        const target = questById.get(item.id as QuestDef['id'])
        if (target && item.completed === true) {
          target.completed = true
          if (typeof item.completedAtMs === 'number' && Number.isFinite(item.completedAtMs)) {
            target.completedAtMs = item.completedAtMs
          }
        }
      }
    }
  }

  // Merge deduplicated unlocked artifact IDs.
  if (Array.isArray(parsed.unlockedArtifacts)) {
    const seenArtifacts = new Set<string>()
    for (let i = 0; i < parsed.unlockedArtifacts.length; i += 1) {
      const artifactId = parsed.unlockedArtifacts[i]
      if (typeof artifactId === 'string' && artifactId.length > 0 && !seenArtifacts.has(artifactId)) {
        seenArtifacts.add(artifactId)
        base.unlockedArtifacts.push(artifactId)
      }
    }
  }

  // Hydrate V3 order, mutator, and collapse cycle fields.
  if (
    typeof parsed.activeMutatorId === 'string' &&
    VALID_MUTATOR_IDS.has(parsed.activeMutatorId as MutatorId)
  ) {
    base.activeMutatorId = parsed.activeMutatorId as MutatorId
  }

  if (Array.isArray(parsed.completedOrderIds)) {
    const seenOrders = new Set<string>()
    for (let i = 0; i < parsed.completedOrderIds.length; i += 1) {
      const orderId = parsed.completedOrderIds[i]
      if (typeof orderId === 'string' && orderId.length > 0 && !seenOrders.has(orderId)) {
        seenOrders.add(orderId)
        base.completedOrderIds.push(orderId)
      }
    }
  }

  if (
    typeof parsed.currentOrderIndex === 'number' &&
    Number.isFinite(parsed.currentOrderIndex) &&
    parsed.currentOrderIndex >= 0
  ) {
    base.currentOrderIndex = Math.floor(parsed.currentOrderIndex)
  }

  if (typeof parsed.bestJudgeScore === 'number' && Number.isFinite(parsed.bestJudgeScore)) {
    const rounded = Math.round(parsed.bestJudgeScore)
    base.bestJudgeScore = rounded < 0 ? 0 : rounded > 100 ? 100 : rounded
  }

  if (
    typeof parsed.collapseCycle === 'number' &&
    Number.isFinite(parsed.collapseCycle) &&
    parsed.collapseCycle >= 1
  ) {
    base.collapseCycle = Math.floor(parsed.collapseCycle)
  }

  // Hydrate V6 onboarding 4/4 (backwards-compatible with older v3/v5 saves).
  if (isPlainObject(parsed.onboarding)) {
    base.onboarding = {
      gentle: parsed.onboarding.gentle === true,
      impact: parsed.onboarding.impact === true,
      centrifuge: parsed.onboarding.centrifuge === true,
      shake: parsed.onboarding.shake === true,
    }
  } else if (base.completedOrderIds.length > 0 || base.collapsedOnce) {
    base.onboarding = {
      gentle: true,
      impact: true,
      centrifuge: true,
      shake: true,
    }
  }

  // Hydrate V6 order rotation & patience/penalty state.
  if (Array.isArray(parsed.recentOrderIds)) {
    const recent: string[] = []
    for (let i = 0; i < parsed.recentOrderIds.length; i += 1) {
      const oid = parsed.recentOrderIds[i]
      if (typeof oid === 'string' && oid.length > 0) {
        recent.push(oid)
      }
    }
    base.recentOrderIds = recent.slice(-JUDGE_PATIENCE.MAX_RECENT_ORDERS)
  } else if (base.completedOrderIds.length > 0) {
    base.recentOrderIds = base.completedOrderIds.slice(-JUDGE_PATIENCE.MAX_RECENT_ORDERS)
  }

  if (typeof parsed.currentOrderId === 'string' && getOrderById(parsed.currentOrderId) !== null) {
    base.currentOrderId = parsed.currentOrderId
  } else {
    base.currentOrderId = pickNextOrder(
      base.currentOrderIndex,
      base.recentOrderIds,
      base.collapseCycle,
    ).id
  }

  if (typeof parsed.orderPatience === 'number' && Number.isFinite(parsed.orderPatience)) {
    const roundedPatience = Math.round(parsed.orderPatience)
    base.orderPatience =
      roundedPatience < 0
        ? 0
        : roundedPatience > JUDGE_PATIENCE.MAX_LAMPS
          ? JUDGE_PATIENCE.MAX_LAMPS
          : roundedPatience
  }

  if (Array.isArray(parsed.orderSubmittedIds)) {
    const seenSub = new Set<string>()
    for (let i = 0; i < parsed.orderSubmittedIds.length; i += 1) {
      const sid = parsed.orderSubmittedIds[i]
      if (typeof sid === 'string' && sid.length > 0 && !seenSub.has(sid)) {
        seenSub.add(sid)
        base.orderSubmittedIds.push(sid)
      }
    }
  }

  if (
    parsed.activePenaltyId === 'idiot_sandwich' ||
    parsed.activePenaltyId === 'flask_duty_clown'
  ) {
    base.activePenaltyId = parsed.activePenaltyId
  }

  // Guard against corrupt save where patience is 0 without an active penalty mini-scene.
  if (base.orderPatience === 0 && base.activePenaltyId === null) {
    base.orderPatience = JUDGE_PATIENCE.MAX_LAMPS
  }

  if (
    typeof parsed.penaltyCount === 'number' &&
    Number.isFinite(parsed.penaltyCount) &&
    parsed.penaltyCount >= 0
  ) {
    base.penaltyCount = Math.floor(parsed.penaltyCount)
  }

  if (Array.isArray(parsed.recentJudgeVerdicts)) {
    const verdicts: string[] = []
    for (let i = 0; i < parsed.recentJudgeVerdicts.length; i += 1) {
      const v = parsed.recentJudgeVerdicts[i]
      if (typeof v === 'string' && v.trim().length > 0) {
        verdicts.push(v.trim())
      }
    }
    base.recentJudgeVerdicts = verdicts.slice(-JUDGE_PATIENCE.MAX_RECENT_VERDICTS)
  }

  return base
}

function resolvePhysicsEventRule(event: PhysicsEvent): PhysicsEventRule {
  switch (event.type) {
    case 'orbit_sustained':
      return {
        eligible: event.durationSec >= RESONANCE_RULES.ORBIT_SUSTAINED_MIN_SEC,
        questId: 'q1',
        delta: RESONANCE_RULES.ORBIT_SUSTAINED_DELTA,
        cooldownMs: QUEST_EVENT_COOLDOWN_MS,
      }
    case 'unstable_slowed':
      return {
        eligible: event.durationSec >= RESONANCE_RULES.UNSTABLE_SLOWED_MIN_SEC,
        questId: 'q2',
        delta: RESONANCE_RULES.UNSTABLE_SLOWED_DELTA,
        cooldownMs: QUEST_EVENT_COOLDOWN_MS,
      }
    case 'chain_impact':
      return {
        eligible: true,
        questId: 'q3',
        delta: RESONANCE_RULES.CHAIN_IMPACT_DELTA,
        cooldownMs: QUEST_EVENT_COOLDOWN_MS,
      }
    case 'centrifuge_merged':
      return {
        eligible: true,
        questId: 'q4',
        delta: RESONANCE_RULES.CENTRIFUGE_MERGED_DELTA,
        cooldownMs: QUEST_EVENT_COOLDOWN_MS,
      }
    case 'chain_reaction':
      return {
        eligible: event.affectedCount >= RESONANCE_RULES.CHAIN_REACTION_MIN_AFFECTED,
        questId: null,
        delta: RESONANCE_RULES.CHAIN_REACTION_DELTA,
        cooldownMs: RESONANCE_RULES.CHAIN_REACTION_COOLDOWN_MS,
      }
    case 'overheat_shake':
      return {
        eligible: true,
        questId: null,
        delta: RESONANCE_RULES.OVERHEAT_SHAKE_DELTA,
        cooldownMs: RESONANCE_RULES.OVERHEAT_SHAKE_COOLDOWN_MS,
      }
    case 'mode_combo':
      return {
        eligible: event.streak >= 2,
        questId: null,
        delta:
          event.streak >= 3
            ? RESONANCE_RULES.MODE_COMBO_STREAK3_DELTA
            : RESONANCE_RULES.MODE_COMBO_DELTA,
        cooldownMs: RESONANCE_RULES.MODE_COMBO_COOLDOWN_MS,
      }
  }
}

function findDominantNonNeutralBehavior(elements: ReadonlyArray<ElementDef>): ElementBehavior | null {
  const counts = new Map<ElementBehavior, number>()
  let bestBehavior: ElementBehavior | null = null
  let bestCount = 0

  for (let i = 0; i < elements.length; i += 1) {
    const behavior = elements[i].behavior
    if (behavior === 'neutral') {
      continue
    }
    const nextCount = (counts.get(behavior) ?? 0) + 1
    counts.set(behavior, nextCount)
    if (nextCount > bestCount) {
      bestCount = nextCount
      bestBehavior = behavior
    }
  }

  return bestBehavior
}

function pickDominantBehavior(
  activeElements: ReadonlyArray<ElementDef>,
  discoveredElements: Record<string, ElementDef>,
  discoveredOrder: ReadonlyArray<string>,
): ElementBehavior {
  const fromActive = findDominantNonNeutralBehavior(activeElements)
  if (fromActive !== null) {
    return fromActive
  }

  const orderedDiscovered: ElementDef[] = []
  for (let i = 0; i < discoveredOrder.length; i += 1) {
    const id = discoveredOrder[i]
    if (hasOwn(discoveredElements, id)) {
      orderedDiscovered.push(discoveredElements[id])
    }
  }
  const fromDiscovered = findDominantNonNeutralBehavior(orderedDiscovered)
  return fromDiscovered ?? 'neutral'
}

function selectSuperArtifact(
  seed: SeedGraphData,
  dominantBehavior: ElementBehavior,
): SuperArtifactDef {
  const artifacts = Array.isArray(seed.super_artifacts) ? seed.super_artifacts : []
  for (let i = 0; i < artifacts.length; i += 1) {
    if (artifacts[i].dominant_behavior === dominantBehavior) {
      return cloneArtifact(artifacts[i])
    }
  }
  if (artifacts.length > 0) {
    return cloneArtifact(artifacts[0])
  }
  return cloneArtifact(FALLBACK_ARTIFACT)
}

function buildShareText(
  artifact: SuperArtifactDef,
  totalDiscovered: number,
  completedQuestsCount: number,
  totalQuestsCount: number,
): string {
  return (
    `Коллапс в Pocket Collider! Артефакт «${artifact.name}» (${artifact.title}). ` +
    `Открыто элементов: ${totalDiscovered}, квестов: ${completedQuestsCount}/${totalQuestsCount}.`
  )
}

function computeReadyForCollapse(state: ProgressionSnapshot): boolean {
  return state.resonance >= RESONANCE_RULES.MAX_RESONANCE && !state.sandboxMode
}

export function createProgressionEngine(config: {
  seed: SeedGraphData
  savedJson?: string | null
}): ProgressionEngine {
  const state = hydrateSnapshot(config.seed, config.savedJson)
  const questDefsById = buildQuestDefMap(config.seed)
  const formulaKeys = new Set<string>(
    state.formulas.map((f) => makeFormulaKey(f.aId, f.bId, f.condition, f.resultId)),
  )
  // Ephemeral cooldown timestamps (cleared by resetFlaskOnly(), never serialized).
  const lastEventAtMs = new Map<PhysicsEvent['type'], number>()

  function getState(): ProgressionSnapshot {
    return cloneSnapshot(state)
  }

  function pushRecentOrder(orderId: string): void {
    if (typeof orderId !== 'string' || orderId.length === 0) {
      return
    }
    if (state.recentOrderIds[state.recentOrderIds.length - 1] !== orderId) {
      state.recentOrderIds.push(orderId)
      if (state.recentOrderIds.length > JUDGE_PATIENCE.MAX_RECENT_ORDERS) {
        state.recentOrderIds = state.recentOrderIds.slice(-JUDGE_PATIENCE.MAX_RECENT_ORDERS)
      }
    }
  }

  function pushRecentVerdict(verdict: string): void {
    if (typeof verdict !== 'string') {
      return
    }
    const clean = verdict.trim()
    if (clean.length === 0) {
      return
    }
    state.recentJudgeVerdicts.push(clean)
    if (state.recentJudgeVerdicts.length > JUDGE_PATIENCE.MAX_RECENT_VERDICTS) {
      state.recentJudgeVerdicts = state.recentJudgeVerdicts.slice(-JUDGE_PATIENCE.MAX_RECENT_VERDICTS)
    }
  }

  function advanceOrder(completedOrderId?: string): void {
    const previousOrderId = state.currentOrderId
    if (typeof completedOrderId === 'string' && completedOrderId.length > 0) {
      if (state.completedOrderIds.indexOf(completedOrderId) === -1) {
        state.completedOrderIds.push(completedOrderId)
      }
      if (previousOrderId && previousOrderId !== completedOrderId) {
        pushRecentOrder(previousOrderId)
      }
      pushRecentOrder(completedOrderId)
    } else if (previousOrderId) {
      pushRecentOrder(previousOrderId)
    }

    state.currentOrderIndex += 1
    state.currentOrderId = pickNextOrder(
      state.currentOrderIndex,
      state.recentOrderIds,
      state.collapseCycle,
    ).id
    state.orderPatience = JUDGE_PATIENCE.MAX_LAMPS
    state.orderSubmittedIds = []
  }

  function updateBestJudgeScore(score: number): void {
    if (typeof score === 'number' && Number.isFinite(score)) {
      const roundedScore = Math.round(score)
      const clampedScore = roundedScore < 0 ? 0 : roundedScore > 100 ? 100 : roundedScore
      if (clampedScore > state.bestJudgeScore) {
        state.bestJudgeScore = clampedScore
      }
    }
  }

  function recordDiscovery(
    result: SynthesisResult,
    a: ElementDef,
    b: ElementDef,
  ): ProgressionUpdate {
    const resultId = result.element.id
    const isNewElement = !hasOwn(state.discoveredElements, resultId)

    if (isNewElement) {
      state.discoveredElements[resultId] = cloneElement(result.element)
      state.discoveredOrder.push(resultId)
    }

    if (result.condition === 'gentle') {
      state.onboarding.gentle = true
    } else if (result.condition === 'impact') {
      state.onboarding.impact = true
    } else if (result.condition === 'centrifuge') {
      state.onboarding.centrifuge = true
    }

    const fKey = makeFormulaKey(a.id, b.id, result.condition, resultId)
    if (!formulaKeys.has(fKey)) {
      formulaKeys.add(fKey)
      const entry: DiscoveredFormula = {
        aId: a.id,
        bId: b.id,
        condition: result.condition,
        resultId,
      }
      state.formulas.push(entry)
    }

    const rawDelta =
      result.source === 'local_fallback'
        ? isNewElement
          ? RESONANCE_RULES.DISCOVERY_FALLBACK_DELTA
          : RESONANCE_RULES.DISCOVERY_FALLBACK_REPEAT_DELTA
        : isNewElement
          ? RESONANCE_RULES.DISCOVERY_NEW_DELTA +
            (result.is_first_discovery ? RESONANCE_RULES.DISCOVERY_FIRST_BONUS_DELTA : 0)
          : RESONANCE_RULES.DISCOVERY_REPEAT_DELTA

    const prevResonance = state.resonance
    state.resonance = clampResonance(prevResonance + rawDelta)
    const resonanceDelta = state.resonance - prevResonance

    return {
      snapshot: cloneSnapshot(state),
      isNewElement,
      resonanceDelta,
      completedQuest: null,
      readyForCollapse: computeReadyForCollapse(state),
    }
  }

  function recordPhysicsEvent(
    event: PhysicsEvent,
    nowMs: number = Date.now(),
  ): ProgressionUpdate {
    const rule = resolvePhysicsEventRule(event)
    if (!rule.eligible) {
      return {
        snapshot: cloneSnapshot(state),
        isNewElement: false,
        resonanceDelta: 0,
        completedQuest: null,
        readyForCollapse: computeReadyForCollapse(state),
      }
    }

    if (event.type === 'centrifuge_merged') {
      state.onboarding.centrifuge = true
    } else if (event.type === 'overheat_shake') {
      state.onboarding.shake = true
    }

    let completedQuest: QuestDef | null = null
    if (rule.questId !== null) {
      for (let i = 0; i < state.quests.length; i += 1) {
        const questProgress = state.quests[i]
        if (questProgress.id === rule.questId && !questProgress.completed) {
          questProgress.completed = true
          questProgress.completedAtMs = nowMs
          completedQuest = cloneQuestDef(questDefsById[rule.questId])
          break
        }
      }
    }

    const lastMs = lastEventAtMs.get(event.type)
    const onCooldown = lastMs !== undefined && nowMs - lastMs < rule.cooldownMs
    let resonanceDelta = 0
    if (!onCooldown) {
      lastEventAtMs.set(event.type, nowMs)
      const prevResonance = state.resonance
      state.resonance = clampResonance(prevResonance + rule.delta)
      resonanceDelta = state.resonance - prevResonance
    }

    return {
      snapshot: cloneSnapshot(state),
      isNewElement: false,
      resonanceDelta,
      completedQuest,
      readyForCollapse: computeReadyForCollapse(state),
    }
  }

  function completeOnboardingStep(step: OnboardingStepId): ProgressionSnapshot {
    if (VALID_ONBOARDING_STEPS.has(step)) {
      state.onboarding[step] = true
    }
    return cloneSnapshot(state)
  }

  function triggerCollapse(activeElements: ElementDef[]): CollapseResult {
    const dominantBehavior = pickDominantBehavior(
      activeElements,
      state.discoveredElements,
      state.discoveredOrder,
    )
    const artifact = selectSuperArtifact(config.seed, dominantBehavior)

    if (state.unlockedArtifacts.indexOf(artifact.id) === -1) {
      state.unlockedArtifacts.push(artifact.id)
    }
    state.collapsedOnce = true
    state.collapseCycle += 1
    state.resonance = 0

    const totalDiscovered = state.discoveredOrder.length
    let completedQuestsCount = 0
    for (let i = 0; i < state.quests.length; i += 1) {
      if (state.quests[i].completed) {
        completedQuestsCount += 1
      }
    }

    const shareText = buildShareText(
      artifact,
      totalDiscovered,
      completedQuestsCount,
      state.quests.length,
    )

    return {
      artifact,
      totalDiscovered,
      completedQuestsCount,
      shareText,
      snapshot: cloneSnapshot(state),
    }
  }

  function recordOrderSubmission(
    orderId: string,
    judgeResult: JudgeApiResponse,
  ): ProgressionUpdate {
    updateBestJudgeScore(judgeResult.score)
    pushRecentVerdict(judgeResult.verdict)

    const rawBonus =
      typeof judgeResult.resonance_bonus === 'number' &&
      Number.isFinite(judgeResult.resonance_bonus) &&
      judgeResult.resonance_bonus > 0
        ? Math.round(judgeResult.resonance_bonus)
        : 0

    const prevResonance = state.resonance
    state.resonance = clampResonance(prevResonance + rawBonus)
    const resonanceDelta = state.resonance - prevResonance

    advanceOrder(orderId)

    return {
      snapshot: cloneSnapshot(state),
      isNewElement: false,
      resonanceDelta,
      completedQuest: null,
      readyForCollapse: computeReadyForCollapse(state),
    }
  }

  function applyOrderAttempt(
    orderId: string,
    element: ElementDef,
    judgeResult: JudgeApiResponse,
    starterIds?: ReadonlyArray<string>,
  ): OrderPenaltyResult {
    const effectiveStarters =
      starterIds && starterIds.length > 0
        ? starterIds
        : Array.isArray(config.seed.starters)
          ? config.seed.starters
          : []

    const isRawStarter = effectiveStarters.indexOf(element.id) !== -1
    const isDuplicate = state.orderSubmittedIds.indexOf(element.id) !== -1
    const isFail =
      judgeResult.reaction_tag === 'fail' ||
      (typeof judgeResult.score === 'number' &&
        Number.isFinite(judgeResult.score) &&
        judgeResult.score < 39)
    const isStrike = isRawStarter || isDuplicate || isFail

    pushRecentVerdict(judgeResult.verdict)

    if (isStrike) {
      if (state.orderSubmittedIds.indexOf(element.id) === -1) {
        state.orderSubmittedIds.push(element.id)
      }
      state.orderPatience = Math.max(0, state.orderPatience - 1)
      const isThirdStrike = state.orderPatience === 0
      const penaltyPercent: 5 | 10 = isThirdStrike
        ? JUDGE_PATIENCE.THIRD_STRIKE_PENALTY_DELTA
        : JUDGE_PATIENCE.STRIKE_PENALTY_DELTA

      const prevResonance = state.resonance
      state.resonance = clampResonance(prevResonance - penaltyPercent)
      const resonanceDelta = state.resonance - prevResonance

      let triggeredPenalty: PenaltyScenarioDef | null = null
      if (isThirdStrike) {
        if (state.activePenaltyId === null) {
          const scenarioId: PenaltyScenarioId =
            state.penaltyCount % 2 === 0 ? 'idiot_sandwich' : 'flask_duty_clown'
          state.activePenaltyId = scenarioId
          state.penaltyCount += 1
          triggeredPenalty = getPenaltyScenarioById(scenarioId)
        } else {
          triggeredPenalty = getPenaltyScenarioById(state.activePenaltyId)
        }
      }

      return {
        snapshot: cloneSnapshot(state),
        accepted: false,
        isStrike: true,
        isRawStarter,
        isDuplicate,
        isFail,
        patienceRemaining: state.orderPatience,
        resonanceDelta,
        penaltyPercent,
        triggeredPenalty,
        orderAdvanced: false,
        readyForCollapse: computeReadyForCollapse(state),
      }
    }

    updateBestJudgeScore(judgeResult.score)

    const rawBonus =
      typeof judgeResult.resonance_bonus === 'number' &&
      Number.isFinite(judgeResult.resonance_bonus) &&
      judgeResult.resonance_bonus > 0
        ? Math.round(judgeResult.resonance_bonus)
        : 0

    const prevResonance = state.resonance
    state.resonance = clampResonance(prevResonance + rawBonus)
    const resonanceDelta = state.resonance - prevResonance

    advanceOrder(orderId)

    return {
      snapshot: cloneSnapshot(state),
      accepted: true,
      isStrike: false,
      isRawStarter: false,
      isDuplicate: false,
      isFail: false,
      patienceRemaining: state.orderPatience,
      resonanceDelta,
      penaltyPercent: 0,
      triggeredPenalty: null,
      orderAdvanced: true,
      readyForCollapse: computeReadyForCollapse(state),
    }
  }

  function completePenaltyScenario(): ProgressionSnapshot {
    state.activePenaltyId = null
    state.orderPatience = JUDGE_PATIENCE.MAX_LAMPS
    state.orderSubmittedIds = []
    return cloneSnapshot(state)
  }

  function skipCurrentOrder(): ProgressionSnapshot {
    advanceOrder(undefined)
    return cloneSnapshot(state)
  }

  function setActiveMutator(mutatorId: MutatorId | null): ProgressionSnapshot {
    if (mutatorId === null) {
      state.activeMutatorId = null
    } else if (VALID_MUTATOR_IDS.has(mutatorId)) {
      state.activeMutatorId = mutatorId
    }
    return cloneSnapshot(state)
  }

  function unlockElement(element: ElementDef): ProgressionUpdate {
    if (!isValidElementDef(element)) {
      return {
        snapshot: cloneSnapshot(state),
        isNewElement: false,
        resonanceDelta: 0,
        completedQuest: null,
        readyForCollapse: computeReadyForCollapse(state),
      }
    }

    const isNewElement = !hasOwn(state.discoveredElements, element.id)
    if (isNewElement) {
      state.discoveredElements[element.id] = cloneElement(element)
      state.discoveredOrder.push(element.id)
    }

    return {
      snapshot: cloneSnapshot(state),
      isNewElement,
      resonanceDelta: 0,
      completedQuest: null,
      readyForCollapse: computeReadyForCollapse(state),
    }
  }

  function registerScannedElement(element: ElementDef): ProgressionUpdate {
    if (!isValidElementDef(element)) {
      return {
        snapshot: cloneSnapshot(state),
        isNewElement: false,
        resonanceDelta: 0,
        completedQuest: null,
        readyForCollapse: computeReadyForCollapse(state),
      }
    }

    const isNewElement = !hasOwn(state.discoveredElements, element.id)
    if (isNewElement) {
      state.discoveredElements[element.id] = cloneElement(element)
      state.discoveredOrder.push(element.id)
    }

    const rawDelta = isNewElement
      ? RESONANCE_RULES.DISCOVERY_NEW_DELTA
      : RESONANCE_RULES.DISCOVERY_REPEAT_DELTA
    const prevResonance = state.resonance
    state.resonance = clampResonance(prevResonance + rawDelta)
    const resonanceDelta = state.resonance - prevResonance

    return {
      snapshot: cloneSnapshot(state),
      isNewElement,
      resonanceDelta,
      completedQuest: null,
      readyForCollapse: computeReadyForCollapse(state),
    }
  }

  function markSandboxMode(): ProgressionSnapshot {
    state.sandboxMode = true
    return cloneSnapshot(state)
  }

  function resetFlaskOnly(): void {
    lastEventAtMs.clear()
  }

  function serialize(): string {
    return JSON.stringify(state)
  }

  return {
    getState,
    recordDiscovery,
    recordPhysicsEvent,
    completeOnboardingStep,
    recordOrderSubmission,
    applyOrderAttempt,
    completePenaltyScenario,
    skipCurrentOrder,
    setActiveMutator,
    unlockElement,
    registerScannedElement,
    triggerCollapse,
    markSandboxMode,
    resetFlaskOnly,
    serialize,
  }
}
