// Tier 1 seed graph + wildcard rules + Tier 2/3 backend transport + Tier 3 fallback engine.
// Pure TypeScript: zero external npm imports, zero LeCodes SDK globals, no Intl.

import { API_DEFAULTS } from './constants'
import { generateLocalFallback } from './fallback'
import { canonicalKey, normalizeName } from './normalize'
import type {
  Condition,
  ElementBehavior,
  ElementDef,
  ElementShape,
  ReactionTransport,
  SeedGraphData,
  SuperArtifactDef,
  SynthesisResult,
  WildcardMatcher,
} from './types'

const VALID_SHAPES: readonly ElementShape[] = [
  'orb',
  'hex',
  'crystal',
  'ring',
  'star',
  'core',
  'wave',
]

const VALID_BEHAVIORS: readonly ElementBehavior[] = [
  'neutral',
  'gravity_well',
  'repel',
  'orbit',
  'unstable',
  'chain_spark',
  'time_slow',
]

const ID_RE = /^[a-z0-9_]{2,32}$/
const CODE_RE = /^[A-Z][a-zA-Z0-9]{0,2}$/
const HEX_RE = /^#[0-9A-Fa-f]{6}$/

export interface ReactionEngine {
  resolve(a: ElementDef, b: ElementDef, condition: Condition): Promise<SynthesisResult>
  resolveOfflineOnly(a: ElementDef, b: ElementDef, condition: Condition): SynthesisResult
  canonicalKey(aNameOrId: string, bNameOrId: string, condition: Condition): string
}

/**
 * Return the starter elements defined in seed.starters in order.
 */
export function getStarterElements(seed: SeedGraphData): ElementDef[] {
  const result: ElementDef[] = []
  for (let i = 0; i < seed.starters.length; i++) {
    const el = seed.elements[seed.starters[i]]
    if (el) {
      result.push(el)
    }
  }
  return result
}

/**
 * Return the super-artifacts table from the seed graph.
 */
export function getSuperArtifacts(seed: SeedGraphData): SuperArtifactDef[] {
  return [...seed.super_artifacts]
}

function matchesWildcardSide(el: ElementDef, matcher: WildcardMatcher): boolean {
  let hasCriterion = Boolean(matcher.any)
  if (matcher.id !== undefined) {
    hasCriterion = true
    if (el.id !== matcher.id) {
      return false
    }
  }
  if (matcher.behavior !== undefined) {
    hasCriterion = true
    if (el.behavior !== matcher.behavior) {
      return false
    }
  }
  if (matcher.shape !== undefined) {
    hasCriterion = true
    if (el.shape !== matcher.shape) {
      return false
    }
  }
  return hasCriterion
}

function isValidElementShape(raw: unknown): raw is ElementDef {
  if (!raw || typeof raw !== 'object') {
    return false
  }
  const el = raw as Record<string, unknown>
  if (typeof el.id !== 'string' || !ID_RE.test(el.id)) return false
  if (typeof el.name !== 'string' || el.name.length < 2 || el.name.length > 22) return false
  if (typeof el.code !== 'string' || !CODE_RE.test(el.code)) return false
  if (typeof el.shape !== 'string' || VALID_SHAPES.indexOf(el.shape as ElementShape) === -1) {
    return false
  }
  if (typeof el.color_primary !== 'string' || !HEX_RE.test(el.color_primary)) return false
  if (typeof el.color_secondary !== 'string' || !HEX_RE.test(el.color_secondary)) return false
  if (
    typeof el.behavior !== 'string' ||
    VALID_BEHAVIORS.indexOf(el.behavior as ElementBehavior) === -1
  ) {
    return false
  }
  if (typeof el.mass !== 'number' || !Number.isFinite(el.mass) || el.mass < 0.3 || el.mass > 4.0) {
    return false
  }
  if (
    typeof el.gravity_scale !== 'number' ||
    !Number.isFinite(el.gravity_scale) ||
    el.gravity_scale < -0.5 ||
    el.gravity_scale > 1.5
  ) {
    return false
  }
  if (
    typeof el.radius !== 'number' ||
    !Number.isInteger(el.radius) ||
    el.radius < 18 ||
    el.radius > 34
  ) {
    return false
  }
  if (typeof el.flavor !== 'string' || el.flavor.length > 64) return false
  return true
}

