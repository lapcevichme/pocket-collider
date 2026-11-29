import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  CHAOS_VERDICTS,
  DUPLICATE_ROASTS,
  FAIL_VERDICTS,
  GENIUS_VERDICTS,
  MEH_VERDICTS,
  PENALTY_SCENARIOS,
  QUANTUM_ORDERS,
  STARTER_ROASTS,
  evaluateOrderOffline,
  getCurrentOrder,
  getOrderById,
  getOrderSoftHint,
  getPenaltyScenarioById,
  judgeOrderWithFallback,
  pickNextOrder,
  pickPerformanceEffect,
  resolvePenaltySynthesis,
} from '../../app/src/domain/orders.ts'
import type { JudgeApiRequest, ReactionTransport } from '../../app/src/domain/types.ts'
import { hexToHsl, makeElement, validateElementAgainstSchema } from './_helpers.ts'

describe('Quantum Orders, Penalty Scenarios, Offline Judge & Performances', () => {
  it('defines 18-20 unique diverse orders (max 2 office) with guided 1-2-3 and shortPrompt <= 46 chars', () => {
    assert.ok(
      QUANTUM_ORDERS.length >= 18 && QUANTUM_ORDERS.length <= 20,
      `Expected 18..20 orders, got ${QUANTUM_ORDERS.length}`,
    )

    const ids = new Set<string>()
    const categories = new Set<string>()
    let officeCount = 0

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
      assert.ok(order.category, `Missing category on order ${order.id}`)
      categories.add(order.category)
      if (order.category === 'office') {
        officeCount += 1
      }
    }

    assert.ok(officeCount <= 2, `Expected max 2 office orders, got ${officeCount}`)
    for (const expectedCat of ['kitchen', 'animals', 'space', 'magic', 'extreme', 'scanner']) {
      assert.ok(categories.has(expectedCat), `Missing order category: ${expectedCat}`)
    }

    // Guided first 4 orders: 0 & 1 fun non-office, 2 = ord_03_cheat_scanner, 3 = ord_04_mini_orbit
    assert.notEqual(QUANTUM_ORDERS[0].category, 'office')
    assert.notEqual(QUANTUM_ORDERS[1].category, 'office')
    assert.equal(QUANTUM_ORDERS[2].id, 'ord_03_cheat_scanner')
    assert.equal(QUANTUM_ORDERS[2].category, 'scanner')
    assert.equal(QUANTUM_ORDERS[2].isScannerOrder, true)
    assert.ok(QUANTUM_ORDERS[2].prompt.includes('Чит-сканер'))

    assert.equal(QUANTUM_ORDERS[3].id, 'ord_04_mini_orbit')
    assert.equal(QUANTUM_ORDERS[3].category, 'space')
    assert.equal(QUANTUM_ORDERS[3].hintMode, 'centrifuge')
    assert.ok(QUANTUM_ORDERS[3].preferredBehaviors.includes('orbit'))
    assert.ok(QUANTUM_ORDERS[3].preferredBehaviors.includes('gravity_well'))
  })

  it('getOrderById resolves known orders and returns null for unknown ids', () => {
    assert.equal(getOrderById('ord_03_cheat_scanner')?.id, 'ord_03_cheat_scanner')
    assert.equal(getOrderById('ord_04_mini_orbit')?.id, 'ord_04_mini_orbit')
    assert.equal(getOrderById('ord_13_ufo_parking'), null)
    assert.equal(getOrderById(QUANTUM_ORDERS[0].id)?.id, QUANTUM_ORDERS[0].id)
    assert.equal(getOrderById('nonexistent_order'), null)
    assert.equal(getOrderById(''), null)
  })

  it('getOrderSoftHint returns spoiler-free guidance for scanner and regular orders', () => {
    const scannerOrder = getOrderById('ord_03_cheat_scanner')
    assert.ok(scannerOrder)
    const scannerHint = getOrderSoftHint(scannerOrder)
    assert.ok(scannerHint.includes('ЧИТ-СКАН'))
    assert.ok(scannerHint.includes('левый слот'))

    const orbitOrder = getOrderById('ord_04_mini_orbit')
    assert.ok(orbitOrder)
    const orbitHint = getOrderSoftHint(orbitOrder)
    assert.ok(orbitHint.includes(orbitOrder.prompt))
    assert.ok(orbitHint.includes('Вихрь'))
    assert.ok(orbitHint.includes('левый слот'))
  })

  it('getCurrentOrder and pickNextOrder preserve guided 0..3 and rotate >= 4 without back-to-back repeats', () => {
    assert.equal(getCurrentOrder(0).id, QUANTUM_ORDERS[0].id)
    assert.equal(getCurrentOrder(1).id, QUANTUM_ORDERS[1].id)
    assert.equal(getCurrentOrder(2).id, 'ord_03_cheat_scanner')
    assert.equal(getCurrentOrder(3).id, 'ord_04_mini_orbit')

    // Indices 3..19 visit all 17 non-(0..2) orders without duplicates
    const firstPassIds = new Set<string>()
    for (let idx = 3; idx < QUANTUM_ORDERS.length; idx += 1) {
      const ord = getCurrentOrder(idx)
      assert.equal(firstPassIds.has(ord.id), false, `Repeated order in first pass at ${idx}: ${ord.id}`)
      firstPassIds.add(ord.id)
    }
    assert.equal(firstPassIds.size, QUANTUM_ORDERS.length - 3)

    // Indices 4..19 visit all 16 non-guided pool orders without duplicates
    const poolPassIds = new Set<string>()
    for (let idx = 4; idx < QUANTUM_ORDERS.length; idx += 1) {
      const ord = getCurrentOrder(idx)
      assert.equal(poolPassIds.has(ord.id), false, `Repeated order in pool pass at ${idx}: ${ord.id}`)
      poolPassIds.add(ord.id)
    }
    assert.equal(poolPassIds.size, QUANTUM_ORDERS.length - 4)

    // Consecutive calls never repeat back-to-back across 60 indices
    let prevId = getCurrentOrder(0).id
    for (let idx = 1; idx <= 60; idx += 1) {
      const currId = getCurrentOrder(idx).id
      assert.notEqual(currId, prevId, `Back-to-back repeat at index ${idx}: ${currId}`)
      prevId = currId
    }

    // Invalid / negative indices are handled safely
    assert.ok(getCurrentOrder(-1).id.length > 0)
    assert.equal(getCurrentOrder(Number.NaN).id, QUANTUM_ORDERS[0].id)

    // pickNextOrder avoids recentOrderIds and strictly avoids last recent order even if all ids passed
    const recentFive = QUANTUM_ORDERS.slice(3, 8).map((o) => o.id)
    const picked = pickNextOrder(4, recentFive, 17)
    assert.equal(recentFive.includes(picked.id), false)
    assert.equal(picked.id, pickNextOrder(4, recentFive, 17).id)

    const allIds = QUANTUM_ORDERS.map((o) => o.id)
    const lastId = allIds[allIds.length - 1]
    const fallbackPick = pickNextOrder(12, allIds, 99)
    assert.notEqual(fallbackPick.id, lastId)
  })

  it('defines schema-valid PENALTY_SCENARIOS with L >= 0.45 and symmetric resolvePenaltySynthesis', () => {
    assert.equal(getPenaltyScenarioById(null), null)
    assert.equal(getPenaltyScenarioById('unknown' as never), null)

    const sandwich = getPenaltyScenarioById('idiot_sandwich')
    const clown = getPenaltyScenarioById('flask_duty_clown')
    assert.ok(sandwich)
    assert.ok(clown)
    assert.deepEqual(sandwich, PENALTY_SCENARIOS.idiot_sandwich)
    assert.deepEqual(clown, PENALTY_SCENARIOS.flask_duty_clown)

    assert.equal(sandwich.elementA.id, 'penalty_bread')
    assert.equal(sandwich.elementA.name, 'Хлеб')
    assert.equal(sandwich.elementB.id, 'penalty_ego')
    assert.equal(sandwich.elementB.name, 'Эго')
    assert.equal(sandwich.result.id, 'penalty_idiot_sandwich')
    assert.equal(sandwich.result.name, 'Бутерброд-Огузок')
    assert.ok(sandwich.result.flavor.includes('Я огузок с хлебом, шеф!'))
    assert.ok(sandwich.roast.includes('Я огузок с хлебом, шеф!'))

    assert.equal(clown.elementA.id, 'penalty_clown')
    assert.equal(clown.elementA.name, 'Клоун')
    assert.equal(clown.elementB.id, 'penalty_jester_hat')
    assert.equal(clown.elementB.name, 'Колпак')
    assert.equal(clown.result.id, 'penalty_flask_duty_clown')
    assert.equal(clown.result.name, 'Дежурный по колбе')
    assert.ok(clown.result.flavor.includes('Главный по сырым стартерам'))
    assert.ok(clown.roast.includes('Дежурный по колбе'))

    for (const scenario of [sandwich, clown]) {
      for (const el of [scenario.elementA, scenario.elementB, scenario.result]) {
        assert.deepEqual(
          validateElementAgainstSchema(el),
          [],
          `Schema validation failed for penalty element ${el.id}`,
        )
        const hsl = hexToHsl(el.color_primary)
        assert.ok(
          hsl.l >= 0.45,
          `Penalty element ${el.id} color_primary ${el.color_primary} too dark (L=${hsl.l.toFixed(3)})`,
        )
      }
    }

    assert.equal(
      resolvePenaltySynthesis('idiot_sandwich', 'penalty_bread', 'penalty_ego')?.id,
      'penalty_idiot_sandwich',
    )
    assert.equal(
      resolvePenaltySynthesis('idiot_sandwich', 'penalty_ego', 'penalty_bread')?.id,
      'penalty_idiot_sandwich',
    )
    assert.equal(
      resolvePenaltySynthesis('flask_duty_clown', 'penalty_jester_hat', 'penalty_clown')?.id,
      'penalty_flask_duty_clown',
    )
    assert.equal(resolvePenaltySynthesis('idiot_sandwich', 'penalty_clown', 'penalty_ego'), null)
  })

  it('expands all 6 offline Judge verdict pools to 8-10 varied non-office lines', () => {
    for (const [name, pool] of [
      ['STARTER_ROASTS', STARTER_ROASTS],
      ['DUPLICATE_ROASTS', DUPLICATE_ROASTS],
      ['FAIL_VERDICTS', FAIL_VERDICTS],
      ['MEH_VERDICTS', MEH_VERDICTS],
      ['CHAOS_VERDICTS', CHAOS_VERDICTS],
      ['GENIUS_VERDICTS', GENIUS_VERDICTS],
    ] as const) {
      assert.ok(pool.length >= 8 && pool.length <= 10, `${name} should have 8-10 lines, got ${pool.length}`)
      assert.equal(new Set(pool).size, pool.length, `${name} has duplicate templates`)
      for (const line of pool) {
        assert.ok(line.includes('{name}'), `${name} template missing {name}: ${line}`)
        const lower = line.toLowerCase()
        assert.equal(lower.includes('понедельник'), false, `Office cliché in ${name}: ${line}`)
        assert.equal(lower.includes('бухгалтер'), false, `Office cliché in ${name}: ${line}`)
        assert.equal(lower.includes('созвон'), false, `Office cliché in ${name}: ${line}`)
      }
    }
  })

  it('evaluateOrderOffline roasts raw starters and duplicates, avoids recent_verdicts, and stays deterministic', () => {
    const starterIds = ['water', 'fire', 'earth', 'air']
    const water = makeElement({ id: 'water', name: 'Вода', code: 'Aq', behavior: 'neutral' })
    const fire = makeElement({ id: 'fire', name: 'Огонь', code: 'Ig', behavior: 'neutral' })

    for (const order of QUANTUM_ORDERS.slice(0, 5)) {
      for (const starter of [water, fire]) {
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

    // Duplicate roast + recent_verdicts avoidance
    const mud = makeElement({ id: 'mud', name: 'Грязь', code: 'Md', behavior: 'time_slow' })
    const dup1 = evaluateOrderOffline(QUANTUM_ORDERS[0], mud, starterIds, {
      attempt_number: 1,
      is_duplicate: true,
      mood_seed: 10,
    })
    assert.equal(dup1.reaction_tag, 'fail')
    assert.ok(dup1.verdict.includes('Грязь'))

    const dup2 = evaluateOrderOffline(QUANTUM_ORDERS[0], mud, starterIds, {
      attempt_number: 2,
      is_duplicate: true,
      mood_seed: 10,
      recent_verdicts: [dup1.verdict],
    })
    assert.notEqual(dup2.verdict, dup1.verdict)

    // Backwards-compatible determinism on spider order (now index 0)
    const spiderOrder = QUANTUM_ORDERS[0]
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
      flavor: 'Взрыв и вулкан сожгли всю кухню.',
    })

    const r1 = evaluateOrderOffline(spiderOrder, goodMatch, starterIds)
    const r2 = evaluateOrderOffline(spiderOrder, goodMatch, starterIds)
    assert.deepEqual(r1, r2)
    assert.ok(r1.score >= 82, `Expected genius score >= 82, got ${r1.score}`)
    assert.equal(r1.reaction_tag, 'genius')

    // Passing recent_verdicts forces a fresh verdict even for identical inputs
    const r3 = evaluateOrderOffline(spiderOrder, goodMatch, starterIds, {
      recent_verdicts: [r1.verdict],
    })
    assert.notEqual(r3.verdict, r1.verdict)

    const badRes = evaluateOrderOffline(spiderOrder, badMatch, starterIds)
    assert.ok(badRes.score < 45, `Expected anti-keyword penalty < 45, got ${badRes.score}`)
    assert.ok(badRes.reaction_tag === 'fail' || badRes.reaction_tag === 'meh')
    assert.ok(badRes.score >= 12)
  })

  it('judgeOrderWithFallback forwards optional context to transport and offline fallback', async () => {
    const order = QUANTUM_ORDERS[0]
    const el = makeElement({ id: 'wind', name: 'Ветер', code: 'Wn', behavior: 'repel' })
    const seenRequests: JudgeApiRequest[] = []

    const goodTransport: ReactionTransport = {
      async react() {
        return null
      },
      async judgeOrder(req) {
        seenRequests.push(req)
        return {
          score: 95,
          verdict: 'Паук унесён в стратосферу!',
          reaction_tag: 'genius',
          resonance_bonus: 27,
          source: 'llm',
        }
      },
    }
    const remoteRes = await judgeOrderWithFallback(order, el, goodTransport, ['water'], {
      attempt_number: 2,
      recent_verdicts: ['Старый вердикт'],
      is_raw_starter: false,
      is_duplicate: false,
      mood_seed: 42,
    })
    assert.equal(remoteRes.score, 95)
    assert.equal(remoteRes.reaction_tag, 'genius')
    assert.equal(remoteRes.source, 'llm')
    assert.equal(seenRequests[0].attempt_number, 2)
    assert.deepEqual(seenRequests[0].recent_verdicts, ['Старый вердикт'])
    assert.equal(seenRequests[0].is_raw_starter, false)
    assert.equal(seenRequests[0].is_duplicate, false)
    assert.equal(seenRequests[0].mood_seed, 42)

    const nullTransport: ReactionTransport = {
      async react() {
        return null
      },
      async judgeOrder() {
        return null
      },
    }
    const offlineFromNull = await judgeOrderWithFallback(order, el, nullTransport, ['water'], {
      attempt_number: 2,
      is_duplicate: true,
    })
    assert.equal(offlineFromNull.source, 'local_offline')
    assert.equal(offlineFromNull.reaction_tag, 'fail')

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
