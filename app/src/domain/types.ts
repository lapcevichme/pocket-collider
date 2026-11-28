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

export interface ReactionTransport {
  react(request: ReactApiRequest): Promise<ReactApiResponse | null>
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
