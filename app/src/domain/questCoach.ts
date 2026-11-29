// Pure TypeScript quest coach, behavior metadata, triplet matrix, and curated stats for Pocket Collider.
// Zero external npm imports, zero LeCodes SDK globals, no Intl/localeCompare, no top-level await.

import type {
  BehaviorMeta,
  Condition,
  CuratedDiscoveryStats,
  ElementBehavior,
  ElementDef,
  OnboardingGoalView,
  OnboardingProgress,
  ProgressionSnapshot,
  QuestCoachStep,
  QuestDef,
  RecipeTripletRow,
  SeedGraphData,
} from './types'

export const BEHAVIOR_META: Record<ElementBehavior, BehaviorMeta> = {
  neutral: {
    icon: '●',
    labelRu: 'Нейтральный',
    shortHintRu: 'Базовая материя: вес и плавучесть',
    accentColor: '#94A3B8',
  },
  gravity_well: {
    icon: '◎',
    labelRu: 'Грави-ядро',
    shortHintRu: 'Притягивает тела и держит орбиты',
    accentColor: '#A855F7',
  },
  orbit: {
    icon: '↻',
    labelRu: 'Орбита',
    shortHintRu: 'Кружится вокруг грави-ядра (Квест 1)',
    accentColor: '#38BDF8',
  },
  time_slow: {
    icon: '❄',
    labelRu: 'Купол времени',
    shortHintRu: 'Замедляет всё в 3 раза и гасит распад (Квест 2)',
    accentColor: '#818CF8',
  },
  unstable: {
    icon: '✹',
    labelRu: 'Нестабильный',
    shortHintRu: 'Таймер 4–6с → мощный взрыв (Квест 2)',
    accentColor: '#EF4444',
  },
  chain_spark: {
    icon: '⚡',
    labelRu: 'Цепная искра',
    shortHintRu: 'Передаёт разряд соседям (Квест 3)',
    accentColor: '#FACC15',
  },
  repel: {
    icon: '⇄',
    labelRu: 'Антиполе',
    shortHintRu: 'Отталкивает свободные шары',
    accentColor: '#F97316',
  },
}

const FALLBACK_QUEST_TITLES: Record<QuestDef['id'], string> = {
  q1: 'Запусти орбиту',
  q2: 'Укроти распад',
  q3: 'Цепной импульс',
  q4: 'Слияние в Вихре',
}

function normalizeHintKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
}

function getStarterPairIds(seed: SeedGraphData): Array<readonly [string, string]> {
  const rawStarters = Array.isArray(seed.starters) ? seed.starters : []
  const starters: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < rawStarters.length; i += 1) {
    const id = rawStarters[i]
    if (typeof id === 'string' && id.length > 0 && !seen.has(id)) {
      seen.add(id)
      starters.push(id)
    }
  }

  const pairs: Array<readonly [string, string]> = []
  for (let i = 0; i < starters.length; i += 1) {
    pairs.push([starters[i], starters[i]])
  }
  for (let i = 0; i < starters.length; i += 1) {
    for (let j = i + 1; j < starters.length; j += 1) {
      pairs.push([starters[i], starters[j]])
    }
  }
  return pairs
}

