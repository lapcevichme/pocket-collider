import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  BEHAVIOR_META,
  REACTOR_FEED,
  RESONANCE_RULES,
  createProgressionEngine,
  generateLocalFallback,
  getCuratedDiscoveryStats,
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

describe('questCoach & domain v2 helpers', () => {
  const seed = loadSeedGraph()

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
    assert.equal(isFallbackElement(seed.elements.hydrogen), false)
    assert.equal(isFallbackElement(seed.elements.protostar), false)
    const fb = generateLocalFallback(seed.elements.steam, seed.elements.protostar, 'gentle')
    assert.equal(isFallbackElement(fb), true)
    assert.equal(isFallbackElement({ id: 'fb_custom' }), true)
    assert.equal(isFallbackElement({ id: 'not_fb_custom' }), false)
  })

  it('guides q1 (Запусти орбиту) through steps 1/3 -> 2/3 -> 3/3 -> live -> completed', () => {
    const engine = createProgressionEngine({ seed })
    const starters = seed.starters.map((id) => seed.elements[id])

    const s1 = getQuestCoachStep('q1', seed, engine.getState(), starters)
    assert.equal(s1.questId, 'q1')
    assert.equal(s1.title, 'Запусти орбиту')
    assert.equal(s1.stepLabel, 'Шаг 1/3')
    assert.equal(s1.progressRatio, 0.1)
    assert.equal(s1.isCompleted, false)
    assert.ok(s1.hintText.includes('Протозвезда'))

    // Craft protostar (gravity_well)
    recordSeedDiscovery(
      engine,
      seed.elements.protostar,
      seed.elements.hydrogen,
      seed.elements.hydrogen,
      'centrifuge',
    )
    const s2 = getQuestCoachStep('q1', seed, engine.getState(), starters)
    assert.equal(s2.stepLabel, 'Шаг 2/3')
    assert.equal(s2.progressRatio, 0.35)
    assert.ok(s2.hintText.includes('Электрон'))

    // Craft electron (orbit)
    recordSeedDiscovery(
      engine,
      seed.elements.electron,
      seed.elements.water,
      seed.elements.hydrogen,
      'gentle',
    )
    const s3 = getQuestCoachStep('q1', seed, engine.getState(), [seed.elements.protostar])
    assert.equal(s3.stepLabel, 'Шаг 3/3')
    assert.equal(s3.progressRatio, 0.65)
    assert.ok(s3.hintText.includes('Протозвезда'))
    assert.ok(s3.hintText.includes('Электрон'))

    // Both in flask, idle live
    const sActiveIdle = getQuestCoachStep(
      'q1',
      seed,
      engine.getState(),
      [seed.elements.protostar, seed.elements.electron],
      { orbitSec: 0.02 },
    )
    assert.equal(sActiveIdle.stepLabel, 'На орбиту!')
    assert.ok(sActiveIdle.hintText.includes('Подведи Электрон рядом с Протозвезда'))
    assert.ok(Math.abs(sActiveIdle.progressRatio - 0.703) < 0.001)

    // Both in flask, actively orbiting
    const sActiveTick = getQuestCoachStep(
      'q1',
      seed,
      engine.getState(),
      [seed.elements.protostar, seed.elements.electron],
      { orbitSec: 1.2 },
    )
    assert.equal(sActiveTick.stepLabel, '1.2/2.0с')
    assert.equal(sActiveTick.hintText, 'Орбита фиксируется: 1.2 / 2.0 с!')
    assert.ok(Math.abs(sActiveTick.progressRatio - 0.88) < 0.001)

    // Completed
    engine.recordPhysicsEvent(
      { type: 'orbit_sustained', orbitElementId: 'electron', anchorElementId: 'protostar', durationSec: 2.1 },
      1000,
    )
    const sDone = getQuestCoachStep('q1', seed, engine.getState(), [])
    assert.equal(sDone.isCompleted, true)
    assert.equal(sDone.stepLabel, 'Готово')
    assert.equal(sDone.hintText, 'Квест выполнен!')
    assert.equal(sDone.recipeHint, '')
    assert.equal(sDone.progressRatio, 1)
  })

  it('guides q2 (Укроти распад) through steps 1/3 -> 2/3 -> 3/3 -> live -> completed', () => {
    const engine = createProgressionEngine({ seed })

    const s1 = getQuestCoachStep('q2', seed, engine.getState(), [])
    assert.equal(s1.stepLabel, 'Шаг 1/3')
    assert.equal(s1.progressRatio, 0.1)
    assert.ok(s1.hintText.includes('Криоэфир'))

    recordSeedDiscovery(
      engine,
      seed.elements.cryo_ether,
      seed.elements.water,
      seed.elements.water,
      'centrifuge',
    )
    const s2 = getQuestCoachStep('q2', seed, engine.getState(), [])
    assert.equal(s2.stepLabel, 'Шаг 2/3')
    assert.equal(s2.progressRatio, 0.35)
    assert.ok(s2.hintText.includes('Лава'))

    recordSeedDiscovery(
      engine,
      seed.elements.lava,
      seed.elements.fire,
      seed.elements.carbon,
      'gentle',
    )
    const s3 = getQuestCoachStep('q2', seed, engine.getState(), [seed.elements.cryo_ether])
    assert.equal(s3.stepLabel, 'Шаг 3/3')
    assert.equal(s3.progressRatio, 0.65)
    assert.ok(s3.hintText.includes('Криоэфир'))
    assert.ok(s3.hintText.includes('Лава'))

    const sActive0 = getQuestCoachStep(
      'q2',
      seed,
      engine.getState(),
      [seed.elements.cryo_ether, seed.elements.lava],
      { slowSec: 0 },
    )
    assert.equal(sActive0.stepLabel, 'В купол!')
    assert.equal(sActive0.progressRatio, 0.7)

    const sActiveHalf = getQuestCoachStep(
      'q2',
      seed,
      engine.getState(),
      [seed.elements.cryo_ether, seed.elements.lava],
      { slowSec: 0.6 },
    )
    assert.equal(sActiveHalf.stepLabel, '0.6/1.0с')
    assert.equal(sActiveHalf.hintText, 'Затащи Лава внутрь фиолетового купола: 0.6 / 1.0 с')
    assert.ok(Math.abs(sActiveHalf.progressRatio - 0.88) < 0.001)

    engine.recordPhysicsEvent(
      { type: 'unstable_slowed', unstableElementId: 'lava', slowElementId: 'cryo_ether', durationSec: 1.0 },
      2000,
    )
    const sDone = getQuestCoachStep('q2', seed, engine.getState(), [])
    assert.equal(sDone.isCompleted, true)
    assert.equal(sDone.stepLabel, 'Готово')
  })

  it('guides q3 (Цепной импульс) and q4 (Слияние в Вихре)', () => {
    const engine = createProgressionEngine({ seed })

    const q3s1 = getQuestCoachStep('q3', seed, engine.getState(), [])
    assert.equal(q3s1.stepLabel, 'Шаг 1/2')
    assert.equal(q3s1.progressRatio, 0.15)
    assert.ok(q3s1.hintText.includes('Молния'))

    recordSeedDiscovery(
      engine,
      seed.elements.lightning,
      seed.elements.water,
      seed.elements.fire,
      'impact',
    )
    // Only 2 elements in flask -> still Step 2/2
    const q3s2 = getQuestCoachStep(
      'q3',
      seed,
      engine.getState(),
      [seed.elements.lightning, seed.elements.water],
    )
    assert.equal(q3s2.stepLabel, 'Шаг 2/2')
    assert.equal(q3s2.progressRatio, 0.5)
    assert.ok(q3s2.hintText.includes('Молния'))

    // 3 elements in flask, spark not yet charged
    const q3Idle = getQuestCoachStep(
      'q3',
      seed,
      engine.getState(),
      [seed.elements.lightning, seed.elements.water, seed.elements.fire],
      { sparkActive: false },
    )
    assert.equal(q3Idle.progressRatio, 0.7)
    assert.ok(q3Idle.hintText.includes('Коснись Молния о соседний шар'))

    // 3 elements in flask, neighbor charged
    const q3Armed = getQuestCoachStep(
      'q3',
      seed,
      engine.getState(),
      [seed.elements.lightning, seed.elements.water, seed.elements.fire],
      { sparkActive: true },
    )
    assert.equal(q3Armed.progressRatio, 0.85)
    assert.equal(q3Armed.hintText, 'Шар заряжен (⚡)! Быстро брось его в соседа для удара!')

    // q4 incomplete & completed
    const q4Pending = getQuestCoachStep('q4', seed, engine.getState(), [])
    assert.equal(q4Pending.stepLabel, 'Вихрь')
    assert.equal(q4Pending.progressRatio, 0.2)
    assert.equal(q4Pending.isCompleted, false)

    engine.recordPhysicsEvent(
      { type: 'centrifuge_merged', aId: 'water', bId: 'water', resultElementId: 'cryo_ether' },
      3000,
    )
    const q4Done = getQuestCoachStep('q4', seed, engine.getState(), [])
    assert.equal(q4Done.isCompleted, true)
    assert.equal(q4Done.stepLabel, 'Готово')
  })

  it('builds and prioritizes the 10-pair starter triplet matrix cleanly', () => {
    const engine = createProgressionEngine({ seed })

    // Complete 3/3 on carbon+carbon, 2/3 on water+fire (swapped inputs test), 1/3 on hydrogen+hydrogen
    recordSeedDiscovery(engine, seed.elements.graphite, seed.elements.carbon, seed.elements.carbon, 'gentle')
    recordSeedDiscovery(engine, seed.elements.diamond, seed.elements.carbon, seed.elements.carbon, 'impact')
    recordSeedDiscovery(engine, seed.elements.fullerene, seed.elements.carbon, seed.elements.carbon, 'centrifuge')

    recordSeedDiscovery(engine, seed.elements.steam, seed.elements.fire, seed.elements.water, 'gentle')
    recordSeedDiscovery(engine, seed.elements.lightning, seed.elements.fire, seed.elements.water, 'impact')

    recordSeedDiscovery(engine, seed.elements.protostar, seed.elements.hydrogen, seed.elements.hydrogen, 'centrifuge')

    const matrix = getStarterTripletMatrix(seed, engine.getState())
    assert.equal(matrix.length, 10)

    // First 2 rows must be the 1-2 discovered mode rows (hydrogen+hydrogen, water+fire)
    const partialKeys = matrix.slice(0, 2).map((r) => `${r.aId}+${r.bId}`)
    assert.deepEqual(partialKeys, ['hydrogen+hydrogen', 'water+fire'])
    assert.equal(matrix[0].gentleName, null)
    assert.equal(matrix[0].impactName, null)
    assert.equal(matrix[0].centrifugeName, 'Протозвезда')

    assert.equal(matrix[1].gentleName, 'Пар')
    assert.equal(matrix[1].impactName, 'Молния')
    assert.equal(matrix[1].centrifugeName, null)

    // Next 7 rows must have 0 discovered modes
    for (const row of matrix.slice(2, 9)) {
      assert.equal(row.gentleName, null)
      assert.equal(row.impactName, null)
      assert.equal(row.centrifugeName, null)
    }

    // Last row must be the 3/3 completed carbon+carbon pair
    const last = matrix[9]
    assert.equal(`${last.aId}+${last.bId}`, 'carbon+carbon')
    assert.equal(last.gentleName, 'Графит')
    assert.equal(last.impactName, 'Алмаз')
    assert.equal(last.centrifugeName, 'Фуллерен')
  })

  it('computes curated vs fallback discovery stats accurately', () => {
    const engine = createProgressionEngine({ seed })
    // Initially: 4 starters (all curated), 0 fallback, 0 formulas, 0 artifacts
    const initialStats = getCuratedDiscoveryStats(seed, engine.getState())
    assert.equal(initialStats.curatedDiscovered, 4)
    assert.equal(initialStats.curatedTotal, Object.keys(seed.elements).length)
    assert.equal(initialStats.fallbackDiscovered, 0)
    assert.equal(initialStats.formulasDiscovered, 0)
    assert.equal(initialStats.recipesTotal, Object.keys(seed.recipes).length)
    assert.equal(initialStats.artifactsUnlocked, 0)
    assert.equal(initialStats.artifactsTotal, seed.super_artifacts.length)

    // Add 1 curated discovery + 1 fallback discovery + 1 collapse artifact
    recordSeedDiscovery(engine, seed.elements.steam, seed.elements.water, seed.elements.fire, 'gentle')
    const fbEl = generateLocalFallback(seed.elements.steam, seed.elements.water, 'impact')
    engine.recordDiscovery(
      {
        key: 'пар+вода:impact',
        element: fbEl,
        condition: 'impact',
        is_first_discovery: false,
        cached: false,
        source: 'local_fallback',
      },
      seed.elements.steam,
      seed.elements.water,
    )
    engine.triggerCollapse([seed.elements.water])

    const updatedStats = getCuratedDiscoveryStats(seed, engine.getState())
    assert.equal(updatedStats.curatedDiscovered, 5)
    assert.equal(updatedStats.fallbackDiscovered, 1)
    assert.equal(updatedStats.formulasDiscovered, 2)
    assert.equal(updatedStats.artifactsUnlocked, 1)
    assert.equal(updatedStats.artifactsTotal, 7)
  })
})
