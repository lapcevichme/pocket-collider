import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { RESONANCE_RULES } from '../../app/src/domain/constants.ts'
import { generateLocalFallback } from '../../app/src/domain/fallback.ts'
import { createProgressionEngine } from '../../app/src/domain/progression.ts'
import type { SynthesisResult } from '../../app/src/domain/types.ts'
import { loadSeedGraph, makeElement } from './_helpers.ts'

describe('ProgressionEngine', () => {
  const seed = loadSeedGraph()

  it('initializes with 4 starters, 4 incomplete quests, and 0 resonance', () => {
    const engine = createProgressionEngine({ seed })
    const state = engine.getState()

    assert.deepEqual(state.discoveredOrder, ['hydrogen', 'carbon', 'fire', 'water'])
    assert.equal(Object.keys(state.discoveredElements).length, 4)
    assert.equal(state.resonance, 0)
    assert.equal(state.collapsedOnce, false)
    assert.equal(state.sandboxMode, false)
    assert.equal(state.quests.length, 4)
    assert.ok(state.quests.every((q) => !q.completed))
    assert.deepEqual(state.unlockedArtifacts, [])
  })

  it('completes all 4 quests and reaches 100% smoothly with 5-6 discoveries', () => {
    const engine = createProgressionEngine({ seed })
    let t = 1000

    // Below threshold duration should NOT complete q1/q2
    const shortOrbit = engine.recordPhysicsEvent(
      { type: 'orbit_sustained', orbitElementId: 'electron', anchorElementId: 'gravity_core', durationSec: 1.5 },
      t,
    )
    assert.equal(shortOrbit.completedQuest, null)

    const shortSlow = engine.recordPhysicsEvent(
      { type: 'unstable_slowed', unstableElementId: 'lava', slowElementId: 'chrono_crystal', durationSec: 0.5 },
      t + 100,
    )
    assert.equal(shortSlow.completedQuest, null)

    // Complete q1..q4
    t += 1000
    const q1 = engine.recordPhysicsEvent(
      { type: 'orbit_sustained', orbitElementId: 'electron', anchorElementId: 'gravity_core', durationSec: 2.2 },
      t,
    )
    assert.equal(q1.completedQuest?.id, 'q1')
    assert.equal(q1.resonanceDelta, 12)

    t += 1000
    const q2 = engine.recordPhysicsEvent(
      { type: 'unstable_slowed', unstableElementId: 'lava', slowElementId: 'chrono_crystal', durationSec: 1.1 },
      t,
    )
    assert.equal(q2.completedQuest?.id, 'q2')
    assert.equal(q2.resonanceDelta, 12)

    t += 1000
    const q3 = engine.recordPhysicsEvent(
      { type: 'chain_impact', sparkElementId: 'plasma', resultElementId: 'lightning' },
      t,
    )
    assert.equal(q3.completedQuest?.id, 'q3')
    assert.equal(q3.resonanceDelta, 15)

    t += 1000
    const q4 = engine.recordPhysicsEvent(
      { type: 'centrifuge_merged', aId: 'water', bId: 'carbon', resultElementId: 'magnet' },
      t,
    )
    assert.equal(q4.completedQuest?.id, 'q4')
    assert.equal(q4.resonanceDelta, 12)

    assert.equal(engine.getState().resonance, 51)
    assert.equal(q4.readyForCollapse, false)

    // 5 new discoveries (+10 each) bring 51 -> 100 (clamped)
    const newIds = ['steam', 'graphite', 'diamond', 'lava', 'plasma']
    let lastUpdate = q4
    for (const id of newIds) {
      const el = seed.elements[id]
      const synth: SynthesisResult = {
        key: `test+${id}:gentle`,
        element: el,
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'seed',
      }
      lastUpdate = engine.recordDiscovery(synth, seed.elements.water, seed.elements.fire)
      assert.equal(lastUpdate.isNewElement, true)
    }

    assert.equal(lastUpdate.snapshot.resonance, 100)
    assert.equal(lastUpdate.readyForCollapse, true)

    // Repeat discovery adds +2 (clamped at 100) and isNewElement === false
    const repeat = engine.recordDiscovery(
      {
        key: 'вода+огонь:gentle',
        element: seed.elements.steam,
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'seed',
      },
      seed.elements.water,
      seed.elements.fire,
    )
    assert.equal(repeat.isNewElement, false)
    assert.equal(repeat.snapshot.resonance, 100)
  })

  it('enforces anti-spam cooldowns via explicit nowMs', () => {
    const engine = createProgressionEngine({ seed })

    // chain_reaction requires affectedCount >= 2 and 3000ms cooldown
    const tooSmall = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 1 }, 1000)
    assert.equal(tooSmall.resonanceDelta, 0)

    const cr1 = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 2 }, 1000)
    assert.equal(cr1.resonanceDelta, 5)

    const crSpam = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 3 }, 2500)
    assert.equal(crSpam.resonanceDelta, 0)

    const crAfter = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 2 }, 4000)
    assert.equal(crAfter.resonanceDelta, 5)

    // overheat_shake requires 4000ms cooldown
    const sh1 = engine.recordPhysicsEvent({ type: 'overheat_shake' }, 10000)
    assert.equal(sh1.resonanceDelta, 3)

    const shSpam = engine.recordPhysicsEvent({ type: 'overheat_shake' }, 13500)
    assert.equal(shSpam.resonanceDelta, 0)

    const shAfter = engine.recordPhysicsEvent({ type: 'overheat_shake' }, 14000)
    assert.equal(shAfter.resonanceDelta, 3)
  })

  it('triggerCollapse selects dominant behavior artifact, generates shareText, and resets resonance', () => {
    const engine = createProgressionEngine({ seed })
    engine.recordPhysicsEvent(
      { type: 'orbit_sustained', orbitElementId: 'electron', anchorElementId: 'gravity_core', durationSec: 2.5 },
      1000,
    )

    const collapse = engine.triggerCollapse([
      seed.elements.electron,
      seed.elements.satellite,
      seed.elements.water,
    ])

    assert.equal(collapse.artifact.dominant_behavior, 'orbit')
    assert.equal(collapse.snapshot.collapsedOnce, true)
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
    const customElem = makeElement({ id: 'steam', name: 'Пар', code: 'St' })
    engine.recordDiscovery(
      {
        key: 'вода+огонь:gentle',
        element: seed.elements.steam ?? customElem,
        condition: 'gentle',
        is_first_discovery: true,
        cached: false,
        source: 'seed',
      },
      seed.elements.water,
      seed.elements.fire,
    )
    engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 2 }, 1000)
    engine.resetFlaskOnly()

    const state = engine.getState()
    assert.ok('steam' in state.discoveredElements)
    assert.equal(state.formulas.length, 1)

    // Cooldown was cleared by resetFlaskOnly, so immediate event at t=1100 awards resonance again
    const afterReset = engine.recordPhysicsEvent({ type: 'chain_reaction', affectedCount: 2 }, 1100)
    assert.equal(afterReset.resonanceDelta, 5)
  })

  it('serializes and hydrates cleanly, and recovers gracefully from corrupt JSON', () => {
    const engine = createProgressionEngine({ seed })
    engine.recordPhysicsEvent({ type: 'chain_impact', sparkElementId: 'plasma', resultElementId: 'lightning' }, 500)
    engine.recordDiscovery(
      {
        key: 'вода+огонь:gentle',
        element: seed.elements.steam,
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'seed',
      },
      seed.elements.water,
      seed.elements.fire,
    )

    const saved = engine.serialize()
    const restored = createProgressionEngine({ seed, savedJson: saved })
    assert.deepEqual(restored.getState(), engine.getState())

    // Corrupt JSON cases
    for (const bad of ['{not valid json', 'null', '123', '{"resonance": 9999, "quests": "broken"}']) {
      const safe = createProgressionEngine({ seed, savedJson: bad })
      const st = safe.getState()
      assert.ok(st.resonance >= 0 && st.resonance <= 100)
      assert.equal(st.quests.length, 4)
      assert.ok(seed.starters.every((id) => id in st.discoveredElements))
    }
  })

  it('awards reduced resonance deltas for local_fallback discoveries (new and repeat)', () => {
    const engine = createProgressionEngine({ seed })
    const fallbackEl = generateLocalFallback(seed.elements.steam, seed.elements.protostar, 'gentle')

    const firstFallback = engine.recordDiscovery(
      {
        key: 'пар+протозвезда:gentle',
        element: fallbackEl,
        condition: 'gentle',
        is_first_discovery: true,
        cached: false,
        source: 'local_fallback',
      },
      seed.elements.steam,
      seed.elements.protostar,
    )
    assert.equal(firstFallback.isNewElement, true)
    assert.equal(firstFallback.resonanceDelta, RESONANCE_RULES.DISCOVERY_FALLBACK_DELTA)
    assert.equal(firstFallback.snapshot.resonance, 2)

    const repeatFallback = engine.recordDiscovery(
      {
        key: 'пар+протозвезда:gentle',
        element: fallbackEl,
        condition: 'gentle',
        is_first_discovery: false,
        cached: true,
        source: 'local_fallback',
      },
      seed.elements.steam,
      seed.elements.protostar,
    )
    assert.equal(repeatFallback.isNewElement, false)
    assert.equal(repeatFallback.resonanceDelta, RESONANCE_RULES.DISCOVERY_FALLBACK_REPEAT_DELTA)
    assert.equal(repeatFallback.snapshot.resonance, 3)

    // Curated seed discovery still awards full +10 (+5 first bonus)
    const curatedFirst = engine.recordDiscovery(
      {
        key: 'вода+огонь:gentle',
        element: seed.elements.steam,
        condition: 'gentle',
        is_first_discovery: true,
        cached: false,
        source: 'seed',
      },
      seed.elements.water,
      seed.elements.fire,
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

    // Within 1500ms cooldown -> blocked
    const spam = engine.recordPhysicsEvent({ type: 'mode_combo', streak: 3 }, 2000)
    assert.equal(spam.resonanceDelta, 0)

    // After 1500ms cooldown -> streak >= 3 awards MODE_COMBO_STREAK3_DELTA (5)
    const streak3 = engine.recordPhysicsEvent({ type: 'mode_combo', streak: 3 }, 2500)
    assert.equal(streak3.resonanceDelta, RESONANCE_RULES.MODE_COMBO_STREAK3_DELTA)
    assert.equal(streak3.snapshot.resonance, 8)

    // Higher streak (e.g. 4) also uses MODE_COMBO_STREAK3_DELTA after cooldown
    const streak4 = engine.recordPhysicsEvent({ type: 'mode_combo', streak: 4 }, 4100)
    assert.equal(streak4.resonanceDelta, RESONANCE_RULES.MODE_COMBO_STREAK3_DELTA)
    assert.equal(streak4.snapshot.resonance, 13)
  })
})