function findRecipeHintForBehavior(
  seed: SeedGraphData,
  targetBehavior: ElementBehavior,
  defaultHint: string,
): string {
  if (!seed.recipes || !seed.elements) {
    return defaultHint
  }

  const starterNames = new Map<string, ElementDef>()
  if (Array.isArray(seed.starters)) {
    for (let i = 0; i < seed.starters.length; i += 1) {
      const id = seed.starters[i]
      const el = seed.elements[id]
      if (el) {
        starterNames.set(normalizeHintKey(el.name), el)
        starterNames.set(normalizeHintKey(el.id), el)
      }
    }
  }

  const allByName = new Map<string, ElementDef>()
  const elemIds = Object.keys(seed.elements)
  for (let i = 0; i < elemIds.length; i += 1) {
    const el = seed.elements[elemIds[i]]
    if (el) {
      allByName.set(normalizeHintKey(el.name), el)
      allByName.set(normalizeHintKey(el.id), el)
    }
  }

  let anyRecipeHint: string | null = null
  const recipeKeys = Object.keys(seed.recipes)
  for (let i = 0; i < recipeKeys.length; i += 1) {
    const rawKey = recipeKeys[i]
    const resultId = seed.recipes[rawKey]
    const resultEl = seed.elements[resultId]
    if (!resultEl || resultEl.behavior !== targetBehavior) {
      continue
    }

    const colonIdx = rawKey.lastIndexOf(':')
    if (colonIdx === -1) continue
    const pairPart = rawKey.slice(0, colonIdx)
    const cond = rawKey.slice(colonIdx + 1)
    const plusIdx = pairPart.indexOf('+')
    if (plusIdx === -1) continue

    const leftKey = normalizeHintKey(pairPart.slice(0, plusIdx))
    const rightKey = normalizeHintKey(pairPart.slice(plusIdx + 1))
    const condLabel =
      cond === 'centrifuge' ? '+ Вихрь' : cond === 'impact' ? 'удар' : 'мягко'

    const sA = starterNames.get(leftKey)
    const sB = starterNames.get(rightKey)
    if (sA && sB) {
      if (sA.id === sB.id) {
        return `2× ${sA.name} (${sA.code}) ${condLabel} → ${resultEl.name}`
      }
      return `${sA.name} (${sA.code}) + ${sB.name} (${sB.code}) ${condLabel} → ${resultEl.name}`
    }

    if (anyRecipeHint === null) {
      const eA = allByName.get(leftKey)
      const eB = allByName.get(rightKey)
      if (eA && eB) {
        anyRecipeHint =
          eA.id === eB.id
            ? `2× ${eA.name} (${eA.code}) ${condLabel} → ${resultEl.name}`
            : `${eA.name} (${eA.code}) + ${eB.name} (${eB.code}) ${condLabel} → ${resultEl.name}`
      }
    }
  }

  return anyRecipeHint ?? defaultHint
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

function clampSec(value: number | undefined, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0
  }
  return value > max ? max : value
}

function resolveQuestTitle(questId: QuestDef['id'], seed: SeedGraphData): string {
  if (Array.isArray(seed.quests)) {
    for (let i = 0; i < seed.quests.length; i += 1) {
      if (seed.quests[i].id === questId) {
        return seed.quests[i].title
      }
    }
  }
  return FALLBACK_QUEST_TITLES[questId]
}

function isQuestCompleted(questId: QuestDef['id'], state: ProgressionSnapshot): boolean {
  for (let i = 0; i < state.quests.length; i += 1) {
    if (state.quests[i].id === questId && state.quests[i].completed) {
      return true
    }
  }
  return false
}

function findDiscoveredByBehavior(
  state: ProgressionSnapshot,
  behavior: ElementBehavior,
): ElementDef | null {
  let fallbackMatch: ElementDef | null = null

  for (let i = 0; i < state.discoveredOrder.length; i += 1) {
    const id = state.discoveredOrder[i]
    if (!hasOwn(state.discoveredElements, id)) {
      continue
    }
    const el = state.discoveredElements[id]
    if (el.behavior !== behavior) {
      continue
    }
    if (!isFallbackElement(el)) {
      return el
    }
    if (fallbackMatch === null) {
      fallbackMatch = el
    }
  }

  const keys = Object.keys(state.discoveredElements)
  for (let i = 0; i < keys.length; i += 1) {
    const el = state.discoveredElements[keys[i]]
    if (el.behavior !== behavior) {
      continue
    }
    if (!isFallbackElement(el)) {
      return el
    }
    if (fallbackMatch === null) {
      fallbackMatch = el
    }
  }

  return fallbackMatch
}

