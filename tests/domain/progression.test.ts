import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { RESONANCE_RULES } from '../../app/src/domain/constants.ts'
import { generateLocalFallback } from '../../app/src/domain/fallback.ts'
import { createProgressionEngine } from '../../app/src/domain/progression.ts'
import type { SynthesisResult } from '../../app/src/domain/types.ts'
import { loadSeedGraph, makeElement } from './_helpers.ts'

describe('ProgressionEngine', () => {
  const seed = loadSeedGraph()
  const starterEls = seed.starters.map((id) => seed.elements[id])
  const starterIdSet = new Set(seed.starters)
  const nonStarters = Object.values(seed.elements).filter((el) => !starterIdSet.has(el.id))

  it('initializes with 4 starters, 4 incomplete quests, 0 resonance, and V3 defaults', () => {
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
    assert.equal(state.bestJudgeScore, 0)
    assert.equal(state.collapseCycle, 1)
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
})
