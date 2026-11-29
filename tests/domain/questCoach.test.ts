import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  BEHAVIOR_META,
  REACTOR_FEED,
  RESONANCE_RULES,
  createProgressionEngine,
  generateLocalFallback,
  getCuratedDiscoveryStats,
  getOnboardingGoal,
  getQuestCoachStep,
  getStarterTripletMatrix,
  isFallbackElement,
} from '../../app/src/domain/index.ts'
import type { ElementBehavior, ElementDef } from '../../app/src/domain/types.ts'
import { loadSeedGraph } from './_helpers.ts'

function recordSeedDiscovery(
  engine: ReturnType<typeof createProgressionEngine>,
  resultEl: ElementDef,
  a: ElementDef,
  b: ElementDef,
  condition: 'gentle' | 'impact' | 'centrifuge',
): void {
  engine.recordDiscovery(
    {
      key: `${a.id}+${b.id}:${condition}`,
      element: resultEl,
      condition,
      is_first_discovery: false,
      cached: true,
      source: 'seed',
    },
    a,
    b,
  )
}

function findSeedElementByBehavior(
  elements: Record<string, ElementDef>,
  behavior: ElementBehavior,
): ElementDef {
  const found = Object.values(elements).find((el) => el.behavior === behavior)
  assert.ok(found, `Expected at least one element with behavior=${behavior} in seed`)
  return found
}