function findFlaskByBehavior(
  flaskElements: ReadonlyArray<ElementDef>,
  behavior: ElementBehavior,
): ElementDef | null {
  let fallbackMatch: ElementDef | null = null
  for (let i = 0; i < flaskElements.length; i += 1) {
    const el = flaskElements[i]
    if (el.behavior !== behavior) {
      continue
    }
    if (!isFallbackElement(el)) {
      return el
    }
    if (fallbackMatch === null) {
      fallbackMatch = el
    }
  }
  return fallbackMatch
}

function resolveElementName(
  id: string,
  seed: SeedGraphData,
  state: ProgressionSnapshot,
): string {
  if (hasOwn(state.discoveredElements, id)) {
    return state.discoveredElements[id].name
  }
  if (seed.elements && hasOwn(seed.elements, id)) {
    return seed.elements[id].name
  }
  return id
}

function findFormulaResultName(
  aId: string,
  bId: string,
  condition: Condition,
  seed: SeedGraphData,
  state: ProgressionSnapshot,
): string | null {
  for (let i = 0; i < state.formulas.length; i += 1) {
    const f = state.formulas[i]
    if (f.condition !== condition) {
      continue
    }
    const matchesDirect = f.aId === aId && f.bId === bId
    const matchesSwapped = f.aId === bId && f.bId === aId
    if (matchesDirect || matchesSwapped) {
      return resolveElementName(f.resultId, seed, state)
    }
  }
  return null
}

function tripletPriorityBucket(row: RecipeTripletRow): number {
  const count =
    (row.gentleName !== null ? 1 : 0) +
    (row.impactName !== null ? 1 : 0) +
    (row.centrifugeName !== null ? 1 : 0)
  if (count === 1 || count === 2) {
    return 0
  }
  if (count === 0) {
    return 1
  }
  return 2
}

/**
 * Returns true if the element was synthesized by local morpheme fallback (`fb_*`).
 */
export function isFallbackElement(el: Pick<ElementDef, 'id'>): boolean {
  return el.id.indexOf('fb_') === 0
}

/**
 * Return the sequential 4-step Onboarding Protocol goal view:
 * (1) Вода + Земля -> Грязь (gentle)
 * (2) Огонь + Воздух -> Плазма (impact)
 * (3) Вихрь (centrifuge)
 * (4) Встряска (shake)
 */
export function getOnboardingGoal(state: ProgressionSnapshot): OnboardingGoalView {
  const onboarding: OnboardingProgress = state.onboarding ?? {
    gentle: false,
    impact: false,
    centrifuge: false,
    shake: false,
  }
  const completedCount =
    (onboarding.gentle ? 1 : 0) +
    (onboarding.impact ? 1 : 0) +
    (onboarding.centrifuge ? 1 : 0) +
    (onboarding.shake ? 1 : 0)

  if (!onboarding.gentle) {
    return {
      stepId: 'gentle',
      stepNumber: 1,
      totalSteps: 4,
      completedCount,
      title: 'Мягкий синтез',
      shortPrompt: 'Вода + Земля → Грязь (держи рядом)',
      hintText: 'Подведи Воду и Землю друг к другу и удержи 0.5 с → получится Грязь.',
      isComplete: false,
    }
  }

  if (!onboarding.impact) {
    return {
      stepId: 'impact',
      stepNumber: 2,
      totalSteps: 4,
      completedCount,
      title: 'Ударный бросок',
      shortPrompt: 'Огонь + Воздух → Плазма (брось резко!)',
      hintText: 'Резко брось Огонь в Воздух → получится Плазма с искрой.',
      isComplete: false,
    }
  }

  if (!onboarding.centrifuge) {
    return {
      stepId: 'centrifuge',
      stepNumber: 3,
      totalSteps: 4,
      completedCount,
      title: 'Вихрь',
      shortPrompt: 'Нажми «Вихрь» (попробуй Земля+Земля → Планета ◎ или Воздух+Воздух → Торнадо ↻)',
      hintText: 'Включи «Вихрь» для слияния любой пары — попробуй Земля+Земля → Планета ◎ или Воздух+Воздух → Торнадо ↻.',
      isComplete: false,
    }
  }

  if (!onboarding.shake) {
    return {
      stepId: 'shake',
      stepNumber: 4,
      totalSteps: 4,
      completedCount,
      title: 'Встряска',
      shortPrompt: 'Тряхни телефон (или нажми сюда!)',
      hintText: 'Встряхни устройство для перегрева реактора или нажми на плашку на десктопе.',
      isComplete: false,
    }
  }

  return {
    stepId: null,
    stepNumber: 4,
    totalSteps: 4,
    completedCount: 4,
    title: 'Протокол пройден',
    shortPrompt: 'Реактор откалиброван — Заказы открыты!',
    hintText: 'Все 4 режима физики освоены. Переходи к Квантовым Заказам!',
    isComplete: true,
  }
}

