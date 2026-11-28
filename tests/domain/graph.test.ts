import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createReactionEngine, getStarterElements, getSuperArtifacts } from '../../app/src/domain/graph.ts'
import type { ReactApiRequest, ReactionTransport } from '../../app/src/domain/types.ts'
import { loadSeedGraph, makeElement, validateElementAgainstSchema } from './_helpers.ts'

describe('seed helpers & ReactionEngine', () => {
  const seed = loadSeedGraph()

  it('returns the 4 starter elements and super artifacts from seed', () => {
    const starters = getStarterElements(seed)
    assert.equal(starters.length, 4)
    assert.deepEqual(
      starters.map((s) => s.id),
      ['hydrogen', 'carbon', 'fire', 'water'],
    )

    const artifacts = getSuperArtifacts(seed)
    assert.ok(artifacts.length >= 5)
  })

  it('exposes canonicalKey consistent with seed synonyms', () => {
    const engine = createReactionEngine({ seed, transport: null })
    assert.equal(
      engine.canonicalKey('Водяной пар', 'Магма', 'gentle'),
      engine.canonicalKey('Лава', 'Пар', 'gentle'),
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

    const carbon = seed.elements.carbon
    const diamond = await engine.resolve(carbon, carbon, 'impact')
    assert.equal(diamond.element.id, 'diamond')
    assert.equal(diamond.source, 'seed')
    assert.equal(diamond.cached, true)
    assert.equal(diamond.is_first_discovery, false)

    const fire = seed.elements.fire
    const water = seed.elements.water
    const steamA = await engine.resolve(fire, water, 'gentle')
    const steamB = await engine.resolve(water, fire, 'gentle')
    assert.equal(steamA.element.id, 'steam')
    assert.equal(steamB.element.id, 'steam')
    assert.equal(steamA.source, 'seed')
    assert.equal(transportCalls, 0)
  })

  it('resolves Tier 1b wildcards symmetrically without hitting transport', async () => {
    let transportCalls = 0
    const transport: ReactionTransport = {
      async react() {
        transportCalls++
        return null
      },
    }
    const engine = createReactionEngine({ seed, transport })

    // Use a custom neutral element that won't match any exact recipe with black_hole
    const unknownOrb = makeElement({ id: 'unknown_orb', name: 'Неон', shape: 'orb', behavior: 'neutral' })
    const blackHole = seed.elements.black_hole
    const r1 = await engine.resolve(blackHole, unknownOrb, 'impact')
    const r2 = await engine.resolve(unknownOrb, blackHole, 'impact')
    assert.equal(r1.element.id, 'supernova')
    assert.equal(r2.element.id, 'supernova')
    assert.equal(r1.source, 'wildcard')
    assert.equal(transportCalls, 0)

    // Behavior-based wildcard: time_slow + unstable (gentle) -> stasis_core
    const timeSlowDummy = makeElement({ id: 'dummy_slow', name: 'ТестЗамедл', behavior: 'time_slow' })
    const unstableDummy = makeElement({ id: 'dummy_unstable', name: 'ТестРаспад', behavior: 'unstable' })
    const r3 = await engine.resolve(unstableDummy, timeSlowDummy, 'gentle')
    assert.equal(r3.element.id, 'stasis_core')
    assert.equal(r3.source, 'wildcard')
    assert.equal(transportCalls, 0)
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

  it('resolveOfflineOnly works synchronously and never calls transport', () => {
    let called = false
    const engine = createReactionEngine({
      seed,
      transport: {
        async react() {
          called = true
          return null
        },
      },
    })

    const seedRes = engine.resolveOfflineOnly(seed.elements.carbon, seed.elements.carbon, 'gentle')
    assert.equal(seedRes.element.id, 'graphite')
    assert.equal(seedRes.source, 'seed')

    const customA = makeElement({ id: 'custom_eps', name: 'Эпсилон', code: 'Ep' })
    const customB = makeElement({ id: 'custom_zeta', name: 'Дзета', code: 'Zt' })
    const fallbackRes = engine.resolveOfflineOnly(customA, customB, 'gentle')
    assert.equal(fallbackRes.source, 'local_fallback')
    assert.deepEqual(validateElementAgainstSchema(fallbackRes.element), [])
    assert.equal(called, false)
  })
})
