// Pure TypeScript Balatro-style roguelike mutators for Pocket Collider V3.
// Zero external npm imports, zero LeCodes SDK globals, no Intl/localeCompare, no top-level await.

import type { MutatorDef, MutatorId } from './types'

export const ROGUELIKE_MUTATORS: readonly MutatorDef[] = [
  {
    id: 'antigravity',
    name: 'Антигравитация',
    badge: '🎈 0-G',
    description: 'Вся колба тянется к потолку. Лови шары в невесомости!',
    accentColor: '#38BDF8',
    unlockElementId: 'air',
  },
  {
    id: 'explosive_bounce',
    name: 'Взрывные отскоки',
    badge: '💥 БОУНС',
    description: 'Стены как батут: упругость 0.96 и турбо-толчок при ударе.',
    accentColor: '#F97316',
    unlockElementId: 'water',
  },
  {
    id: 'hyper_magnet',
    name: 'Гипер-магнит',
    badge: '🧲 МАГНИТ',
    description: 'Пальцевая сингулярность тянет в 2× мощнее и в 1.6× шире.',
    accentColor: '#A855F7',
    unlockElementId: 'money',
  },
  {
    id: 'chain_chaos',
    name: 'Цепной хаос',
    badge: '⚡ ХАОС',
    description: 'Искры прыгают дальше, перезарядка быстрее, новые шары заряжены!',
    accentColor: '#FACC15',
    unlockElementId: 'electricity',
  },
  {
    id: 'turbo_vortex',
    name: 'Турбо-вихрь',
    badge: '🌀 ВИХРЬ',
    description: 'Вихрь крутит в 1.6× сильнее, а кулдаун сокращён вдвое.',
    accentColor: '#54A682',
    unlockElementId: 'space',
  },
  {
    id: 'heavy_anvil',
    name: 'Чугунный пресс',
    badge: '🔨 ПРЕСС',
    description: 'Гравитация ×2.2 вниз — ударный синтез срабатывает легче.',
    accentColor: '#EF4444',
    unlockElementId: 'earth',
  },
]

const CLASSICAL_UNLOCK_IDS: ReadonlySet<string> = new Set(['water', 'air', 'earth'])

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
 * at least 2 of 3 choices unlock classical elements ('water', 'air', 'earth') while
 * >= 2 of them remain locked & eligible.
 */
export function pickMutatorChoices(
  excludeId?: MutatorId | null,
  seedNum: number = 0,
  unlockedIds?: ReadonlyArray<string>,
): MutatorDef[] {
  const unlockedSet = new Set<string>(Array.isArray(unlockedIds) ? unlockedIds : [])
  const lockedClassical: MutatorDef[] = []
  const lockedOther: MutatorDef[] = []
  const alreadyUnlocked: MutatorDef[] = []

  for (let i = 0; i < ROGUELIKE_MUTATORS.length; i++) {
    const mut = ROGUELIKE_MUTATORS[i]
    if (mut.id === excludeId) {
      continue
    }
    if (unlockedSet.has(mut.unlockElementId)) {
      alreadyUnlocked.push(mut)
    } else if (CLASSICAL_UNLOCK_IDS.has(mut.unlockElementId)) {
      lockedClassical.push(mut)
    } else {
      lockedOther.push(mut)
    }
  }

  const initialSeed =
    (Math.floor(Number.isFinite(seedNum) ? seedNum : 0) * 2654435761 + 0x9e3779b9) >>> 0

  const shuffledClassical = shuffleWithSeed(lockedClassical, initialSeed)
  const guaranteedClassicalCount = Math.min(2, shuffledClassical.items.length)
  const picked: MutatorDef[] = shuffledClassical.items.slice(0, guaranteedClassicalCount)

  // Mix remaining locked classical mutators with other locked mutators for slot #3 (or #2/#3)
  const remainingLockedPool = shuffledClassical.items
    .slice(guaranteedClassicalCount)
    .concat(lockedOther)
  const shuffledOtherLocked = shuffleWithSeed(remainingLockedPool, shuffledClassical.nextState)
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