/**
 * Compute live contextual step-by-step coaching state for one of the 4 physics quests.
 */
export function getQuestCoachStep(
  questId: QuestDef['id'],
  seed: SeedGraphData,
  state: ProgressionSnapshot,
  flaskElements: ReadonlyArray<ElementDef>,
  live?: { orbitSec?: number; slowSec?: number; sparkActive?: boolean },
): QuestCoachStep {
  const title = resolveQuestTitle(questId, seed)

  if (isQuestCompleted(questId, state)) {
    return {
      questId,
      title,
      stepLabel: 'Готово',
      hintText: 'Квест выполнен!',
      recipeHint: '',
      progressRatio: 1,
      isCompleted: true,
    }
  }

  switch (questId) {
    case 'q1': {
      const discoveredWell = findDiscoveredByBehavior(state, 'gravity_well')
      const discoveredOrbit = findDiscoveredByBehavior(state, 'orbit')
      const flaskWell = findFlaskByBehavior(flaskElements, 'gravity_well')
      const flaskOrbit = findFlaskByBehavior(flaskElements, 'orbit')

      if (!discoveredWell) {
        const recipeHint = findRecipeHintForBehavior(
          seed,
          'gravity_well',
          'Собери элемент с поведением ◎ (Грави-ядро)',
        )
        return {
          questId,
          title,
          stepLabel: 'Шаг 1/3',
          recipeHint,
          hintText: `Шаг 1/3: Скрафти грави-ядро — ${recipeHint}`,
          progressRatio: 0.1,
          isCompleted: false,
        }
      }

      if (!discoveredOrbit) {
        const recipeHint = findRecipeHintForBehavior(
          seed,
          'orbit',
          'Собери элемент с поведением ↻ (Орбита)',
        )
        return {
          questId,
          title,
          stepLabel: 'Шаг 2/3',
          recipeHint,
          hintText: `Шаг 2/3: Скрафти спутник — ${recipeHint}`,
          progressRatio: 0.35,
          isCompleted: false,
        }
      }

      const wellName = (flaskWell ?? discoveredWell).name
      const orbitName = (flaskOrbit ?? discoveredOrbit).name

      if (!flaskWell || !flaskOrbit) {
        const text = `Шаг 3/3: Выпусти в колбу ${wellName} (◎) и ${orbitName} (↻)`
        return {
          questId,
          title,
          stepLabel: 'Шаг 3/3',
          recipeHint: `Выпусти в колбу ${wellName} (◎) и ${orbitName} (↻)`,
          hintText: text,
          progressRatio: 0.65,
          isCompleted: false,
        }
      }

      const sec = clampSec(live?.orbitSec, 2)
      return {
        questId,
        title,
        stepLabel: sec > 0.05 ? `${sec.toFixed(1)}/2.0с` : 'На орбиту!',
        hintText:
          sec > 0.05
            ? `Орбита фиксируется: ${sec.toFixed(1)} / 2.0 с!`
            : `Подведи ${orbitName} рядом с ${wellName} и отпусти на орбиту`,
        recipeHint: `Подведи ${orbitName} (↻) к ${wellName} (◎)`,
        progressRatio: 0.7 + 0.3 * (sec / 2),
        isCompleted: false,
      }
    }

    case 'q2': {
      const discoveredSlow = findDiscoveredByBehavior(state, 'time_slow')
      const discoveredUnstable = findDiscoveredByBehavior(state, 'unstable')
      const flaskSlow = findFlaskByBehavior(flaskElements, 'time_slow')
      const flaskUnstable = findFlaskByBehavior(flaskElements, 'unstable')

      if (!discoveredSlow) {
        const recipeHint = findRecipeHintForBehavior(
          seed,
          'time_slow',
          'Собери элемент с поведением ❄ (Купол времени)',
        )
        return {
          questId,
          title,
          stepLabel: 'Шаг 1/3',
          recipeHint,
          hintText: `Шаг 1/3: Получи купол времени — ${recipeHint}`,
          progressRatio: 0.1,
          isCompleted: false,
        }
      }

      if (!discoveredUnstable) {
        const recipeHint = findRecipeHintForBehavior(
          seed,
          'unstable',
          'Собери элемент с поведением ✹ (Нестабильный)',
        )
        return {
          questId,
          title,
          stepLabel: 'Шаг 2/3',
          recipeHint,
          hintText: `Шаг 2/3: Получи распад — ${recipeHint}`,
          progressRatio: 0.35,
          isCompleted: false,
        }
      }

      const slowName = (flaskSlow ?? discoveredSlow).name
      const unstableName = (flaskUnstable ?? discoveredUnstable).name

      if (!flaskSlow || !flaskUnstable) {
        const text = `Шаг 3/3: Выпусти в колбу ${slowName} (❄) и ${unstableName} (✹)`
        return {
          questId,
          title,
          stepLabel: 'Шаг 3/3',
          recipeHint: `Выпусти в колбу ${slowName} (❄) и ${unstableName} (✹)`,
          hintText: text,
          progressRatio: 0.65,
          isCompleted: false,
        }
      }

      const sec = clampSec(live?.slowSec, 1)
      return {
        questId,
        title,
        stepLabel: sec > 0.05 ? `${sec.toFixed(1)}/1.0с` : 'В купол!',
        hintText: `Затащи ${unstableName} внутрь фиолетового купола: ${sec.toFixed(1)} / 1.0 с`,
        recipeHint: `Затащи ${unstableName} (✹) в купол ${slowName} (❄)`,
        progressRatio: 0.7 + 0.3 * sec,
        isCompleted: false,
      }
    }

    case 'q3': {
      const discoveredSpark = findDiscoveredByBehavior(state, 'chain_spark')
      const flaskSpark = findFlaskByBehavior(flaskElements, 'chain_spark')

      if (!discoveredSpark) {
        const recipeHint = findRecipeHintForBehavior(
          seed,
          'chain_spark',
          'Собери элемент с поведением ⚡ (Цепная искра)',
        )
        return {
          questId,
          title,
          stepLabel: 'Шаг 1/2',
          recipeHint,
          hintText: `Шаг 1/2: Получи искру — ${recipeHint}`,
          progressRatio: 0.15,
          isCompleted: false,
        }
      }

      const sparkName = (flaskSpark ?? discoveredSpark).name
      if (!flaskSpark || flaskElements.length < 3) {
        const text = `Шаг 2/2: Выпусти ${sparkName} (⚡) и ещё 2 любых шара в колбу`
        return {
          questId,
          title,
          stepLabel: 'Шаг 2/2',
          recipeHint: `Выпусти ${sparkName} (⚡) и ещё 2 любых шара в колбу`,
          hintText: text,
          progressRatio: 0.5,
          isCompleted: false,
        }
      }

      const sparkActive = Boolean(live?.sparkActive)
      return {
        questId,
        title,
        stepLabel: sparkActive ? 'Бей!' : 'Заряди!',
        hintText: sparkActive
          ? 'Шар заряжен (⚡)! Быстро брось его в соседа для удара!'
          : `Коснись ${sparkName} о соседний шар, затем резко брось заряженный шар в третий`,
        recipeHint: sparkActive
          ? 'Быстро брось заряженный шар в соседа!'
          : `Коснись ${sparkName} (⚡) о соседа → ударь третий шар`,
        progressRatio: sparkActive ? 0.85 : 0.7,
        isCompleted: false,
      }
    }

    case 'q4':
      return {
        questId,
        title,
        stepLabel: 'Вихрь',
        recipeHint: 'Кнопка «Вихрь» внизу → 2 шара в центре',
        hintText: 'Нажми «Вихрь» внизу и дай 2 шарам слиться в центре колбы',
        progressRatio: 0.2,
        isCompleted: false,
      }
  }
}

