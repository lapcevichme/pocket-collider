// Shared domain types for Pocket Collider (zero external dependencies, zero LeCodes SDK globals).
// Keep strictly synchronized with shared/element.schema.json and docs/CONTRACTS.md.

export type ElementShape =
  | 'orb'
  | 'hex'
  | 'crystal'
  | 'ring'
  | 'star'
  | 'core'
  | 'wave'

export type ElementBehavior =
  | 'neutral'
  | 'gravity_well'
  | 'repel'
  | 'orbit'
  | 'unstable'
  | 'chain_spark'
  | 'time_slow'

export type Condition = 'gentle' | 'impact' | 'centrifuge'

export interface ElementDef {
  id: string
  name: string
  code: string
  shape: ElementShape
  color_primary: string
  color_secondary: string
  behavior: ElementBehavior
  mass: number
  gravity_scale: number
  radius: number
  flavor: string
}

export type SynthesisSource =
  | 'seed'
  | 'wildcard'
  | 'cache'
  | 'llm'
  | 'server_fallback'
  | 'local_fallback'

export interface SynthesisResult {
  key: string
  element: ElementDef
  condition: Condition
  is_first_discovery: boolean
  cached: boolean
  source: SynthesisSource
}

export interface ReactApiRequest {
  a: string
  b: string
  condition: Condition
  lang: 'ru'
}

export interface ReactApiResponse {
  key: string
  element: ElementDef
  is_first_discovery: boolean
  cached: boolean
  source?: 'cache' | 'llm' | 'server_fallback'
}

export type JudgeReactionTag = 'genius' | 'chaos' | 'fail' | 'meh'

export type OrderHintMode = 'any' | 'gentle' | 'impact' | 'centrifuge'

export type OrderCategory =
  | 'kitchen'
  | 'animals'
  | 'space'
  | 'magic'
  | 'extreme'
  | 'scanner'
  | 'office'

export interface OrderDef {
  id: string
  caller: string
  prompt: string
  shortPrompt: string
  hintMode: OrderHintMode
  preferredBehaviors: ElementBehavior[]
  preferredKeywords: string[]
  antiKeywords?: string[]
  category?: OrderCategory
  isScannerOrder?: boolean
}

export interface JudgeAttemptContext {
  attempt_number?: number
  recent_verdicts?: ReadonlyArray<string>
  is_raw_starter?: boolean
  is_duplicate?: boolean
  mood_seed?: number
}

export interface JudgeApiRequest {
  order_id: string
  order_text: string
  element: ElementDef
  lang: 'ru'
  attempt_number?: number
  recent_verdicts?: string[]
  is_raw_starter?: boolean
  is_duplicate?: boolean
  mood_seed?: number
}

export interface JudgeApiResponse {
  score: number
  verdict: string
  reaction_tag: JudgeReactionTag
  resonance_bonus: number
  source?: 'llm' | 'server_fallback' | 'local_offline'
}

export interface ScanApiResponse {
  element: ElementDef
  detected_object?: string
  source?: 'vision_llm' | 'llm' | 'server_fallback'
}

export interface ReactionTransport {
  react(request: ReactApiRequest): Promise<ReactApiResponse | null>
  judgeOrder?(request: JudgeApiRequest): Promise<JudgeApiResponse | null>
  scanPhoto?(photo: unknown): Promise<ScanApiResponse | null>
}

export type MutatorId =
  | 'antigravity'
  | 'explosive_bounce'
  | 'hyper_magnet'
  | 'chain_chaos'
  | 'turbo_vortex'
  | 'heavy_anvil'

export interface MutatorDef {
  id: MutatorId
  name: string
  badge: string
  description: string
  accentColor: string
  unlockElementId: string
}

export type PerformanceEffectId =
  | 'turbo_panic'
  | 'antigrav_burst'
  | 'shockwave'
  | 'slowmo_zen'

export interface PerformanceEffectDef {
  id: PerformanceEffectId
  label: string
  durationMs: number
  accentColor: string
}

export interface WildcardMatcher {
  id?: string
  behavior?: ElementBehavior
  shape?: ElementShape
  any?: boolean
}

export interface WildcardRule {
  id: string
  match_a: WildcardMatcher
  match_b: WildcardMatcher
  condition?: Condition
  result_id: string
}

export type QuestType =
  | 'state_orbit'
  | 'state_time_slow_unstable'
  | 'state_chain_impact'
  | 'condition_centrifuge'

