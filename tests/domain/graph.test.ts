import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createReactionEngine, getStarterElements, getSuperArtifacts } from '../../app/src/domain/graph.ts'
import type { Condition, ElementDef, ReactApiRequest, ReactionTransport, SeedGraphData } from '../../app/src/domain/types.ts'
import { loadSeedGraph, makeElement, validateElementAgainstSchema } from './_helpers.ts'

function findElementByNameOrId(
  elements: Record<string, ElementDef>,
  raw: string,
): ElementDef | undefined {
  if (elements[raw]) return elements[raw]
  const norm = raw.trim().toLowerCase().replace(/ё/g, 'е')
  return Object.values(elements).find(
    (el) => el.name.trim().toLowerCase().replace(/ё/g, 'е') === norm,
  )
}

function findParsedSeedRecipes(seed: ReturnType<typeof loadSeedGraph>): Array<{
  a: ElementDef
  b: ElementDef
  condition: Condition
  result: ElementDef
}> {
  const out: Array<{ a: ElementDef; b: ElementDef; condition: Condition; result: ElementDef }> = []
  for (const [key, resultId] of Object.entries(seed.recipes)) {
    const colonIdx = key.lastIndexOf(':')
    if (colonIdx === -1) continue
    const pairPart = key.slice(0, colonIdx)
    const condition = key.slice(colonIdx + 1) as Condition
    const plusIdx = pairPart.indexOf('+')
    if (plusIdx === -1) continue
    const a = findElementByNameOrId(seed.elements, pairPart.slice(0, plusIdx))
    const b = findElementByNameOrId(seed.elements, pairPart.slice(plusIdx + 1))
    const result = seed.elements[resultId]
    if (a && b && result) {
      out.push({ a, b, condition, result })
    }
  }
  return out
}

