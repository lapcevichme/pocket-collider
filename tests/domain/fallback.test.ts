import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateLocalFallback } from '../../app/src/domain/fallback.ts'
import type { Condition, ElementBehavior, ElementDef } from '../../app/src/domain/types.ts'
import { hexToHsl, loadSeedGraph, validateElementAgainstSchema } from './_helpers.ts'

const CONDITIONS: Condition[] = ['gentle', 'impact', 'centrifuge']
const ACTIVE_BEHAVIORS: ElementBehavior[] = [
  'gravity_well',
  'repel',
  'orbit',
  'unstable',
  'chain_spark',
  'time_slow',
]

describe('generateLocalFallback', () => {
  const seed = loadSeedGraph()
  const elements = Object.values(seed.elements)

  it('is strictly deterministic and symmetric across repeated calls', () => {
    const a = seed.elements[seed.starters[0]]
    const b = seed.elements[seed.starters[1]]
    assert.ok(a && b, 'Expected at least 2 starter elements in seed')
    for (const cond of CONDITIONS) {
      const first = generateLocalFallback(a, b, cond)
      const second = generateLocalFallback(a, b, cond)
      const swapped = generateLocalFallback(b, a, cond)
      assert.deepEqual(first, second)
      assert.deepEqual(first, swapped)
    }
  })

  it('never produces "Двойной X" names even for identical elements', () => {
    for (const el of elements) {
      for (const cond of CONDITIONS) {
        const res = generateLocalFallback(el, el, cond)
        assert.equal(
          res.name.toLowerCase().includes('двойн'),
          false,
          `Unexpected "Двойной" prefix in ${res.name}`,
        )
      }
    }
  })

  it('preserves active behavior when at least one input is non-neutral', () => {
    const neutralEl =
      elements.find((e) => e.behavior === 'neutral') ?? seed.elements[seed.starters[0]]
    assert.ok(neutralEl, 'Expected at least one neutral element in seed')
    for (const activeBehavior of ACTIVE_BEHAVIORS) {
      const activeEl = elements.find((e) => e.behavior === activeBehavior)
      assert.ok(activeEl, `Missing seed element for behavior ${activeBehavior}`)

      for (const cond of CONDITIONS) {
        const r1 = generateLocalFallback(activeEl, neutralEl, cond)
        const r2 = generateLocalFallback(neutralEl, activeEl, cond)
        assert.notEqual(r1.behavior, 'neutral', `Dropped active behavior ${activeBehavior} -> neutral`)
        assert.notEqual(r2.behavior, 'neutral', `Dropped active behavior ${activeBehavior} -> neutral`)
      }
    }
  })

  it('produces 100+ schema-valid elements with bright readable colors across all 3 conditions', () => {
    const generated: ElementDef[] = []
    let idx = 0
    for (let i = 0; i < elements.length && generated.length < 120; i++) {
      for (let j = i; j < elements.length && generated.length < 120; j++) {
        const cond = CONDITIONS[idx % CONDITIONS.length]
        idx++
        const el = generateLocalFallback(elements[i], elements[j], cond)
        generated.push(el)

        const errors = validateElementAgainstSchema(el)
        assert.deepEqual(
          errors,
          [],
          `Schema errors for ${elements[i].id}+${elements[j].id}:${cond}: ${errors.join('; ')}`,
        )

        const primaryHsl = hexToHsl(el.color_primary)
        const secondaryHsl = hexToHsl(el.color_secondary)
        assert.ok(
          primaryHsl.l >= 0.45,
          `color_primary ${el.color_primary} too dark (L=${primaryHsl.l.toFixed(3)}) for ${el.id}`,
        )
        assert.ok(
          secondaryHsl.l >= primaryHsl.l,
          `color_secondary ${el.color_secondary} should be at least as bright as primary ${el.color_primary}`,
        )
        assert.equal(el.name.toLowerCase().includes('двойн'), false)
      }
    }
    assert.ok(generated.length >= 100, `Expected >= 100 elements, got ${generated.length}`)
  })
})