/**
 * Build the 10-pair starter triplet matrix (gentle / impact / centrifuge)
 * sorted with partially discovered pairs (1-2 modes) first, then 0 discovered, then 3/3 completed.
 */
export function getStarterTripletMatrix(
  seed: SeedGraphData,
  state: ProgressionSnapshot,
): RecipeTripletRow[] {
  const starterPairs = getStarterPairIds(seed)
  const indexedRows: Array<{
    row: RecipeTripletRow
    bucket: number
    index: number
  }> = []

  for (let i = 0; i < starterPairs.length; i += 1) {
    const [aId, bId] = starterPairs[i]
    const row: RecipeTripletRow = {
      aId,
      bId,
      aName: resolveElementName(aId, seed, state),
      bName: resolveElementName(bId, seed, state),
      gentleName: findFormulaResultName(aId, bId, 'gentle', seed, state),
      impactName: findFormulaResultName(aId, bId, 'impact', seed, state),
      centrifugeName: findFormulaResultName(aId, bId, 'centrifuge', seed, state),
    }
    indexedRows.push({
      row,
      bucket: tripletPriorityBucket(row),
      index: i,
    })
  }

  indexedRows.sort((left, right) => {
    if (left.bucket !== right.bucket) {
      return left.bucket - right.bucket
    }
    return left.index - right.index
  })

  return indexedRows.map((entry) => entry.row)
}