describe('seed helpers & ReactionEngine', () => {
  const seed = loadSeedGraph()
  const parsedRecipes = findParsedSeedRecipes(seed)

  it('returns the 4 starter elements and super artifacts from seed', () => {
    const starters = getStarterElements(seed)
    assert.equal(starters.length, 4)
    assert.deepEqual(
      starters.map((s) => s.id),
      seed.starters,
    )

    const artifacts = getSuperArtifacts(seed)
    assert.ok(artifacts.length >= 5)
  })

  it('exposes canonicalKey consistent with seed synonyms', () => {
    const engine = createReactionEngine({ seed, transport: null })
    const synonymEntries = Object.entries(seed.synonyms ?? {})
    assert.ok(synonymEntries.length >= 1, 'Expected at least 1 synonym in seed_graph.json')

    const [aliasA, canonicalA] = synonymEntries[0]
    const [, canonicalB] = synonymEntries[Math.min(1, synonymEntries.length - 1)]
    assert.equal(
      engine.canonicalKey(aliasA, canonicalB, 'gentle'),
      engine.canonicalKey(canonicalA, canonicalB, 'gentle'),
    )
  })

  it('resolves Tier 1a exact seed recipes symmetrically without hitting transport', async () => {
    let transportCalls = 0
    const transport: ReactionTransport = {
      async react() {
        transportCalls++
        return null
      },
    }
    const engine = createReactionEngine({ seed, transport })

    const selfRecipe = parsedRecipes.find((r) => r.a.id === r.b.id)
    assert.ok(selfRecipe, 'Expected at least one self-recipe in seed')
    const selfRes = await engine.resolve(selfRecipe.a, selfRecipe.b, selfRecipe.condition)
    assert.equal(selfRes.element.id, selfRecipe.result.id)
    assert.equal(selfRes.source, 'seed')
    assert.equal(selfRes.cached, true)
    assert.equal(selfRes.is_first_discovery, false)

    const crossRecipe = parsedRecipes.find((r) => r.a.id !== r.b.id)
    assert.ok(crossRecipe, 'Expected at least one cross-recipe in seed')
    const resAB = await engine.resolve(crossRecipe.a, crossRecipe.b, crossRecipe.condition)
    const resBA = await engine.resolve(crossRecipe.b, crossRecipe.a, crossRecipe.condition)
    assert.equal(resAB.element.id, crossRecipe.result.id)
    assert.equal(resBA.element.id, crossRecipe.result.id)
    assert.equal(resAB.source, 'seed')
    assert.equal(transportCalls, 0)
  })

  it('runs Tier 2 live transport BEFORE offline Tier 1b wildcards, and falls back to wildcards when transport fails/null', async () => {
    const wildcardResult = makeElement({
      id: 'wc_target',
      name: 'ВайлдИтог',
      code: 'Wc',
      behavior: 'gravity_well',
    })
    const llmResult = makeElement({
      id: 'llm_target',
      name: 'УмныйИтог',
      code: 'Lm',
      behavior: 'orbit',
    })
    const localSeed: SeedGraphData = {
      ...seed,
      elements: {
        ...seed.elements,
        wc_target: wildcardResult,
      },
      wildcards: [
        {
          id: 'wc_test_rule',
          match_a: { behavior: 'time_slow' },
          match_b: { behavior: 'unstable' },
          condition: 'gentle',
          result_id: 'wc_target',
        },
      ],
    }

    const elemSlow = makeElement({ id: 'custom_slow', name: 'Медленный', code: 'Ms', behavior: 'time_slow' })
    const elemUnstable = makeElement({ id: 'custom_boom', name: 'Шаткий', code: 'Sh', behavior: 'unstable' })

    let reactCalls = 0
    const liveEngine = createReactionEngine({
      seed: localSeed,
      transport: {
        async react() {
          reactCalls++
          return {
            key: 'медленный+шаткий:gentle',
            element: llmResult,
            is_first_discovery: true,
            cached: false,
            source: 'llm',
          }
        },
      },
    })

    // Live transport wins over wildcard rule!
    const liveRes = await liveEngine.resolve(elemSlow, elemUnstable, 'gentle')
    assert.equal(reactCalls, 1)
    assert.equal(liveRes.source, 'llm')
    assert.equal(liveRes.element.id, 'llm_target')

    // When transport returns null or is absent, offline wildcard activates symmetrically!
    const nullTransportEngine = createReactionEngine({
      seed: localSeed,
      transport: {
        async react() {
          return null
        },
      },
    })
    const wcRes1 = await nullTransportEngine.resolve(elemSlow, elemUnstable, 'gentle')
    const wcRes2 = await nullTransportEngine.resolve(elemUnstable, elemSlow, 'gentle')
    assert.equal(wcRes1.source, 'wildcard')
    assert.equal(wcRes1.element.id, 'wc_target')
    assert.equal(wcRes2.source, 'wildcard')
    assert.equal(wcRes2.element.id, 'wc_target')
  })

  it('uses Tier 2 transport when no seed/wildcard matches', async () => {
    const calls: ReactApiRequest[] = []
    const elemA = makeElement({ id: 'custom_alpha', name: 'Альфа', code: 'Al', behavior: 'neutral' })
    const elemB = makeElement({ id: 'custom_beta', name: 'Бета', code: 'Bt', behavior: 'neutral' })
    const remoteElem = makeElement({
      id: 'obsidian_shard',
      name: 'Обсидиан',
      code: 'Ob',
      shape: 'crystal',
      behavior: 'neutral',
      color_primary: '#A855F7',
      color_secondary: '#F3E8FF',
      flavor: 'Вулканическое стекло из недр коллайдера.',
    })
    const transport: ReactionTransport = {
      async react(req) {
        calls.push(req)
        return {
          key: 'альфа+бета:impact',
          element: remoteElem,
          is_first_discovery: true,
          cached: false,
          source: 'llm',
        }
      },
    }

    const engine = createReactionEngine({ seed, transport })
    const res = await engine.resolve(elemA, elemB, 'impact')

    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0], {
      a: 'Альфа',
      b: 'Бета',
      condition: 'impact',
      lang: 'ru',
    })
    assert.equal(res.element.id, 'obsidian_shard')
    assert.equal(res.source, 'llm')
    assert.equal(res.is_first_discovery, true)
    assert.equal(res.cached, false)
  })

  it('falls back gracefully to Tier 3 when transport is null, returns null, throws, or returns malformed element', async () => {
    const a = makeElement({ id: 'custom_gamma', name: 'Гамма', code: 'Gm', behavior: 'neutral' })
    const b = makeElement({ id: 'custom_delta', name: 'Дельта', code: 'Dl', behavior: 'neutral' })

    const engines = [
      createReactionEngine({ seed, transport: null }),
      createReactionEngine({ seed, transport: { async react() { return null } } }),
      createReactionEngine({
        seed,
        transport: {
          async react() {
            throw new Error('network boom')
          },
        },
      }),
      createReactionEngine({
        seed,
        transport: {
          async react() {
            return {
              key: 'гамма+дельта:gentle',
              element: {
                id: 'BAD ID!',
                name: 'X',
                code: '123',
                shape: 'orb',
                color_primary: 'not-hex',
                color_secondary: '#FFFFFF',
                behavior: 'neutral',
                mass: 99,
                gravity_scale: 0,
                radius: 50,
                flavor: '',
              } as unknown as ReturnType<typeof makeElement>,
              is_first_discovery: false,
              cached: false,
              source: 'llm',
            }
          },
        },
      }),
    ]

    for (const engine of engines) {
      const res = await engine.resolve(a, b, 'gentle')
      assert.equal(res.source, 'local_fallback')
      assert.equal(res.cached, false)
      assert.deepEqual(validateElementAgainstSchema(res.element), [])
    }
  })

  it('resolveOfflineOnly works synchronously (seed -> wildcards -> local_fallback) and never calls transport', () => {
    let called = false
    const wcEl = makeElement({ id: 'wc_off', name: 'ОфлайнВайлд', code: 'Wo' })
    const localSeed: SeedGraphData = {
      ...seed,
      elements: { ...seed.elements, wc_off: wcEl },
      wildcards: [
        {
          id: 'wc_off_rule',
          match_a: { behavior: 'time_slow' },
          match_b: { behavior: 'unstable' },
          condition: 'gentle',
          result_id: 'wc_off',
        },
      ],
    }

    const engine = createReactionEngine({
      seed: localSeed,
      transport: {
        async react() {
          called = true
          return null
        },
      },
    })

    const sampleRecipe = parsedRecipes[0]
    assert.ok(sampleRecipe, 'Expected at least 1 recipe in seed')
    const seedRes = engine.resolveOfflineOnly(sampleRecipe.a, sampleRecipe.b, sampleRecipe.condition)
    assert.equal(seedRes.element.id, sampleRecipe.result.id)
    assert.equal(seedRes.source, 'seed')

    const slowDummy = makeElement({ id: 'd_slow', name: 'Стоп', behavior: 'time_slow' })
    const unstableDummy = makeElement({ id: 'd_unst', name: 'Бум', behavior: 'unstable' })
    const wcRes = engine.resolveOfflineOnly(slowDummy, unstableDummy, 'gentle')
    assert.equal(wcRes.source, 'wildcard')
    assert.equal(wcRes.element.id, 'wc_off')

    const customA = makeElement({ id: 'custom_eps', name: 'Эпсилон', code: 'Ep' })
    const customB = makeElement({ id: 'custom_zeta', name: 'Дзета', code: 'Zt' })
    const fallbackRes = engine.resolveOfflineOnly(customA, customB, 'gentle')
    assert.equal(fallbackRes.source, 'local_fallback')
    assert.deepEqual(validateElementAgainstSchema(fallbackRes.element), [])
    assert.equal(called, false)
  })
})
