// Pure TypeScript Balatro-style roguelike mutators for Pocket Collider V3.
// Zero external npm imports, zero LeCodes SDK globals, no Intl/localeCompare, no top-level await.

import type { MutatorDef, MutatorId } from './types'

export const ROGUELIKE_MUTATORS: readonly MutatorDef[] = [
  {
    id: 'antigravity',
    name: 'Антигравитация',
    badge: '🎈 0-G',
    description: 'Плавная невесомость: мягкая тяга вверх — лови шары в воздухе!',
    accentColor: '#4F86A8',
    unlockElementId: 'cat',
  },
  {
    id: 'explosive_bounce',
    name: 'Взрывные отскоки',
    badge: '💥 БОУНС',
    description: 'Стены как батут: упругость 0.83 и мягкий пинбол-толчок от стенок.',
    accentColor: '#C85A32',
    unlockElementId: 'human',
  },
  {
    id: 'hyper_magnet',
    name: 'Гипер-магнит',
    badge: '🧲 МАГНИТ',
    description: 'Пальцевая сингулярность тянет в ×1.35 мощнее и в ×1.25 шире.',
    accentColor: '#8A6FB8',
    unlockElementId: 'money',
  },
  {
    id: 'chain_chaos',
    name: 'Цепной хаос',
    badge: '⚡ ХАОС',
    description: 'Искры прыгают в 1.2× дальше, новые шары заряжены мягким импульсом.',
    accentColor: '#D4913B',
    unlockElementId: 'electricity',
  },
  {
    id: 'turbo_vortex',
    name: 'Турбо-вихрь',
    badge: '🌀 ВИХРЬ',
    description: 'Вихрь крутит в 1.25× сильнее, а кулдаун сокращён на треть.',
    accentColor: '#4D9E7A',
    unlockElementId: 'deadline',
  },
  {
    id: 'heavy_anvil',
    name: 'Чугунный пресс',
    badge: '🔨 ПРЕСС',
    description: 'Гравитация ×1.45 вниз — ударный синтез срабатывает при 500 px/s.',
    accentColor: '#C28A32',
    unlockElementId: 'coffee',
  },
]

const PRIORITY_UNLOCK_IDS: ReadonlySet<string> = new Set(['human', 'electricity', 'cat'])

function shuffleWithSeed<T>(items: T[], seedState: number): { items: T[]; nextState: number } {
  const arr = items.slice()
  let state = seedState >>> 0
  for (let i = arr.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const j = state % (i + 1)
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return { items: arr, nextState: state }
}

/**
 * Look up a mutator definition by its MutatorId, returning null if unset or unknown.
 */
export function getMutatorById(id: MutatorId | null | undefined): MutatorDef | null {
  if (!id) {
    return null
  }
  for (let i = 0; i < ROGUELIKE_MUTATORS.length; i++) {
    if (ROGUELIKE_MUTATORS[i].id === id) {
      return ROGUELIKE_MUTATORS[i]
    }
  }
  return null
}

/**
 * Deterministically pick 3 distinct mutators (excluding excludeId if specified).
 * Prioritizes mutators whose unlockElementId is not yet in unlockedIds, and guarantees
 * at least 2 of 3 choices unlock priority elements ('human', 'electricity', 'cat') while
 * >= 2 of them remain locked & eligible.
 */
export function pickMutatorChoices(
  excludeId?: MutatorId | null,
  seedNum: number = 0,
  unlockedIds?: ReadonlyArray<string>,
): MutatorDef[] {
  const unlockedSet = new Set<string>(Array.isArray(unlockedIds) ? unlockedIds : [])
  const lockedPriority: MutatorDef[] = []
  const lockedOther: MutatorDef[] = []
  const alreadyUnlocked: MutatorDef[] = []

  for (let i = 0; i < ROGUELIKE_MUTATORS.length; i++) {
    const mut = ROGUELIKE_MUTATORS[i]
    if (mut.id === excludeId) {
      continue
    }
    if (unlockedSet.has(mut.unlockElementId)) {
      alreadyUnlocked.push(mut)
    } else if (PRIORITY_UNLOCK_IDS.has(mut.unlockElementId)) {
      lockedPriority.push(mut)
    } else {
      lockedOther.push(mut)
    }
  }

  const initialSeed =
    (Math.floor(Number.isFinite(seedNum) ? seedNum : 0) * 2654435761 + 0x9e3779b9) >>> 0

  const shuffledPriority = shuffleWithSeed(lockedPriority, initialSeed)
  const guaranteedPriorityCount = Math.min(2, shuffledPriority.items.length)
  const picked: MutatorDef[] = shuffledPriority.items.slice(0, guaranteedPriorityCount)

  // Mix remaining locked priority mutators with other locked mutators for remaining slots
  const remainingLockedPool = shuffledPriority.items
    .slice(guaranteedPriorityCount)
    .concat(lockedOther)
  const shuffledOtherLocked = shuffleWithSeed(remainingLockedPool, shuffledPriority.nextState)
  for (let i = 0; i < shuffledOtherLocked.items.length && picked.length < 3; i++) {
    picked.push(shuffledOtherLocked.items[i])
  }

  if (picked.length < 3) {
    const shuffledUnlocked = shuffleWithSeed(alreadyUnlocked, shuffledOtherLocked.nextState)
    for (let i = 0; i < shuffledUnlocked.items.length && picked.length < 3; i++) {
      picked.push(shuffledUnlocked.items[i])
    }
  }

  return shuffleWithSeed(picked, shuffledOtherLocked.nextState ^ 0xa5a5a5a5).items
}