/**
 * Compute curated vs fallback discovery counters for Codex and progress summaries.
 */
export function getCuratedDiscoveryStats(
  seed: SeedGraphData,
  state: ProgressionSnapshot,
): CuratedDiscoveryStats {
  const seedElements = seed.elements ?? {}
  let curatedDiscovered = 0
  let fallbackDiscovered = 0

  const discoveredIds = Object.keys(state.discoveredElements)
  for (let i = 0; i < discoveredIds.length; i += 1) {
    const id = discoveredIds[i]
    const el = state.discoveredElements[id]
    if (isFallbackElement(el)) {
      fallbackDiscovered += 1
    } else if (hasOwn(seedElements, id)) {
      curatedDiscovered += 1
    }
  }

  const seenArtifacts = new Set<string>()
  for (let i = 0; i < state.unlockedArtifacts.length; i += 1) {
    seenArtifacts.add(state.unlockedArtifacts[i])
  }

  return {
    curatedDiscovered,
    curatedTotal: Object.keys(seedElements).length,
    fallbackDiscovered,
    formulasDiscovered: state.formulas.length,
    recipesTotal: seed.recipes ? Object.keys(seed.recipes).length : 0,
    artifactsUnlocked: seenArtifacts.size,
    artifactsTotal: Array.isArray(seed.super_artifacts) ? seed.super_artifacts.length : 0,
  }
}
