import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  QUANTUM_ORDERS,
  evaluateOrderOffline,
  getCurrentOrder,
  judgeOrderWithFallback,
  pickPerformanceEffect,
} from '../../app/src/domain/orders.ts'
import type { ReactionTransport } from '../../app/src/domain/types.ts'
import { makeElement } from './_helpers.ts'

describe('Quantum Orders, Offline Judge & Performances', () => {
  it('defines 18 unique hilarious orders with shortPrompt <= 46 chars', () => {
    assert.equal(QUANTUM_ORDERS.length, 18)

    const ids = new Set<string>()
    for (const order of QUANTUM_ORDERS) {
      assert.ok(order.id.length > 0)
      assert.equal(ids.has(order.id), false, `Duplicate order id: ${order.id}`)
      ids.add(order.id)
      assert.ok(order.caller.length > 0)
      assert.ok(order.prompt.length > 10)
      assert.ok(
        order.shortPrompt.length > 0 && order.shortPrompt.length <= 46,
        `shortPrompt too long (${order.shortPrompt.length} chars) for ${order.id}: "${order.shortPrompt}"`,
      )
      assert.ok(order.preferredBehaviors.length > 0)
      assert.ok(order.preferredKeywords.length > 0)
    }

    assert.equal(QUANTUM_ORDERS[0].hintMode, 'gentle')
    assert.equal(QUANTUM_ORDERS[1].hintMode, 'impact')
    assert.equal(QUANTUM_ORDERS[2].hintMode, 'centrifuge')
  })

  it('getCurrentOrder wraps indices cleanly across bounds and negative values', () => {
    assert.equal(getCurrentOrder(0).id, QUANTUM_ORDERS[0].id)
    assert.equal(getCurrentOrder(17).id, QUANTUM_ORDERS[17].id)
    assert.equal(getCurrentOrder(18).id, QUANTUM_ORDERS[0].id)
    assert.equal(getCurrentOrder(-1).id, QUANTUM_ORDERS[17].id)
    assert.equal(getCurrentOrder(Number.NaN).id, QUANTUM_ORDERS[0].id)
  })

  it('evaluateOrderOffline roasts raw starters with 18-38% and fail tag', () => {
    const starterIds = ['coffee', 'fire', 'cat', 'deadline']
    const coffee = makeElement({ id: 'coffee', name: 'Кофе', code: 'Cf', behavior: 'neutral' })
    const fire = makeElement({ id: 'fire', name: 'Огонь', code: 'Ig', behavior: 'neutral' })

    for (const order of QUANTUM_ORDERS.slice(0, 5)) {
      for (const starter of [coffee, fire]) {
        const res = evaluateOrderOffline(order, starter, starterIds)
        assert.ok(
          res.score >= 18 && res.score <= 38,
          `Expected starter score 18..38, got ${res.score} for ${starter.id} on ${order.id}`,
        )
        assert.equal(res.reaction_tag, 'fail')
        assert.equal(res.source, 'local_offline')
        assert.equal(res.resonance_bonus, Math.round(8 + (res.score / 100) * 20))
        assert.ok(res.verdict.includes(starter.name))
      }
    }
  })

  it('evaluateOrderOffline is deterministic, rewards keyword+behavior matches, and penalizes antiKeywords', () => {
    const order = QUANTUM_ORDERS[1] // spider on kitchen: impact, antiKeywords include огонь/пожар/взрыв
    const goodMatch = makeElement({
      id: 'cat_vacuum',
      name: 'Котопылесос',
      code: 'Kp',
      behavior: 'repel',
      flavor: 'Ловит пауков без огня и паники.',
    })
    const badMatch = makeElement({
      id: 'kitchen_fire',
      name: 'Пожар',
      code: 'Pj',
      behavior: 'neutral',
      flavor: 'Взрыв и огонь сожгли всю кухню.',
    })

    const r1 = evaluateOrderOffline(order, goodMatch, ['coffee', 'fire', 'cat', 'deadline'])
    const r2 = evaluateOrderOffline(order, goodMatch, ['coffee', 'fire', 'cat', 'deadline'])
    assert.deepEqual(r1, r2)
    assert.ok(r1.score >= 82, `Expected genius score >= 82, got ${r1.score}`)
    assert.equal(r1.reaction_tag, 'genius')
    assert.equal(r1.resonance_bonus, Math.round(8 + (r1.score / 100) * 20))

    const badRes = evaluateOrderOffline(order, badMatch, ['coffee', 'fire', 'cat', 'deadline'])
    assert.ok(badRes.score < 45, `Expected anti-keyword penalty < 45, got ${badRes.score}`)
    assert.ok(badRes.reaction_tag === 'fail' || badRes.reaction_tag === 'meh')
    assert.ok(badRes.score >= 12)
  })

  it('judgeOrderWithFallback uses remote judge when valid and falls back offline on failure', async () => {
    const order = QUANTUM_ORDERS[0]
    const el = makeElement({ id: 'espresso', name: 'Двойной эспрессо', code: 'De', behavior: 'chain_spark' })

    const goodTransport: ReactionTransport = {
      async react() {
        return null
      },
      async judgeOrder() {
        return {
          score: 95,
          verdict: 'Понедельник повержен одним глотком!',
          reaction_tag: 'genius',
          resonance_bonus: 27,
          source: 'llm',
        }
      },
    }
    const remoteRes = await judgeOrderWithFallback(order, el, goodTransport)
    assert.equal(remoteRes.score, 95)
    assert.equal(remoteRes.reaction_tag, 'genius')
    assert.equal(remoteRes.source, 'llm')

    const nullTransport: ReactionTransport = {
      async react() {
        return null
      },
      async judgeOrder() {
        return null
      },
    }
    const offlineFromNull = await judgeOrderWithFallback(order, el, nullTransport)
    assert.equal(offlineFromNull.source, 'local_offline')

    const throwingTransport: ReactionTransport = {
      async react() {
        return null
      },
      async judgeOrder() {
        throw new Error('503')
      },
    }
    const offlineFromThrow = await judgeOrderWithFallback(order, el, throwingTransport)
    assert.equal(offlineFromThrow.source, 'local_offline')
  })

  it('pickPerformanceEffect maps behaviors, negative gravity, and comedy keywords cleanly', () => {
    assert.equal(
      pickPerformanceEffect(makeElement({ behavior: 'unstable' }), 'impact', true)?.id,
      'shockwave',
    )
    assert.equal(
      pickPerformanceEffect(makeElement({ behavior: 'chain_spark' }), 'gentle', false)?.id,
      'turbo_panic',
    )
    assert.equal(
      pickPerformanceEffect(makeElement({ behavior: 'time_slow' }), 'gentle', true)?.id,
      'slowmo_zen',
    )
    assert.equal(
      pickPerformanceEffect(makeElement({ behavior: 'repel' }), 'centrifuge', true)?.id,
      'antigrav_burst',
    )
    assert.equal(
      pickPerformanceEffect(makeElement({ behavior: 'neutral', gravity_scale: -0.35 }), 'gentle', true)?.id,
      'antigrav_burst',
    )
    assert.equal(
      pickPerformanceEffect(
        makeElement({ id: 'night_zoomies', name: 'Ночной тыгыдык', behavior: 'neutral' }),
        'impact',
        true,
      )?.id,
      'turbo_panic',
    )
    assert.equal(
      pickPerformanceEffect(
        makeElement({ id: 'plain_brick', name: 'Кирпич', behavior: 'neutral', mass: 1.5, gravity_scale: 0.8 }),
        'gentle',
        false,
      ),
      null,
    )
  })
})
