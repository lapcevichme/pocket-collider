import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { RESONANCE_RULES } from '../../app/src/domain/constants.ts'
import { generateLocalFallback } from '../../app/src/domain/fallback.ts'
import { QUANTUM_ORDERS } from '../../app/src/domain/orders.ts'
import { createProgressionEngine } from '../../app/src/domain/progression.ts'
import type { SynthesisResult } from '../../app/src/domain/types.ts'
import { loadSeedGraph, makeElement } from './_helpers.ts'

describe('ProgressionEngine', () => {
  const seed = loadSeedGraph()
  const starterEls = seed.starters.map((id) => seed.elements[id])
  const starterIdSet = new Set(seed.starters)
  const nonStarters = Object.values(seed.elements).filter((el) => !starterIdSet.has(el.id))

  it('initializes with 4 starters, 4 incomplete quests, 0 resonance, V3 defaults, and V6 onboarding/patience fields', () => {
    const engine = createProgressionEngine({ seed })
    const state = engine.getState()

    assert.deepEqual(state.discoveredOrder, seed.starters)
    assert.equal(Object.keys(state.discoveredElements).length, seed.starters.length)
    assert.equal(state.resonance, 0)
    assert.equal(state.collapsedOnce, false)
    assert.equal(state.sandboxMode, false)
    assert.equal(state.quests.length, 4)
    assert.ok(state.quests.every((q) => !q.completed))
    assert.deepEqual(state.unlockedArtifacts, [])
    assert.equal(state.activeMutatorId, null)
    assert.deepEqual(state.completedOrderIds, [])
    assert.equal(state.currentOrderIndex, 0)
    assert.equal(state.currentOrderId, QUANTUM_ORDERS[0].id)
    assert.deepEqual(state.recentOrderIds, [])
    assert.equal(state.orderPatience, 3)
    assert.deepEqual(state.orderSubmittedIds, [])
    assert.equal(state.activePenaltyId, null)
    assert.equal(state.penaltyCount, 0)
    assert.deepEqual(state.recentJudgeVerdicts, [])
    assert.equal(state.bestJudgeScore, 0)
    assert.equal(state.collapseCycle, 1)
    assert.deepEqual(state.onboarding, {
      gentle: false,
      impact: false,
      centrifuge: false,
      shake: false,
    })
  })

  it('completes all 4 quests and reaches 100% smoothly with 5-6 discoveries', () => {
    const engine = createProgressionEngine({ seed })
    let t = 1000

    const shortOrbit = engine.recordPhysicsEvent(
      { type: 'orbit_sustained', orbitElementId: 'o1', anchorElementId: 'a1', durationSec: 1.5 },
      t,
    )
    assert.equal(shortOrbit.completedQuest, null)

    const shortSlow = engine.recordPhysicsEvent(
      { type: 'unstable_slowed', unstableElementId: 'u1', slowElementId: 's1', durationSec: 0.5 },
      t + 100,
    )
    assert.equal(shortSlow.completedQuest, null)

    t += 1000
    const q1 = engine.recordPhysicsEvent(
      { type: 'orbit_sustained', orbitElementId: 'o1', anchorElementId: 'a1', durationSec: 2.2 },
      t,
    )
    assert.equal(q1.completedQuest?.id, 'q1')
    assert.equal(q1.resonanceDelta, 12)

    t += 1000
    const q2 = engine.recordPhysicsEvent(
      { type: 'unstable_slowed', unstableElementId: 'u1', slowElementId: 's1', durationSec: 1.1 },
      t,
    )
    assert.equal(q2.completedQuest?.id, 'q2')
    assert.equal(q2.resonanceDelta, 12)

    t += 1000
    const q3 = engine.recordPhysicsEvent(
      { type: 'chain_impact', sparkElementId: 'sp1', resultElementId: 'r1' },
      t,
    )
    assert.equal(q3.completedQuest?.id, 'q3')
    assert.equal(q3.resonanceDelta, 15)

    t += 1000
    const q4 = engine.recordPhysicsEvent(
      { type: 'centrifuge_merged', aId: starterEls[0].id, bId: starterEls[1].id, resultElementId: nonStarters[0].id },
      t,
    )
    assert.equal(q4.completedQuest?.id, 'q4')
    assert.equal(q4.resonanceDelta, 12)

    assert.equal(engine.getState().resonance, 51)
    assert.equal(q4.readyForCollapse, false)

    // 5 new discoveries (+10 each) bring 51 -> 100 (clamped)
    const fiveNew = nonStarters.slice(0, 5)
    let lastUpdate = q4
    for (const el of fiveNew) {
      const synth: SynthesisResult = {
        key: `test+${el.id}:gentle`,
        element: el,
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'seed',
      }
      lastUpdate = engine.recordDiscovery(synth, starterEls[0], starterEls[1])
      assert.equal(lastUpdate.isNewElement, true)
    }

    assert.equal(lastUpdate.snapshot.resonance, 100)
    assert.equal(lastUpdate.readyForCollapse, true)

    // Repeat discovery adds +2 (clamped at 100) and isNewElement === false
    const repeat = engine.recordDiscovery(
      {
        key: `test+${fiveNew[0].id}:gentle`,
        element: fiveNew[0],
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'seed',
      },
      starterEls[0],
      starterEls[1],
    )
    assert.equal(repeat.isNewElement, false)
    assert.equal(repeat.snapshot.resonance, 100)
  })

  it('enforces anti-spam cooldowns via explicit nowMs', () => {
    const engine = createProgressionEngine({ seed })

    const tooSmall = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 1 }, 1000)
    assert.equal(tooSmall.resonanceDelta, 0)

    const cr1 = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 2 }, 1000)
    assert.equal(cr1.resonanceDelta, 5)

    const crSpam = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 3 }, 2500)
    assert.equal(crSpam.resonanceDelta, 0)

    const crAfter = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 2 }, 4000)
    assert.equal(crAfter.resonanceDelta, 5)

    const sh1 = engine.recordPhysicsEvent({ type: 'overheat_shake' }, 10000)
    assert.equal(sh1.resonanceDelta, 3)

    const shSpam = engine.recordPhysicsEvent({ type: 'overheat_shake' }, 13500)
    assert.equal(shSpam.resonanceDelta, 0)

    const shAfter = engine.recordPhysicsEvent({ type: 'overheat_shake' }, 14000)
    assert.equal(shAfter.resonanceDelta, 3)
  })

  it('triggerCollapse selects dominant behavior artifact, generates shareText, increments collapseCycle, and resets resonance', () => {
    const engine = createProgressionEngine({ seed })
    engine.recordPhysicsEvent(
      { type: 'orbit_sustained', orbitElementId: 'o1', anchorElementId: 'a1', durationSec: 2.5 },
      1000,
    )

    const orbitEl = Object.values(seed.elements).find((e) => e.behavior === 'orbit') ?? makeElement({ behavior: 'orbit' })
    const neutralEl = Object.values(seed.elements).find((e) => e.behavior === 'neutral') ?? starterEls[0]

    const collapse = engine.triggerCollapse([
      orbitEl,
      orbitEl,
      neutralEl,
    ])

    assert.equal(collapse.artifact.dominant_behavior, 'orbit')
    assert.equal(collapse.snapshot.collapsedOnce, true)
    assert.equal(collapse.snapshot.collapseCycle, 2)
    assert.equal(collapse.snapshot.resonance, 0)
    assert.ok(collapse.snapshot.unlockedArtifacts.includes(collapse.artifact.id))
    assert.equal(collapse.completedQuestsCount, 1)
    assert.ok(collapse.shareText.includes(collapse.artifact.name))
    assert.ok(collapse.shareText.includes(collapse.artifact.title))

    const sandboxSnap = engine.markSandboxMode()
    assert.equal(sandboxSnap.sandboxMode, true)
  })

  it('resetFlaskOnly preserves Codex, formulas, quests, and artifacts', () => {
    const engine = createProgressionEngine({ seed })
    const resultEl = nonStarters[0]
    engine.recordDiscovery(
      {
        key: `${starterEls[0].id}+${starterEls[1].id}:gentle`,
        element: resultEl,
        condition: 'gentle',
        is_first_discovery: true,
        cached: false,
        source: 'seed',
      },
      starterEls[0],
      starterEls[1],
    )
    engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 2 }, 1000)
    engine.resetFlaskOnly()

    const state = engine.getState()
    assert.ok(resultEl.id in state.discoveredElements)
    assert.equal(state.formulas.length, 1)

    const afterReset = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 2 }, 1100)
    assert.equal(afterReset.resonanceDelta, 5)
  })

  it('serializes and hydrates cleanly (including V3 fields), and recovers gracefully from corrupt JSON', () => {
    const engine = createProgressionEngine({ seed })
    engine.recordPhysicsEvent({ type: 'chain_impact', sparkElementId: 'sp1', resultElementId: 'r1' }, 500)
    engine.recordDiscovery(
      {
        key: `${starterEls[0].id}+${starterEls[1].id}:gentle`,
        element: nonStarters[0],
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'seed',
      },
      starterEls[0],
      starterEls[1],
    )
    engine.recordOrderSubmission('ord_01_monday', {
      score: 88,
      verdict: 'Гениально!',
      reaction_tag: 'genius',
      resonance_bonus: 26,
      source: 'llm',
    })
    engine.setActiveMutator('hyper_magnet')

    const saved = engine.serialize()
    const restored = createProgressionEngine({ seed, savedJson: saved })
    assert.deepEqual(restored.getState(), engine.getState())
    assert.equal(restored.getState().activeMutatorId, 'hyper_magnet')
    assert.equal(restored.getState().bestJudgeScore, 88)
    assert.equal(restored.getState().currentOrderIndex, 1)
    assert.deepEqual(restored.getState().completedOrderIds, ['ord_01_monday'])

    for (const bad of [
      '{not valid json',
      'null',
      '123',
      '{"resonance": 9999, "quests": "broken", "activeMutatorId": "bogus", "collapseCycle": -5, "bestJudgeScore": 999}',
    ]) {
      const safe = createProgressionEngine({ seed, savedJson: bad })
      const st = safe.getState()
      assert.ok(st.resonance >= 0 && st.resonance <= 100)
      assert.equal(st.quests.length, 4)
      assert.ok(seed.starters.every((id) => id in st.discoveredElements))
      assert.equal(st.activeMutatorId, null)
      assert.ok(st.collapseCycle >= 1)
      assert.ok(st.bestJudgeScore >= 0 && st.bestJudgeScore <= 100)
    }
  })

  it('supports V3 order submissions, order skips, mutator selection, and scanned element registration', () => {
    const engine = createProgressionEngine({ seed })

    const orderUpd1 = engine.recordOrderSubmission('ord_01_monday', {
      score: 74,
      verdict: 'Хаос-класс!',
      reaction_tag: 'chaos',
      resonance_bonus: 23,
      source: 'local_offline',
    })
    assert.equal(orderUpd1.resonanceDelta, 23)
    assert.equal(orderUpd1.snapshot.resonance, 23)
    assert.equal(orderUpd1.snapshot.currentOrderIndex, 1)
    assert.equal(orderUpd1.snapshot.bestJudgeScore, 74)
    assert.deepEqual(orderUpd1.snapshot.completedOrderIds, ['ord_01_monday'])

    // Submitting lower score keeps bestJudgeScore=74 and avoids duplicate completedOrderIds
    const orderUpd2 = engine.recordOrderSubmission('ord_01_monday', {
      score: 40,
      verdict: 'Ну такое',
      reaction_tag: 'meh',
      resonance_bonus: 16,
      source: 'local_offline',
    })
    assert.equal(orderUpd2.snapshot.bestJudgeScore, 74)
    assert.equal(orderUpd2.snapshot.currentOrderIndex, 2)
    assert.deepEqual(orderUpd2.snapshot.completedOrderIds, ['ord_01_monday'])

    const afterSkip = engine.skipCurrentOrder()
    assert.equal(afterSkip.currentOrderIndex, 3)

    const withMutator = engine.setActiveMutator('antigravity')
    assert.equal(withMutator.activeMutatorId, 'antigravity')
    const clearedMutator = engine.setActiveMutator(null)
    assert.equal(clearedMutator.activeMutatorId, null)

    const scanned = makeElement({
      id: 'scanned_mug',
      name: 'Кружка Тимлида',
      code: 'Km',
      behavior: 'chain_spark',
      flavor: 'Помнит три релиза и ноль часов сна.',
    })
    const scanNew = engine.registerScannedElement(scanned)
    assert.equal(scanNew.isNewElement, true)
    assert.equal(scanNew.resonanceDelta, RESONANCE_RULES.DISCOVERY_NEW_DELTA)
    assert.ok('scanned_mug' in scanNew.snapshot.discoveredElements)

    const scanRepeat = engine.registerScannedElement(scanned)
    assert.equal(scanRepeat.isNewElement, false)
    assert.equal(scanRepeat.resonanceDelta, RESONANCE_RULES.DISCOVERY_REPEAT_DELTA)

    // unlockElement adds base element idempotently with 0 resonance delta and persists via serialize()
    const unlockWater = makeElement({
      id: 'water_unlock_test',
      name: 'Вода',
      code: 'Aq',
      flavor: 'Главная угроза ноутбуку.',
    })
    const u1 = engine.unlockElement(unlockWater)
    assert.equal(u1.isNewElement, true)
    assert.equal(u1.resonanceDelta, 0)
    assert.ok('water_unlock_test' in u1.snapshot.discoveredElements)
    assert.ok(u1.snapshot.discoveredOrder.includes('water_unlock_test'))

    const u2 = engine.unlockElement(unlockWater)
    assert.equal(u2.isNewElement, false)
    assert.equal(u2.resonanceDelta, 0)

    const restoredAfterUnlock = createProgressionEngine({ seed, savedJson: engine.serialize() })
    assert.ok('water_unlock_test' in restoredAfterUnlock.getState().discoveredElements)
  })

  it('awards reduced resonance deltas for local_fallback discoveries (new and repeat)', () => {
    const engine = createProgressionEngine({ seed })
    const fallbackEl = generateLocalFallback(nonStarters[0], nonStarters[1], 'gentle')

    const firstFallback = engine.recordDiscovery(
      {
        key: `${nonStarters[0].id}+${nonStarters[1].id}:gentle`,
        element: fallbackEl,
        condition: 'gentle',
        is_first_discovery: true,
        cached: false,
        source: 'local_fallback',
      },
      nonStarters[0],
      nonStarters[1],
    )
    assert.equal(firstFallback.isNewElement, true)
    assert.equal(firstFallback.resonanceDelta, RESONANCE_RULES.DISCOVERY_FALLBACK_DELTA)
    assert.equal(firstFallback.snapshot.resonance, 2)

    const repeatFallback = engine.recordDiscovery(
      {
        key: `${nonStarters[0].id}+${nonStarters[1].id}:gentle`,
        element: fallbackEl,
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'local_fallback',
      },
      nonStarters[0],
      nonStarters[1],
    )
    assert.equal(repeatFallback.isNewElement, false)
    assert.equal(repeatFallback.resonanceDelta, RESONANCE_RULES.DISCOVERY_FALLBACK_REPEAT_DELTA)
    assert.equal(repeatFallback.snapshot.resonance, 3)

    const curatedFirst = engine.recordDiscovery(
      {
        key: `${starterEls[0].id}+${starterEls[1].id}:gentle`,
        element: nonStarters[0],
        condition: 'gentle',
        is_first_discovery: true,
        cached: false,
        source: 'seed',
      },
      starterEls[0],
      starterEls[1],
    )
    assert.equal(
      curatedFirst.resonanceDelta,
      RESONANCE_RULES.DISCOVERY_NEW_DELTA + RESONANCE_RULES.DISCOVERY_FIRST_BONUS_DELTA,
    )
  })

  it('handles mode_combo physics events with streak thresholds and 1500ms cooldown', () => {
    const engine = createProgressionEngine({ seed })

    const streak1 = engine.recordPhysicsEvent({ type: 'mode_combo', streak: 1 }, 1000)
    assert.equal(streak1.resonanceDelta, 0)
    assert.equal(streak1.completedQuest, null)

    const streak2 = engine.recordPhysicsEvent({ type: 'mode_combo', streak: 2 }, 1000)
    assert.equal(streak2.resonanceDelta, RESONANCE_RULES.MODE_COMBO_DELTA)
    assert.equal(streak2.snapshot.resonance, 3)

    const spam = engine.recordPhysicsEvent({ type: 'mode_combo', streak: 3 }, 2000)
    assert.equal(spam.resonanceDelta, 0)

    const streak3 = engine.recordPhysicsEvent({ type: 'mode_combo', streak: 3 }, 2500)
    assert.equal(streak3.resonanceDelta, RESONANCE_RULES.MODE_COMBO_STREAK3_DELTA)
    assert.equal(streak3.snapshot.resonance, 8)

    const streak4 = engine.recordPhysicsEvent({ type: 'mode_combo', streak: 4 }, 4100)
    assert.equal(streak4.resonanceDelta, RESONANCE_RULES.MODE_COMBO_STREAK3_DELTA)
    assert.equal(streak4.snapshot.resonance, 13)
  })

  it('tracks onboarding 4/4 automatically and hydrates safely from legacy v3 saves', () => {
    const engine = createProgressionEngine({ seed })
    const s0 = engine.getState()
    assert.deepEqual(s0.onboarding, {
      gentle: false,
      impact: false,
      centrifuge: false,
      shake: false,
    })

    engine.recordDiscovery(
      {
        key: 'earth+water:gentle',
        element: nonStarters[0],
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'seed',
      },
      starterEls[0],
      starterEls[1],
    )
    assert.equal(engine.getState().onboarding.gentle, true)
    assert.equal(engine.getState().onboarding.impact, false)

    engine.recordDiscovery(
      {
        key: 'air+fire:impact',
        element: nonStarters[1],
        condition: 'impact',
        is_first_discovery: false,
        cached: true,
        source: 'seed',
      },
      starterEls[1],
      starterEls[2],
    )
    assert.equal(engine.getState().onboarding.impact, true)

    engine.recordPhysicsEvent(
      {
        type: 'centrifuge_merged',
        aId: starterEls[0].id,
        bId: starterEls[1].id,
        resultElementId: nonStarters[2].id,
      },
      1000,
    )
    assert.equal(engine.getState().onboarding.centrifuge, true)

    // Shake on cooldown still marks onboarding.shake
    engine.recordPhysicsEvent({ type: 'overheat_shake' }, 1500)
    assert.equal(engine.getState().onboarding.shake, true)

    const engine2 = createProgressionEngine({ seed })
    const afterManual = engine2.completeOnboardingStep('shake')
    assert.equal(afterManual.onboarding.shake, true)
    assert.equal(afterManual.onboarding.gentle, false)

    // Legacy v3 save with completedOrderIds -> all 4 onboarding flags true
    const legacyWithOrder = createProgressionEngine({
      seed,
      savedJson: JSON.stringify({
        version: 3,
        completedOrderIds: ['ord_01_monday'],
        currentOrderIndex: 1,
        collapsedOnce: false,
      }),
    })
    assert.deepEqual(legacyWithOrder.getState().onboarding, {
      gentle: true,
      impact: true,
      centrifuge: true,
      shake: true,
    })
    assert.equal(legacyWithOrder.getState().currentOrderId, QUANTUM_ORDERS[1].id)

    // Legacy v3 save with collapsedOnce -> all 4 onboarding flags true
    const legacyCollapsed = createProgressionEngine({
      seed,
      savedJson: JSON.stringify({
        version: 3,
        completedOrderIds: [],
        collapsedOnce: true,
      }),
    })
    assert.deepEqual(legacyCollapsed.getState().onboarding, {
      gentle: true,
      impact: true,
      centrifuge: true,
      shake: true,
    })

    // Legacy v3 save with no orders & no collapse -> all 4 false
    const legacyFresh = createProgressionEngine({
      seed,
      savedJson: JSON.stringify({
        version: 3,
        resonance: 12,
        completedOrderIds: [],
        collapsedOnce: false,
      }),
    })
    assert.deepEqual(legacyFresh.getState().onboarding, {
      gentle: false,
      impact: false,
      centrifuge: false,
      shake: false,
    })
  })

  it('enforces 3-lamp Judge patience, -5%/-10% penalties, alternating Idiot Sandwich/Clown scenarios, and non-repeating order rotation', () => {
    const engine = createProgressionEngine({ seed })
    const crafted = makeElement({ id: 'mud', name: 'Грязь', code: 'Md', behavior: 'time_slow' })

    // Seed resonance to 40 using valid submission first, then test 3 strikes on next order
    const initOrderId = engine.getState().currentOrderId
    assert.equal(initOrderId, QUANTUM_ORDERS[0].id)

    const valid1 = engine.applyOrderAttempt(initOrderId, crafted, {
      score: 90,
      verdict: 'Отлично!',
      reaction_tag: 'genius',
      resonance_bonus: 26,
      source: 'local_offline',
    })
    assert.equal(valid1.accepted, true)
    assert.equal(valid1.isStrike, false)
    assert.equal(valid1.orderAdvanced, true)
    assert.equal(valid1.patienceRemaining, 3)
    assert.equal(valid1.resonanceDelta, 26)
    assert.equal(valid1.penaltyPercent, 0)
    assert.equal(valid1.triggeredPenalty, null)
    assert.equal(valid1.snapshot.currentOrderIndex, 1)
    assert.equal(valid1.snapshot.currentOrderId, QUANTUM_ORDERS[1].id)
    assert.deepEqual(valid1.snapshot.recentJudgeVerdicts, ['Отлично!'])

    // 3 raw starter strikes on Order #2 -> patience 3 -> 2 (-5%) -> 1 (-5%) -> 0 (-10%, idiot_sandwich)
    const order2Id = valid1.snapshot.currentOrderId
    const strike1 = engine.applyOrderAttempt(order2Id, starterEls[0], {
      score: 22,
      verdict: 'Сырой стартер #1',
      reaction_tag: 'fail',
      resonance_bonus: 12,
      source: 'local_offline',
    })
    assert.equal(strike1.accepted, false)
    assert.equal(strike1.isStrike, true)
    assert.equal(strike1.isRawStarter, true)
    assert.equal(strike1.orderAdvanced, false)
    assert.equal(strike1.patienceRemaining, 2)
    assert.equal(strike1.resonanceDelta, -5)
    assert.equal(strike1.penaltyPercent, 5)
    assert.equal(strike1.triggeredPenalty, null)
    assert.equal(strike1.snapshot.resonance, 21)
    assert.equal(strike1.snapshot.currentOrderId, order2Id)

    const strike2 = engine.applyOrderAttempt(order2Id, starterEls[1], {
      score: 24,
      verdict: 'Сырой стартер #2',
      reaction_tag: 'fail',
      resonance_bonus: 12,
      source: 'local_offline',
    })
    assert.equal(strike2.patienceRemaining, 1)
    assert.equal(strike2.resonanceDelta, -5)
    assert.equal(strike2.penaltyPercent, 5)
    assert.equal(strike2.triggeredPenalty, null)
    assert.equal(strike2.snapshot.resonance, 16)

    const strike3 = engine.applyOrderAttempt(order2Id, starterEls[2], {
      score: 20,
      verdict: 'Сырой стартер #3',
      reaction_tag: 'fail',
      resonance_bonus: 12,
      source: 'local_offline',
    })
    assert.equal(strike3.patienceRemaining, 0)
    assert.equal(strike3.resonanceDelta, -10)
    assert.equal(strike3.penaltyPercent, 10)
    assert.equal(strike3.triggeredPenalty?.id, 'idiot_sandwich')
    assert.equal(strike3.snapshot.activePenaltyId, 'idiot_sandwich')
    assert.equal(strike3.snapshot.penaltyCount, 1)
    assert.equal(strike3.snapshot.resonance, 6)

    const afterPenalty1 = engine.completePenaltyScenario()
    assert.equal(afterPenalty1.activePenaltyId, null)
    assert.equal(afterPenalty1.orderPatience, 3)
    assert.deepEqual(afterPenalty1.orderSubmittedIds, [])
    assert.equal(afterPenalty1.currentOrderId, order2Id)

    // Verify resonance clamps >= 0 and 2nd penalty alternates to flask_duty_clown
    engine.applyOrderAttempt(order2Id, starterEls[0], {
      score: 20,
      verdict: 'Удар 1',
      reaction_tag: 'fail',
      resonance_bonus: 10,
    })
    assert.equal(engine.getState().resonance, 1)
    const clampedStrike = engine.applyOrderAttempt(order2Id, starterEls[1], {
      score: 20,
      verdict: 'Удар 2',
      reaction_tag: 'fail',
      resonance_bonus: 10,
    })
    assert.equal(clampedStrike.snapshot.resonance, 0)
    assert.equal(clampedStrike.resonanceDelta, -1)

    const clownStrike = engine.applyOrderAttempt(order2Id, starterEls[2], {
      score: 20,
      verdict: 'Удар 3',
      reaction_tag: 'fail',
      resonance_bonus: 10,
    })
    assert.equal(clownStrike.triggeredPenalty?.id, 'flask_duty_clown')
    assert.equal(clownStrike.snapshot.activePenaltyId, 'flask_duty_clown')
    assert.equal(clownStrike.snapshot.penaltyCount, 2)
    assert.equal(clownStrike.snapshot.resonance, 0)
    engine.completePenaltyScenario()

    // Duplicate detection when orderSubmittedIds already contains element.id
    const dupEngine = createProgressionEngine({
      seed,
      savedJson: JSON.stringify({
        resonance: 20,
        orderSubmittedIds: ['mud'],
        orderPatience: 3,
      }),
    })
    const dupRes = dupEngine.applyOrderAttempt(QUANTUM_ORDERS[0].id, crafted, {
      score: 18,
      verdict: 'Дубль!',
      reaction_tag: 'fail',
      resonance_bonus: 10,
    })
    assert.equal(dupRes.accepted, false)
    assert.equal(dupRes.isStrike, true)
    assert.equal(dupRes.isRawStarter, false)
    assert.equal(dupRes.isDuplicate, true)
    assert.equal(dupRes.isFail, true)
    assert.equal(dupRes.patienceRemaining, 2)
    assert.equal(dupRes.resonanceDelta, -5)

    // Crafted non-starter, non-duplicate element judged as 'fail' (score < 39) is a strike (-5%, keeps order)
    const failEngine = createProgressionEngine({
      seed,
      savedJson: JSON.stringify({
        resonance: 30,
        orderPatience: 3,
        orderSubmittedIds: [],
      }),
    })
    const failOrderId = failEngine.getState().currentOrderId
    const failRes = failEngine.applyOrderAttempt(failOrderId, crafted, {
      score: 12,
      verdict: 'Антиматерия в шкафу — пересдача!',
      reaction_tag: 'fail',
      resonance_bonus: 7,
    })
    assert.equal(failRes.accepted, false)
    assert.equal(failRes.isStrike, true)
    assert.equal(failRes.isRawStarter, false)
    assert.equal(failRes.isDuplicate, false)
    assert.equal(failRes.isFail, true)
    assert.equal(failRes.orderAdvanced, false)
    assert.equal(failRes.patienceRemaining, 2)
    assert.equal(failRes.resonanceDelta, -5)
    assert.equal(failRes.penaltyPercent, 5)
    assert.equal(failRes.snapshot.resonance, 25)
    assert.equal(failRes.snapshot.currentOrderId, failOrderId)

    // recentJudgeVerdicts capped at 5 & skipCurrentOrder resets patience + rotates without repeat
    const verEngine = createProgressionEngine({ seed })
    let lastOrderId = verEngine.getState().currentOrderId
    for (let i = 1; i <= 8; i += 1) {
      const res = verEngine.applyOrderAttempt(lastOrderId, crafted, {
        score: 80,
        verdict: `Вердикт #${i}`,
        reaction_tag: 'chaos',
        resonance_bonus: 6,
      })
      assert.notEqual(res.snapshot.currentOrderId, lastOrderId)
      lastOrderId = res.snapshot.currentOrderId
    }
    assert.deepEqual(verEngine.getState().recentJudgeVerdicts, [
      'Вердикт #4',
      'Вердикт #5',
      'Вердикт #6',
      'Вердикт #7',
      'Вердикт #8',
    ])

    // Strike once, then skipCurrentOrder resets patience to 3 & advances non-repeatingly
    verEngine.applyOrderAttempt(lastOrderId, starterEls[0], {
      score: 20,
      verdict: 'Стартер',
      reaction_tag: 'fail',
      resonance_bonus: 10,
    })
    assert.equal(verEngine.getState().orderPatience, 2)
    const afterSkip = verEngine.skipCurrentOrder()
    assert.equal(afterSkip.orderPatience, 3)
    assert.deepEqual(afterSkip.orderSubmittedIds, [])
    assert.notEqual(afterSkip.currentOrderId, lastOrderId)

    // Full V6 round-trip serialization preserves onboarding, patience, activePenaltyId, penaltyCount, recentOrderIds, recentJudgeVerdicts
    const roundTripEngine = createProgressionEngine({ seed })
    roundTripEngine.completeOnboardingStep('gentle')
    roundTripEngine.completeOnboardingStep('impact')
    roundTripEngine.applyOrderAttempt(QUANTUM_ORDERS[0].id, crafted, {
      score: 90,
      verdict: 'Супер!',
      reaction_tag: 'genius',
      resonance_bonus: 25,
    })
    const rtOrder2 = roundTripEngine.getState().currentOrderId
    roundTripEngine.applyOrderAttempt(rtOrder2, starterEls[0], {
      score: 20,
      verdict: 'Роаст 1',
      reaction_tag: 'fail',
      resonance_bonus: 10,
    })
    roundTripEngine.applyOrderAttempt(rtOrder2, starterEls[1], {
      score: 20,
      verdict: 'Роаст 2',
      reaction_tag: 'fail',
      resonance_bonus: 10,
    })
    roundTripEngine.applyOrderAttempt(rtOrder2, starterEls[2], {
      score: 20,
      verdict: 'Роаст 3',
      reaction_tag: 'fail',
      resonance_bonus: 10,
    })
    const savedV6 = roundTripEngine.serialize()
    const restoredV6 = createProgressionEngine({ seed, savedJson: savedV6 })
    assert.deepEqual(restoredV6.getState(), roundTripEngine.getState())
    assert.equal(restoredV6.getState().activePenaltyId, 'idiot_sandwich')
    assert.equal(restoredV6.getState().orderPatience, 0)
    assert.equal(restoredV6.getState().penaltyCount, 1)
  })
})