describe('questCoach & domain v2 helpers', () => {
  const seed = loadSeedGraph()
  const starterEls = seed.starters.map((id) => seed.elements[id])
  const starterIdSet = new Set(seed.starters)
  const nonStarters = Object.values(seed.elements).filter((el) => !starterIdSet.has(el.id))

  it('exposes complete BEHAVIOR_META for all 7 behaviors and REACTOR_FEED / RESONANCE_RULES constants', () => {
    const behaviors: ElementBehavior[] = [
      'neutral',
      'gravity_well',
      'repel',
      'orbit',
      'unstable',
      'chain_spark',
      'time_slow',
    ]
    for (const b of behaviors) {
      const meta = BEHAVIOR_META[b]
      assert.ok(meta, `Missing BEHAVIOR_META for ${b}`)
      assert.ok(meta.icon.length > 0)
      assert.ok(meta.labelRu.length > 0)
      assert.ok(meta.shortHintRu.length > 0)
      assert.match(meta.accentColor, /^#[0-9A-Fa-f]{6}$/)
    }

    assert.equal(REACTOR_FEED.MAX_CHARGES, 4)
    assert.equal(REACTOR_FEED.RECHARGE_MS, 1600)
    assert.equal(REACTOR_FEED.SYNTHESIS_REFUND, 1)
    assert.equal(REACTOR_FEED.VENT_REFUND, 1)
    assert.equal(REACTOR_FEED.MODE_COMBO_WINDOW_MS, 12000)

    assert.equal(RESONANCE_RULES.DISCOVERY_FALLBACK_DELTA, 2)
    assert.equal(RESONANCE_RULES.DISCOVERY_FALLBACK_REPEAT_DELTA, 1)
    assert.equal(RESONANCE_RULES.MODE_COMBO_DELTA, 3)
    assert.equal(RESONANCE_RULES.MODE_COMBO_STREAK3_DELTA, 5)
    assert.equal(RESONANCE_RULES.MODE_COMBO_COOLDOWN_MS, 1500)
  })

  it('detects fallback isotopes via isFallbackElement', () => {
    assert.equal(isFallbackElement(starterEls[0]), false)
    assert.equal(isFallbackElement(nonStarters[0]), false)
    const fb = generateLocalFallback(nonStarters[0], nonStarters[1], 'gentle')
    assert.equal(isFallbackElement(fb), true)
    assert.equal(isFallbackElement({ id: 'fb_custom' }), true)
    assert.equal(isFallbackElement({ id: 'not_fb_custom' }), false)
  })

  it('guides q1 through steps 1/3 -> 2/3 -> 3/3 -> live -> completed', () => {
    const engine = createProgressionEngine({ seed })
    const wellEl = findSeedElementByBehavior(seed.elements, 'gravity_well')
    const orbitEl = findSeedElementByBehavior(seed.elements, 'orbit')

    const s1 = getQuestCoachStep('q1', seed, engine.getState(), starterEls)
    assert.equal(s1.questId, 'q1')
    assert.equal(s1.stepLabel, 'Шаг 1/3')
    assert.equal(s1.progressRatio, 0.1)
    assert.equal(s1.isCompleted, false)
    assert.ok(s1.recipeHint.length > 0)

    recordSeedDiscovery(engine, wellEl, starterEls[0], starterEls[0], 'centrifuge')
    const s2 = getQuestCoachStep('q1', seed, engine.getState(), starterEls)
    assert.equal(s2.stepLabel, 'Шаг 2/3')
    assert.equal(s2.progressRatio, 0.35)
    assert.ok(s2.recipeHint.length > 0)

    recordSeedDiscovery(engine, orbitEl, starterEls[0], starterEls[1], 'gentle')
    const s3 = getQuestCoachStep('q1', seed, engine.getState(), [wellEl])
    assert.equal(s3.stepLabel, 'Шаг 3/3')
    assert.equal(s3.progressRatio, 0.65)
    assert.ok(s3.hintText.includes(wellEl.name))
    assert.ok(s3.hintText.includes(orbitEl.name))

    const sActiveIdle = getQuestCoachStep(
      'q1',
      seed,
      engine.getState(),
      [wellEl, orbitEl],
      { orbitSec: 0.02 },
    )
    assert.equal(sActiveIdle.stepLabel, 'На орбиту!')
    assert.ok(sActiveIdle.hintText.includes(orbitEl.name))
    assert.ok(sActiveIdle.hintText.includes(wellEl.name))
    assert.ok(Math.abs(sActiveIdle.progressRatio - 0.703) < 0.001)

    const sActiveTick = getQuestCoachStep(
      'q1',
      seed,
      engine.getState(),
      [wellEl, orbitEl],
      { orbitSec: 1.2 },
    )
    assert.equal(sActiveTick.stepLabel, '1.2/2.0с')
    assert.equal(sActiveTick.hintText, 'Орбита фиксируется: 1.2 / 2.0 с!')
    assert.ok(Math.abs(sActiveTick.progressRatio - 0.88) < 0.001)

    engine.recordPhysicsEvent(
      { type: 'orbit_sustained', orbitElementId: orbitEl.id, anchorElementId: wellEl.id, durationSec: 2.1 },
      1000,
    )
    const sDone = getQuestCoachStep('q1', seed, engine.getState(), [])
    assert.equal(sDone.isCompleted, true)
    assert.equal(sDone.stepLabel, 'Готово')
    assert.equal(sDone.hintText, 'Квест выполнен!')
    assert.equal(sDone.recipeHint, '')
    assert.equal(sDone.progressRatio, 1)
  })

  it('guides q2 through steps 1/3 -> 2/3 -> 3/3 -> live -> completed', () => {
    const engine = createProgressionEngine({ seed })
    const slowEl = findSeedElementByBehavior(seed.elements, 'time_slow')
    const unstableEl = findSeedElementByBehavior(seed.elements, 'unstable')

    const s1 = getQuestCoachStep('q2', seed, engine.getState(), [])
    assert.equal(s1.stepLabel, 'Шаг 1/3')
    assert.equal(s1.progressRatio, 0.1)
    assert.ok(s1.recipeHint.length > 0)

    recordSeedDiscovery(engine, slowEl, starterEls[0], starterEls[0], 'centrifuge')
    const s2 = getQuestCoachStep('q2', seed, engine.getState(), [])
    assert.equal(s2.stepLabel, 'Шаг 2/3')
    assert.equal(s2.progressRatio, 0.35)
    assert.ok(s2.recipeHint.length > 0)

    recordSeedDiscovery(engine, unstableEl, starterEls[1], starterEls[2], 'gentle')
    const s3 = getQuestCoachStep('q2', seed, engine.getState(), [slowEl])
    assert.equal(s3.stepLabel, 'Шаг 3/3')
    assert.equal(s3.progressRatio, 0.65)
    assert.ok(s3.hintText.includes(slowEl.name))
    assert.ok(s3.hintText.includes(unstableEl.name))

    const sActive0 = getQuestCoachStep(
      'q2',
      seed,
      engine.getState(),
      [slowEl, unstableEl],
      { slowSec: 0 },
    )
    assert.equal(sActive0.stepLabel, 'В купол!')
    assert.equal(sActive0.progressRatio, 0.7)

    const sActiveHalf = getQuestCoachStep(
      'q2',
      seed,
      engine.getState(),
      [slowEl, unstableEl],
      { slowSec: 0.6 },
    )
    assert.equal(sActiveHalf.stepLabel, '0.6/1.0с')
    assert.equal(sActiveHalf.hintText, `Затащи ${unstableEl.name} внутрь фиолетового купола: 0.6 / 1.0 с`)
    assert.ok(Math.abs(sActiveHalf.progressRatio - 0.88) < 0.001)

    engine.recordPhysicsEvent(
      { type: 'unstable_slowed', unstableElementId: unstableEl.id, slowElementId: slowEl.id, durationSec: 1.0 },
      2000,
    )
    const sDone = getQuestCoachStep('q2', seed, engine.getState(), [])
    assert.equal(sDone.isCompleted, true)
    assert.equal(sDone.stepLabel, 'Готово')
  })

  it('guides q3 and q4 through steps and completion', () => {
    const engine = createProgressionEngine({ seed })
    const sparkEl = findSeedElementByBehavior(seed.elements, 'chain_spark')

    const q3s1 = getQuestCoachStep('q3', seed, engine.getState(), [])
    assert.equal(q3s1.stepLabel, 'Шаг 1/2')
    assert.equal(q3s1.progressRatio, 0.15)
    assert.ok(q3s1.recipeHint.length > 0)

    recordSeedDiscovery(engine, sparkEl, starterEls[0], starterEls[1], 'impact')
    const q3s2 = getQuestCoachStep(
      'q3',
      seed,
      engine.getState(),
      [sparkEl, starterEls[0]],
    )
    assert.equal(q3s2.stepLabel, 'Шаг 2/2')
    assert.equal(q3s2.progressRatio, 0.5)
    assert.ok(q3s2.hintText.includes(sparkEl.name))

    const q3Idle = getQuestCoachStep(
      'q3',
      seed,
      engine.getState(),
      [sparkEl, starterEls[0], starterEls[1]],
      { sparkActive: false },
    )
    assert.equal(q3Idle.progressRatio, 0.7)
    assert.ok(q3Idle.hintText.includes(`Коснись ${sparkEl.name} о соседний шар`))

    const q3Armed = getQuestCoachStep(
      'q3',
      seed,
      engine.getState(),
      [sparkEl, starterEls[0], starterEls[1]],
      { sparkActive: true },
    )
    assert.equal(q3Armed.progressRatio, 0.85)
    assert.equal(q3Armed.hintText, 'Шар заряжен (⚡)! Быстро брось его в соседа для удара!')

    const q4Pending = getQuestCoachStep('q4', seed, engine.getState(), [])
    assert.equal(q4Pending.stepLabel, 'Вихрь')
    assert.equal(q4Pending.progressRatio, 0.2)
    assert.equal(q4Pending.isCompleted, false)

    engine.recordPhysicsEvent(
      { type: 'centrifuge_merged', aId: starterEls[0].id, bId: starterEls[0].id, resultElementId: nonStarters[0].id },
      3000,
    )
    const q4Done = getQuestCoachStep('q4', seed, engine.getState(), [])
    assert.equal(q4Done.isCompleted, true)
    assert.equal(q4Done.stepLabel, 'Готово')
  })

  it('builds and prioritizes the 10-pair starter triplet matrix dynamically from seed.starters', () => {
    const engine = createProgressionEngine({ seed })
    const [s0, s1, s2, s3] = starterEls

    // Complete 3/3 on s1+s1, 2/3 on s2+s3 (swapped inputs test), 1/3 on s0+s0
    recordSeedDiscovery(engine, nonStarters[0], s1, s1, 'gentle')
    recordSeedDiscovery(engine, nonStarters[1], s1, s1, 'impact')
    recordSeedDiscovery(engine, nonStarters[2], s1, s1, 'centrifuge')

    recordSeedDiscovery(engine, nonStarters[3], s3, s2, 'gentle')
    recordSeedDiscovery(engine, nonStarters[4], s3, s2, 'impact')

    recordSeedDiscovery(engine, nonStarters[5], s0, s0, 'centrifuge')

    const matrix = getStarterTripletMatrix(seed, engine.getState())
    assert.equal(matrix.length, 10)

    // First 2 rows must be the 1-2 discovered mode rows (s0+s0, s2+s3)
    const partialKeys = matrix.slice(0, 2).map((r) => `${r.aId}+${r.bId}`)
    assert.deepEqual(partialKeys, [`${s0.id}+${s0.id}`, `${s2.id}+${s3.id}`])
    assert.equal(matrix[0].gentleName, null)
    assert.equal(matrix[0].impactName, null)
    assert.equal(matrix[0].centrifugeName, nonStarters[5].name)

    assert.equal(matrix[1].gentleName, nonStarters[3].name)
    assert.equal(matrix[1].impactName, nonStarters[4].name)
    assert.equal(matrix[1].centrifugeName, null)

    // Next 7 rows must have 0 discovered modes
    for (const row of matrix.slice(2, 9)) {
      assert.equal(row.gentleName, null)
      assert.equal(row.impactName, null)
      assert.equal(row.centrifugeName, null)
    }

    // Last row must be the 3/3 completed s1+s1 pair
    const last = matrix[9]
    assert.equal(`${last.aId}+${last.bId}`, `${s1.id}+${s1.id}`)
    assert.equal(last.gentleName, nonStarters[0].name)
    assert.equal(last.impactName, nonStarters[1].name)
    assert.equal(last.centrifugeName, nonStarters[2].name)
  })

  it('computes curated vs fallback discovery stats accurately', () => {
    const engine = createProgressionEngine({ seed })
    const initialStats = getCuratedDiscoveryStats(seed, engine.getState())
    assert.equal(initialStats.curatedDiscovered, seed.starters.length)
    assert.equal(initialStats.curatedTotal, Object.keys(seed.elements).length)
    assert.equal(initialStats.fallbackDiscovered, 0)
    assert.equal(initialStats.formulasDiscovered, 0)
    assert.equal(initialStats.recipesTotal, Object.keys(seed.recipes).length)
    assert.equal(initialStats.artifactsUnlocked, 0)
    assert.equal(initialStats.artifactsTotal, seed.super_artifacts.length)

    recordSeedDiscovery(engine, nonStarters[0], starterEls[0], starterEls[1], 'gentle')
    const fbEl = generateLocalFallback(nonStarters[0], starterEls[0], 'impact')
    engine.recordDiscovery(
      {
        key: `${nonStarters[0].id}+${starterEls[0].id}:impact`,
        element: fbEl,
        condition: 'impact',
        is_first_discovery: false,
        cached: false,
        source: 'local_fallback',
      },
      nonStarters[0],
      starterEls[0],
    )
    engine.triggerCollapse([starterEls[0]])

    const updatedStats = getCuratedDiscoveryStats(seed, engine.getState())
    assert.equal(updatedStats.curatedDiscovered, seed.starters.length + 1)
    assert.equal(updatedStats.fallbackDiscovered, 1)
    assert.equal(updatedStats.formulasDiscovered, 2)
    assert.equal(updatedStats.artifactsUnlocked, 1)
    assert.equal(updatedStats.artifactsTotal, seed.super_artifacts.length)
  })

  it('guides Onboarding Protocol 4/4 sequentially through gentle -> impact -> centrifuge -> shake -> complete', () => {
    const engine = createProgressionEngine({ seed })

    const g1 = getOnboardingGoal(engine.getState())
    assert.equal(g1.isComplete, false)
    assert.equal(g1.stepId, 'gentle')
    assert.equal(g1.stepNumber, 1)
    assert.equal(g1.totalSteps, 4)
    assert.equal(g1.completedCount, 0)
    assert.ok(g1.shortPrompt.includes('Вода') && g1.shortPrompt.includes('Земля') && g1.shortPrompt.includes('Грязь'))

    recordSeedDiscovery(engine, nonStarters[0], starterEls[0], starterEls[2], 'gentle')
    const g2 = getOnboardingGoal(engine.getState())
    assert.equal(g2.isComplete, false)
    assert.equal(g2.stepId, 'impact')
    assert.equal(g2.stepNumber, 2)
    assert.equal(g2.completedCount, 1)
    assert.ok(g2.shortPrompt.includes('Огонь') && g2.shortPrompt.includes('Воздух') && g2.shortPrompt.includes('Плазма'))

    recordSeedDiscovery(engine, nonStarters[1], starterEls[1], starterEls[3], 'impact')
    const g3 = getOnboardingGoal(engine.getState())
    assert.equal(g3.isComplete, false)
    assert.equal(g3.stepId, 'centrifuge')
    assert.equal(g3.stepNumber, 3)
    assert.equal(g3.completedCount, 2)
    assert.ok(g3.shortPrompt.includes('Вихрь'))

    engine.recordPhysicsEvent(
      {
        type: 'centrifuge_merged',
        aId: starterEls[0].id,
        bId: starterEls[1].id,
        resultElementId: nonStarters[2].id,
      },
      1000,
    )
    const g4 = getOnboardingGoal(engine.getState())
    assert.equal(g4.isComplete, false)
    assert.equal(g4.stepId, 'shake')
    assert.equal(g4.stepNumber, 4)
    assert.equal(g4.completedCount, 3)
    assert.ok(g4.title.includes('Встряск'))

    engine.recordPhysicsEvent({ type: 'overheat_shake' }, 2000)
    const gDone = getOnboardingGoal(engine.getState())
    assert.equal(gDone.isComplete, true)
    assert.equal(gDone.stepId, null)
    assert.equal(gDone.stepNumber, 4)
    assert.equal(gDone.completedCount, 4)
  })
})