export interface QuestDef {
  id: 'q1' | 'q2' | 'q3' | 'q4'
  title: string
  hint: string
  type: QuestType
}

export interface SuperArtifactDef {
  id: string
  name: string
  code: string
  title: string
  dominant_behavior: ElementBehavior
  color_primary: string
  color_secondary: string
  flavor: string
}

export interface SeedGraphData {
  version: number
  starters: string[]
  unlock_elements?: string[]
  elements: Record<string, ElementDef>
  synonyms: Record<string, string>
  recipes: Record<string, string>
  wildcards: WildcardRule[]
  quests: QuestDef[]
  super_artifacts: SuperArtifactDef[]
}

export type PhysicsEvent =
  | { type: 'orbit_sustained'; orbitElementId: string; anchorElementId: string; durationSec: number }
  | { type: 'unstable_slowed'; unstableElementId: string; slowElementId: string; durationSec: number }
  | { type: 'chain_impact'; sparkElementId: string; resultElementId: string }
  | { type: 'centrifuge_merged'; aId: string; bId: string; resultElementId: string }
  | { type: 'chain_reaction'; affectedCount: number }
  | { type: 'overheat_shake' }
  | { type: 'mode_combo'; streak: number }

export interface DiscoveredFormula {
  aId: string
  bId: string
  condition: Condition
  resultId: string
}

export interface QuestProgress {
  id: QuestDef['id']
  completed: boolean
  completedAtMs?: number
}

export type OnboardingStepId = 'gentle' | 'impact' | 'centrifuge' | 'shake'

export interface OnboardingProgress {
  gentle: boolean
  impact: boolean
  centrifuge: boolean
  shake: boolean
}

export interface OnboardingGoalView {
  stepId: OnboardingStepId | null
  stepNumber: number
  totalSteps: number
  completedCount: number
  title: string
  shortPrompt: string
  hintText: string
  isComplete: boolean
}

export type PenaltyScenarioId = 'idiot_sandwich' | 'flask_duty_clown'

export interface PenaltyScenarioDef {
  id: PenaltyScenarioId
  title: string
  promptHint: string
  elementA: ElementDef
  elementB: ElementDef
  result: ElementDef
  roast: string
}

export interface ProgressionSnapshot {
  version: number
  resonance: number
  collapsedOnce: boolean
  sandboxMode: boolean
  discoveredElements: Record<string, ElementDef>
  discoveredOrder: string[]
  formulas: DiscoveredFormula[]
  quests: QuestProgress[]
  unlockedArtifacts: string[]
  activeMutatorId: MutatorId | null
  completedOrderIds: string[]
  currentOrderIndex: number
  currentOrderId: string
  recentOrderIds: string[]
  orderPatience: number
  orderSubmittedIds: string[]
  activePenaltyId: PenaltyScenarioId | null
  penaltyCount: number
  recentJudgeVerdicts: string[]
  bestJudgeScore: number
  collapseCycle: number
  onboarding: OnboardingProgress
}

export interface OrderPenaltyResult {
  snapshot: ProgressionSnapshot
  accepted: boolean
  isStrike: boolean
  isRawStarter: boolean
  isDuplicate: boolean
  isFail: boolean
  patienceRemaining: number
  resonanceDelta: number
  penaltyPercent: 0 | 5 | 10
  triggeredPenalty: PenaltyScenarioDef | null
  orderAdvanced: boolean
  readyForCollapse: boolean
}

export interface ProgressionUpdate {
  snapshot: ProgressionSnapshot
  isNewElement: boolean
  resonanceDelta: number
  completedQuest: QuestDef | null
  readyForCollapse: boolean
}

export interface CollapseResult {
  artifact: SuperArtifactDef
  totalDiscovered: number
  completedQuestsCount: number
  shareText: string
  snapshot: ProgressionSnapshot
}

export interface BehaviorMeta {
  icon: string
  labelRu: string
  shortHintRu: string
  accentColor: string
}

export interface QuestCoachStep {
  questId: QuestDef['id']
  title: string
  stepLabel: string
  hintText: string
  recipeHint: string
  progressRatio: number
  isCompleted: boolean
}

export interface RecipeTripletRow {
  aId: string
  bId: string
  aName: string
  bName: string
  gentleName: string | null
  impactName: string | null
  centrifugeName: string | null
}

export interface CuratedDiscoveryStats {
  curatedDiscovered: number
  curatedTotal: number
  fallbackDiscovered: number
  formulasDiscovered: number
  recipesTotal: number
  artifactsUnlocked: number
  artifactsTotal: number
}
