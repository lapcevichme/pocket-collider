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
      explosive_bounce: 'human',
      chain_chaos: 'electricity',
      antigravity: 'cat',
      hyper_magnet: 'money',
      heavy_anvil: 'coffee',
      turbo_vortex: 'deadline',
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
    assert.equal(antigrav.unlockElementId, 'cat')
  })

  it('pickMutatorChoices always returns 3 distinct mutators excluding excludeId and prioritizing locked priority elements (human, electricity, cat)', () => {
    const priority = new Set(['human', 'electricity', 'cat'])

    // When priority elements are locked, at least 2 of 3 choices must come from locked priority elements
    for (const exclude of [null, 'antigravity', 'turbo_vortex', 'heavy_anvil'] as Array<MutatorId | null>) {
      for (let seed = 0; seed < 10; seed += 1) {
        const choices = pickMutatorChoices(exclude, seed, [])
        assert.equal(choices.length, 3)

        const seen = new Set<MutatorId>()
        let priorityCount = 0
        for (const c of choices) {
          assert.notEqual(c.id, exclude)
          assert.equal(seen.has(c.id), false)
          seen.add(c.id)
          if (priority.has(c.unlockElementId)) {
            priorityCount += 1
          }
        }
        assert.ok(
          priorityCount >= 2,
          `Expected >= 2 priority choices when locked, got ${priorityCount} (exclude=${exclude}, seed=${seed})`,
        )
      }
    }

    // When 1 priority ('cat') is already unlocked and excludeId is null, remaining 2 priority ('human', 'electricity') must appear
    for (let seed = 0; seed < 5; seed += 1) {
      const choices = pickMutatorChoices(null, seed, ['cat'])
      const unlockIds = choices.map((c) => c.unlockElementId)
      assert.ok(unlockIds.includes('human'))
      assert.ok(unlockIds.includes('electricity'))
    }

    // When all 3 priority elements are unlocked, remaining locked elements are prioritized before already-unlocked ones
    const secondaryChoices = pickMutatorChoices(null, 3, ['human', 'electricity', 'cat'])
    assert.deepEqual(
      new Set(secondaryChoices.map((c) => c.unlockElementId)),
      new Set(['money', 'coffee', 'deadline']),
    )

    // Deterministic for identical seed & unlockedIds
    assert.deepEqual(
      pickMutatorChoices('chain_chaos', 42, ['cat']),
      pickMutatorChoices('chain_chaos', 42, ['cat']),
    )
  })
})