function sanitizeElement(el: ElementDef): ElementDef {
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

function buildNormalizedRecipeIndex(
  recipes: Record<string, string>,
  synonyms: Record<string, string>,
): Record<string, string> {
  const index: Record<string, string> = {}
  const keys = Object.keys(recipes)
  for (let i = 0; i < keys.length; i++) {
    const rawKey = keys[i]
    const targetId = recipes[rawKey]
    index[rawKey] = targetId

    const colonIdx = rawKey.lastIndexOf(':')
    if (colonIdx !== -1) {
      const pairPart = rawKey.slice(0, colonIdx)
      const condPart = rawKey.slice(colonIdx + 1) as Condition
      const plusIdx = pairPart.indexOf('+')
      if (
        plusIdx !== -1 &&
        (condPart === 'gentle' || condPart === 'impact' || condPart === 'centrifuge')
      ) {
        const left = pairPart.slice(0, plusIdx)
        const right = pairPart.slice(plusIdx + 1)
        const normKey = canonicalKey(left, right, condPart, synonyms)
        if (!Object.prototype.hasOwnProperty.call(index, normKey)) {
          index[normKey] = targetId
        }
      }
    }
  }
  return index
}

/**
 * Create the reaction resolution engine combining offline Tier 1 seed/wildcards,
 * online Tier 2/3 backend transport, and deterministic Tier 3 local morpheme fallback.
 */
export function createReactionEngine(config: {
  seed: SeedGraphData
  transport?: ReactionTransport | null
}): ReactionEngine {
  const { seed, transport = null } = config
  const recipeIndex = buildNormalizedRecipeIndex(seed.recipes, seed.synonyms)

  function getCanonicalKey(aNameOrId: string, bNameOrId: string, condition: Condition): string {
    return canonicalKey(aNameOrId, bNameOrId, condition, seed.synonyms)
  }

  function resolveExactSeed(a: ElementDef, b: ElementDef, condition: Condition): SynthesisResult | null {
    const primaryKey = getCanonicalKey(a.name, b.name, condition)

    // Tier 1a: Exact match in seed.recipes (check both names and ids via canonicalKey).
    const candidateKeys = [
      primaryKey,
      getCanonicalKey(a.id, b.id, condition),
      getCanonicalKey(a.name, b.id, condition),
      getCanonicalKey(a.id, b.name, condition),
    ]

    for (let i = 0; i < candidateKeys.length; i++) {
      const candidate = candidateKeys[i]
      if (Object.prototype.hasOwnProperty.call(recipeIndex, candidate)) {
        const resultId = recipeIndex[candidate]
        const element = seed.elements[resultId]
        if (element) {
          return {
            key: primaryKey,
            element,
            condition,
            is_first_discovery: false,
            cached: true,
            source: 'seed',
          }
        }
      }
    }

    return null
  }

  function resolveWildcard(a: ElementDef, b: ElementDef, condition: Condition): SynthesisResult | null {
    const primaryKey = getCanonicalKey(a.name, b.name, condition)

    // Tier 1b: Symmetric wildcard matching (offline fallback before morpheme generator).
    for (let i = 0; i < seed.wildcards.length; i++) {
      const rule = seed.wildcards[i]
      if (rule.condition !== undefined && rule.condition !== condition) {
        continue
      }
      const directMatch =
        matchesWildcardSide(a, rule.match_a) && matchesWildcardSide(b, rule.match_b)
      const swappedMatch =
        matchesWildcardSide(b, rule.match_a) && matchesWildcardSide(a, rule.match_b)

      if (directMatch || swappedMatch) {
        const element = seed.elements[rule.result_id]
        if (element) {
          return {
            key: primaryKey,
            element,
            condition,
            is_first_discovery: false,
            cached: true,
            source: 'wildcard',
          }
        }
      }
    }

    return null
  }

  function buildLocalFallbackResult(
    a: ElementDef,
    b: ElementDef,
    condition: Condition,
  ): SynthesisResult {
    return {
      key: getCanonicalKey(a.name, b.name, condition),
      element: generateLocalFallback(a, b, condition),
      condition,
      is_first_discovery: false,
      cached: false,
      source: 'local_fallback',
    }
  }

  function resolveOfflineOnly(a: ElementDef, b: ElementDef, condition: Condition): SynthesisResult {
    const exact = resolveExactSeed(a, b, condition)
    if (exact) {
      return exact
    }
    const wildcard = resolveWildcard(a, b, condition)
    if (wildcard) {
      return wildcard
    }
    return buildLocalFallbackResult(a, b, condition)
  }

  async function resolve(
    a: ElementDef,
    b: ElementDef,
    condition: Condition,
  ): Promise<SynthesisResult> {
    // 1. Tier 1a: Exact curated recipe in seed.recipes.
    const exact = resolveExactSeed(a, b, condition)
    if (exact) {
      return exact
    }

    // 2. Tier 2: Live backend LLM / server cache before offline wildcards.
    if (transport) {
      const reqA = normalizeName(a.name, seed.synonyms).length > 0 ? a.name : a.id
      const reqB = normalizeName(b.name, seed.synonyms).length > 0 ? b.name : b.id

      try {
        const response = await transport.react({
          a: reqA,
          b: reqB,
          condition,
          lang: API_DEFAULTS.DEFAULT_LANG,
        })

        if (response && isValidElementShape(response.element)) {
          const source =
            response.source === 'cache' ||
            response.source === 'llm' ||
            response.source === 'server_fallback'
              ? response.source
              : 'llm'

          const key =
            typeof response.key === 'string' && response.key.length > 0
              ? response.key
              : getCanonicalKey(a.name, b.name, condition)

          return {
            key,
            element: sanitizeElement(response.element),
            condition,
            is_first_discovery: Boolean(response.is_first_discovery),
            cached: Boolean(response.cached),
            source,
          }
        }
      } catch {
        // Seamless fallback to offline wildcards and morpheme generator.
      }
    }

    // 3. Offline Tier 1b: Wildcards.
    const wildcard = resolveWildcard(a, b, condition)
    if (wildcard) {
      return wildcard
    }

    // 4. Offline Tier 3: Deterministic local morpheme fallback.
    return buildLocalFallbackResult(a, b, condition)
  }

  return {
    resolve,
    resolveOfflineOnly,
    canonicalKey: getCanonicalKey,
  }
}
