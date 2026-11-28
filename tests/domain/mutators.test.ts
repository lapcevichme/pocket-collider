import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ROGUELIKE_MUTATORS,
  getMutatorById,
  pickMutatorChoices,
} from '../../app/src/domain/mutators.ts'
import type { MutatorId } from '../../app/src/domain/types.ts'

describe('Roguelike Mutators', () => {
  it('defines all 6 mutators with valid TE colors, badges, unlockElementId, and Russian descriptions', () => {
    const expectedIds: MutatorId[] = [
      'antigravity',
      'explosive_bounce',
      'hyper_magnet',
      'chain_chaos',
      'turbo_vortex',
      'heavy_anvil',
    ]

    assert.equal(ROGUELIKE_MUTATORS.length, 6)
    assert.deepEqual(
      ROGUELIKE_MUTATORS.map((m) => m.id),
      expectedIds,
    )

    const expectedUnlocks: Record<MutatorId, string> = {
      antigravity: 'air',
      explosive_bounce: 'water',
      hyper_magnet: 'money',
      chain_chaos: 'electricity',
      turbo_vortex: 'space',
      heavy_anvil: 'earth',
    }

    for (const mut of ROGUELIKE_MUTATORS) {
      assert.ok(mut.name.length >= 4)
      assert.ok(mut.badge.length >= 3)
      assert.ok(mut.description.length >= 10)
      assert.match(mut.accentColor, /^#[0-9A-Fa-f]{6}$/)
      assert.equal(mut.unlockElementId, expectedUnlocks[mut.id])
    }
  })

  it('getMutatorById resolves valid ids and returns null for missing/unknown ids', () => {
    assert.equal(getMutatorById(null), null)
    assert.equal(getMutatorById(undefined), null)
    assert.equal(getMutatorById('unknown' as MutatorId), null)

    const antigrav = getMutatorById('antigravity')
    assert.ok(antigrav)
    assert.equal(antigrav.id, 'antigravity')
    assert.equal(antigrav.badge, '🎈 0-G')
    assert.equal(antigrav.unlockElementId, 'air')
  })

  it('pickMutatorChoices always returns 3 distinct mutators excluding excludeId and prioritizing locked classical elements', () => {
    const classical = new Set(['water', 'air', 'earth'])

    // When classical elements are locked, at least 2 of 3 choices must come from locked classical elements
    for (const exclude of [null, 'antigravity', 'turbo_vortex', 'heavy_anvil'] as Array<MutatorId | null>) {
      for (let seed = 0; seed < 10; seed += 1) {
        const choices = pickMutatorChoices(exclude, seed, [])
        assert.equal(choices.length, 3)

        const seen = new Set<MutatorId>()
        let classicalCount = 0
        for (const c of choices) {
          assert.notEqual(c.id, exclude)
          assert.equal(seen.has(c.id), false)
          seen.add(c.id)
          if (classical.has(c.unlockElementId)) {
            classicalCount += 1
          }
        }
        assert.ok(
          classicalCount >= 2,
          `Expected >= 2 classical choices when locked, got ${classicalCount} (exclude=${exclude}, seed=${seed})`,
        )
      }
    }

    // When 1 classical ('air') is already unlocked and excludeId is null, remaining 2 classical ('water', 'earth') must appear
    for (let seed = 0; seed < 5; seed += 1) {
      const choices = pickMutatorChoices(null, seed, ['air'])
      const unlockIds = choices.map((c) => c.unlockElementId)
      assert.ok(unlockIds.includes('water'))
      assert.ok(unlockIds.includes('earth'))
    }

    // When all 3 classical elements are unlocked, non-classical locked elements are prioritized before already-unlocked ones
    const nonClassicalChoices = pickMutatorChoices(null, 3, ['air', 'water', 'earth'])
    assert.deepEqual(
      new Set(nonClassicalChoices.map((c) => c.unlockElementId)),
      new Set(['money', 'electricity', 'space']),
    )

    // Deterministic for identical seed & unlockedIds
    assert.deepEqual(
      pickMutatorChoices('chain_chaos', 42, ['air']),
      pickMutatorChoices('chain_chaos', 42, ['air']),
    )
  })
})
