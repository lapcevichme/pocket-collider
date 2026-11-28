// Pure TypeScript Quantum Orders, sarcastic offline Judge, and physical performance selector.
// Zero external npm imports, zero LeCodes SDK globals, no Intl/localeCompare, no top-level await.

import type {
  Condition,
  ElementDef,
  JudgeApiResponse,
  JudgeReactionTag,
  OrderDef,
  PerformanceEffectDef,
  PerformanceEffectId,
  ReactionTransport,
} from './types'

export const QUANTUM_ORDERS: readonly OrderDef[] = [
  {
    id: 'ord_01_monday',
    caller: 'Офис-страдалец',
    prompt: 'Срочно! Нужно пережить понедельник без единой капли кофе!',
    shortPrompt: 'Пережить понедельник без кофе',
    hintMode: 'gentle',
    preferredBehaviors: ['chain_spark', 'time_slow', 'orbit'],
    preferredKeywords: ['энерг', 'бодр', 'эспрессо', 'ток', 'молн', 'сон', 'будиль', 'дзен', 'отпуск', 'пятниц'],
    antiKeywords: ['дедлайн', 'понедельн', 'боль', 'тоск'],
  },
  {
    id: 'ord_02_spider',
    caller: 'Кухонный десант',
    prompt: 'На кухне паук размером с кота! Реши проблему, но не сожги квартиру!',
    shortPrompt: 'Паук с кота: реши, но без пожара',
    hintMode: 'impact',
    preferredBehaviors: ['repel', 'time_slow', 'orbit'],
    preferredKeywords: ['тапок', 'пылесос', 'крик', 'короб', 'кот', 'замор', 'лед', 'щит', 'катапульт', 'швабр'],
    antiKeywords: ['огонь', 'пожар', 'пепел', 'лава', 'пламя', 'взрыв', 'угл'],
  },
  {
    id: 'ord_03_ex_gift',
    caller: 'Отдел изящной мести',
    prompt: 'Нужен подарок бывшей, чтобы она пожалела, но бюджет ровно 0 рублей!',
    shortPrompt: 'Подарок бывшей за 0 ₽, чтоб ахнула',
    hintMode: 'centrifuge',
    preferredBehaviors: ['gravity_well', 'orbit', 'unstable'],
    preferredKeywords: ['бриллиант', 'алмаз', 'мем', 'драм', 'кот', 'тыгыдык', 'сия', 'корон', 'успех', 'призрак'],
    antiKeywords: ['носк', 'пыль', 'мусор', 'пустот'],
  },
  {
    id: 'ord_04_deadline',
    caller: 'Тимлид в 18:59',
    prompt: 'Прод упал в пятницу вечером, клиент дышит в затылок! Спасай релиз!',
    shortPrompt: 'Прод упал в пятницу — спасай релиз!',
    hintMode: 'impact',
    preferredBehaviors: ['time_slow', 'chain_spark', 'gravity_well'],
    preferredKeywords: ['костыл', 'хотфикс', 'бэкап', 'чудо', 'молитв', 'кофе', 'патч', 'щит', 'перезагруз'],
    antiKeywords: ['паник', 'пожар', 'срыв', 'удален'],
  },
  {
    id: 'ord_05_cat_3am',
    caller: 'Сонный хозяин',
    prompt: 'Время 03:17, кот орёт и требует открыть дверь в шкаф и в Астрал.',
    shortPrompt: 'Угомонить ночного кота в 03:17',
    hintMode: 'gentle',
    preferredBehaviors: ['time_slow', 'orbit', 'gravity_well'],
    preferredKeywords: ['мур', 'сон', 'коробк', 'лазер', 'мята', 'плед', 'колбас', 'корм', 'дзен', 'тишин'],
    antiKeywords: ['тыгыдык', 'кофе', 'шум', 'сирен'],
  },
  {
    id: 'ord_06_neighbor',
    caller: 'Нижний этаж',
    prompt: 'Сосед сверху в воскресенье в 7 утра включил перфоратор. Дай симметричный ответ!',
    shortPrompt: 'Утихомирить соседа с перфоратором',
    hintMode: 'impact',
    preferredBehaviors: ['repel', 'unstable', 'chain_spark'],
    preferredKeywords: ['бас', 'вибр', 'беруш', 'щит', 'гром', 'шок', 'ответ', 'тишин', 'бумеранг', 'эхо'],
    antiKeywords: ['дрель', 'шум'],
  },
  {
    id: 'ord_07_jury',
    caller: 'Жюри хакатона',
    prompt: 'У вас 2 минуты на демо! Удивите экспертов так, чтобы поставили 20/20!',
    shortPrompt: 'Покорить жюри хакатона за 2 минуты',
    hintMode: 'centrifuge',
    preferredBehaviors: ['gravity_well', 'chain_spark', 'orbit'],
    preferredKeywords: ['вау', 'магия', 'шедевр', 'артефакт', 'квантов', 'презентац', 'демо', 'побед', 'искра', 'золот'],
    antiKeywords: ['баг', 'краш', 'фриз', 'лага'],
  },
  {
    id: 'ord_08_zoom',
    caller: 'Удалёнщик без штанов',
    prompt: 'Камера случайно включилась на созвоне с директором! Замаскируй позор!',
    shortPrompt: 'Спасти репутацию на Zoom-созвоне',
    hintMode: 'gentle',
    preferredBehaviors: ['time_slow', 'repel', 'orbit'],
    preferredKeywords: ['блюр', 'фильтр', 'кот', 'пиджак', 'туман', 'призрак', 'иллюз', 'дым', 'невид'],
    antiKeywords: ['свет', 'прожектор', 'скандал'],
  },
  {
    id: 'ord_09_metro',
    caller: 'Пассажир в час пик',
    prompt: 'Вагон метро набит как шпроты, а мне дышать и не касаться никого!',
    shortPrompt: 'Личное пространство в метро 08:30',
    hintMode: 'centrifuge',
    preferredBehaviors: ['repel', 'gravity_well', 'orbit'],
    preferredKeywords: ['барьер', 'щит', 'аура', 'чеснок', 'вакуум', 'дистанц', 'отталк', 'пузыр', 'лед'],
    antiKeywords: ['магнит', 'липк', 'толпа'],
  },
  {
    id: 'ord_10_fridge',
    caller: 'Ночной дожор',
    prompt: 'В холодильнике только свет, горчица и засохший лимон. Свари ужин мишлен!',
    shortPrompt: 'Сварить ужин из горчицы и света',
    hintMode: 'gentle',
    preferredBehaviors: ['unstable', 'orbit', 'neutral'],
    preferredKeywords: ['пицц', 'суп', 'дошик', 'шеф', 'тост', 'соус', 'сыр', 'бутер', 'пир', 'кафе'],
    antiKeywords: ['уголь', 'пепел', 'плесень'],
  },
  {
    id: 'ord_11_intern',
    caller: 'Джун на испытательном',
    prompt: 'Случайно удалил таблицу users на проде, пока тимлид ушёл за чаем!',
    shortPrompt: 'Откатить DROP TABLE до возврата лида',
    hintMode: 'centrifuge',
    preferredBehaviors: ['time_slow', 'gravity_well', 'chain_spark'],
    preferredKeywords: ['откат', 'машин', 'времен', 'бэкап', 'клон', 'чудо', 'паспорт', 'билет', 'дыра'],
    antiKeywords: ['взрыв', 'огонь', 'паника'],
  },
  {
    id: 'ord_12_alarm',
    caller: 'Хронический соня',
    prompt: 'Пять будильников подряд не работают — организм выработал иммунитет!',
    shortPrompt: 'Разбудить меня с гарантией 100%',
    hintMode: 'impact',
    preferredBehaviors: ['chain_spark', 'unstable', 'repel'],
    preferredKeywords: ['ток', 'молн', 'разряд', 'сирен', 'тыгыдык', 'лед', 'кофе', 'взрыв', 'пинок', 'шок'],
    antiKeywords: ['сон', 'плед', 'колыбель', 'дзен'],
  },
  {
    id: 'ord_13_smalltalk',
    caller: 'Интроверт в лифте',
    prompt: 'Застрял в лифте с болтливым коллегой на 12 этажей. Срочно нужна отмазка!',
    shortPrompt: 'Выжить в лифте с болтливым коллегой',
    hintMode: 'gentle',
    preferredBehaviors: ['time_slow', 'repel', 'orbit'],
    preferredKeywords: ['телепорт', 'наушник', 'невид', 'вакуум', 'сон', 'призрак', 'стелс', 'тишин'],
    antiKeywords: ['микрофон', 'тост', 'спор'],
  },
  {
    id: 'ord_14_wifi',
    caller: 'Дачный фрилансер',
    prompt: 'Wi-Fi ловит только на крыше сарая стоя на одной ноге. Усиль сигнал!',
    shortPrompt: 'Усилить Wi-Fi без танцев на крыше',
    hintMode: 'centrifuge',
    preferredBehaviors: ['chain_spark', 'orbit', 'gravity_well'],
    preferredKeywords: ['антен', 'фольга', 'импульс', 'луч', 'искра', 'спутник', 'роутер', 'эфир', 'волн'],
    antiKeywords: ['вакуум', 'бункер', 'свинец'],
  },
  {
    id: 'ord_15_keyboard',
    caller: 'Геймер-кофеман',
    prompt: 'Пролил сладкий латте на механическую клавиатуру прямо посреди катки!',
    shortPrompt: 'Спасти залитую кофе клавиатуру',
    hintMode: 'gentle',
    preferredBehaviors: ['repel', 'time_slow', 'chain_spark'],
    preferredKeywords: ['рис', 'фен', 'ветер', 'спирт', 'впитыв', 'сушк', 'щит', 'пар', 'лед'],
    antiKeywords: ['липк', 'вода', 'болот'],
  },
  {
    id: 'ord_16_ikea',
    caller: 'Сборщик шкафа',
    prompt: 'Собрал тумбочку по инструкции, но осталось 7 лишних болтов и портал в Нарнию.',
    shortPrompt: 'Куда деть 7 лишних болтов от шкафа',
    hintMode: 'impact',
    preferredBehaviors: ['gravity_well', 'orbit', 'unstable'],
    preferredKeywords: ['скотч', 'изолент', 'молот', 'портал', 'скреп', 'магнит', 'костыл', 'клей'],
    antiKeywords: ['хаос', 'распад'],
  },
  {
    id: 'ord_17_tax',
    caller: 'Бухгалтерия',
    prompt: 'Срочно закройте все отчёты за квартал до полуночи, или сгорит премия!',
    shortPrompt: 'Закрыть квартальный отчёт за 5 минут',
    hintMode: 'centrifuge',
    preferredBehaviors: ['time_slow', 'chain_spark', 'gravity_well'],
    preferredKeywords: ['автомат', 'бот', 'нейро', 'турбо', 'печать', 'магия', 'кофе', 'ускор', 'срок'],
    antiKeywords: ['прокраст', 'сон', 'лень'],
  },
  {
    id: 'ord_18_vacation',
    caller: 'Выгоревший синьор',
    prompt: 'Хочу в отпуск к морю прямо сейчас, не выходя из-за рабочего стола!',
    shortPrompt: 'Телепорт в отпуск прямо из офиса',
    hintMode: 'gentle',
    preferredBehaviors: ['orbit', 'time_slow', 'repel'],
    preferredKeywords: ['море', 'пляж', 'солнц', 'пальм', 'коктейл', 'облак', 'бриз', 'отдых', 'дзен', 'гамак'],
    antiKeywords: ['дедлайн', 'таск', 'митинг', 'созвон'],
  },
]

const DEFAULT_STARTER_IDS: ReadonlyArray<string> = [
  'coffee',
  'fire',
  'cat',
  'deadline',
  'hydrogen',
  'carbon',
  'water',
]

const PERFORMANCE_EFFECTS: Record<PerformanceEffectId, PerformanceEffectDef> = {
  turbo_panic: {
    id: 'turbo_panic',
    label: '⚡ ТУРБО-ПАНИКА!',
    durationMs: 3500,
    accentColor: '#F59E0B',
  },
  antigrav_burst: {
    id: 'antigrav_burst',
    label: '🎈 АНТИГРАВ-ВСПЫШКА!',
    durationMs: 3200,
    accentColor: '#38BDF8',
  },
  shockwave: {
    id: 'shockwave',
    label: '💥 УДАРНАЯ ВОЛНА!',
    durationMs: 1600,
    accentColor: '#EF4444',
  },
  slowmo_zen: {
    id: 'slowmo_zen',
    label: '🧘 ДЗЕН-ЗАМЕДЛЕНИЕ...',
    durationMs: 3200,
    accentColor: '#818CF8',
  },
}

const STARTER_ROASTS: readonly string[] = [
  'Сырой стартер «{name}»?! Хотя бы свари его с чем-нибудь, лентяй!',
  'Принести базовый «{name}» — это как сдать пустой лист с фамилией.',
  '«{name}» прямо из коробки? Реактор обиделся, но поставил балл за смелость.',
  'Заказчик просил алхимию, а получил голый «{name}» без приправы.',
]

const FAIL_VERDICTS: readonly string[] = [
  '«{name}» только усугубил ситуацию. Заказчик заблокировал твой номер.',
  'Полный провал: «{name}» сделал ровно то, чего просили НЕ делать.',
  'Судья вытер слёзы смеха: «{name}» — худшее решение этой недели.',
  'Ну хоть весело бабахнуло. Но за «{name}» — твёрдый незачёт.',
]

const MEH_VERDICTS: readonly string[] = [
  '«{name}» — на троечку. Работает на честном слове и синей изоленте.',
  'Заказчик поглядел на «{name}», вздохнул и сказал: «Ладно, сойдёт...»',
  'Спорный ход с «{name}», зато не скучно. Могло быть и хуже!',
  'Судья сомневается, зачем тут «{name}», но логика где-то в тумане есть.',
]

const CHAOS_VERDICTS: readonly string[] = [
  'Дикий ход! «{name}» решил проблему самым абсурдным способом в мире!',
  'Хаос-класс! «{name}» сработал так нелепо, что заказчик даже зааплодировал.',
  'Не по инструкции, зато с огоньком: «{name}» перевернул всю кухню и победил!',
  'Безумие уровня 80: «{name}» сломал половину физики, но задачу закрыл!',
]

const GENIUS_VERDICTS: readonly string[] = [
  'ГЕНИАЛЬНО! «{name}» — идеальное попадание, Нобелевка по мемам уже в пути!',
  '10 из 10! «{name}» закрыл заказ так чисто, что судья прослезился.',
  'Абсолютный шедевр! С «{name}» можно смело выходить на главную сцену!',
  'Заказчик в восторге: «{name}» оказался именно тем чудом, о котором мечтали!',
]

function normalizeSimple(raw: string): string {
  return raw.trim().toLowerCase().replace(/ё/g, 'е')
}

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function clampInt(value: number, min: number, max: number): number {
  const rounded = Math.round(value)
  if (rounded < min) return min
  if (rounded > max) return max
  return rounded
}

function fillTemplate(template: string, elementName: string): string {
  return template.replace(/\{name\}/g, elementName)
}

function computeResonanceBonus(score: number): number {
  return Math.max(6, Math.min(30, Math.round(8 + (score / 100) * 20)))
}

function tagFromScore(score: number): JudgeReactionTag {
  if (score >= 82) return 'genius'
  if (score >= 62) return 'chaos'
  if (score >= 39) return 'meh'
  return 'fail'
}

/**
 * Safely retrieve the active Quantum Order by arbitrary index (wraps modulo pool length).
 */
export function getCurrentOrder(orderIndex: number): OrderDef {
  const len = QUANTUM_ORDERS.length
  const safeIndex = typeof orderIndex === 'number' && Number.isFinite(orderIndex)
    ? Math.floor(orderIndex)
    : 0
  const wrapped = ((safeIndex % len) + len) % len
  return QUANTUM_ORDERS[wrapped]
}

/**
 * Deterministic, sarcastic offline Judge used when backend is unreachable or disabled.
 * Roasts raw starters (18-38%), rewards keyword & behavior matches, and clamps score to 12..100.
 */
export function evaluateOrderOffline(
  order: OrderDef,
  element: ElementDef,
  starterIds?: ReadonlyArray<string>,
): JudgeApiResponse {
  const starters = starterIds && starterIds.length > 0 ? starterIds : DEFAULT_STARTER_IDS
  const hash = fnv1a32(`${order.id}|${element.id}|${element.name}|${element.behavior}|${element.flavor}`)

  const haystack = normalizeSimple(`${element.name} ${element.flavor} ${element.id}`)

  let antiHits = 0
  if (Array.isArray(order.antiKeywords)) {
    for (let i = 0; i < order.antiKeywords.length; i++) {
      const kw = normalizeSimple(order.antiKeywords[i])
      if (kw.length > 0 && haystack.indexOf(kw) !== -1) {
        antiHits += 1
      }
    }
  }

  const isRawStarter = starters.indexOf(element.id) !== -1
  if (isRawStarter) {
    const score = antiHits > 0
      ? 18 + (hash % 7) // 18..24
      : 22 + (hash % 17) // 22..38
    const verdict = fillTemplate(STARTER_ROASTS[hash % STARTER_ROASTS.length], element.name)
    return {
      score,
      verdict,
      reaction_tag: 'fail',
      resonance_bonus: computeResonanceBonus(score),
      source: 'local_offline',
    }
  }

  let keywordHits = 0
  for (let i = 0; i < order.preferredKeywords.length; i++) {
    const kw = normalizeSimple(order.preferredKeywords[i])
    if (kw.length > 0 && haystack.indexOf(kw) !== -1) {
      keywordHits += 1
    }
  }

  const behaviorMatch = order.preferredBehaviors.indexOf(element.behavior) !== -1

  // Base score 42..65 so non-matching elements sit in meh / mild chaos range.
  let rawScore = 42 + (hash % 24)
  if (behaviorMatch) {
    rawScore += 18
  }
  if (keywordHits > 0) {
    rawScore += Math.min(32, 16 + (keywordHits - 1) * 10)
  }
  if (element.behavior !== 'neutral' && !behaviorMatch) {
    rawScore += 4
  }
  if (antiHits > 0) {
    rawScore -= Math.min(36, 22 + (antiHits - 1) * 10)
  }

  const score = clampInt(rawScore, 12, 100)
  const tag = tagFromScore(score)

  let pool: readonly string[]
  switch (tag) {
    case 'genius':
      pool = GENIUS_VERDICTS
      break
    case 'chaos':
      pool = CHAOS_VERDICTS
      break
    case 'meh':
      pool = MEH_VERDICTS
      break
    case 'fail':
      pool = FAIL_VERDICTS
      break
  }

  const verdict = fillTemplate(pool[hash % pool.length], element.name)
  return {
    score,
    verdict,
    reaction_tag: tag,
    resonance_bonus: computeResonanceBonus(score),
    source: 'local_offline',
  }
}

function isValidJudgeResponse(raw: unknown): raw is JudgeApiResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return false
  }
  const obj = raw as Record<string, unknown>
  if (typeof obj.score !== 'number' || !Number.isFinite(obj.score)) {
    return false
  }
  if (typeof obj.verdict !== 'string' || obj.verdict.trim().length === 0) {
    return false
  }
  if (
    obj.reaction_tag !== 'genius' &&
    obj.reaction_tag !== 'chaos' &&
    obj.reaction_tag !== 'fail' &&
    obj.reaction_tag !== 'meh'
  ) {
    return false
  }
  return true
}

/**
 * Ask the remote LLM Judge for a verdict, seamlessly falling back to evaluateOrderOffline
 * when transport is absent, errors out, times out, or returns malformed data.
 */
export async function judgeOrderWithFallback(
  order: OrderDef,
  element: ElementDef,
  transport?: ReactionTransport | null,
  starterIds?: ReadonlyArray<string>,
): Promise<JudgeApiResponse> {
  if (transport && typeof transport.judgeOrder === 'function') {
    try {
      const remote = await transport.judgeOrder({
        order_id: order.id,
        order_text: order.prompt,
        element,
        lang: 'ru',
      })
      if (isValidJudgeResponse(remote)) {
        const clampedScore = clampInt(remote.score, 0, 100)
        const bonus =
          typeof remote.resonance_bonus === 'number' && Number.isFinite(remote.resonance_bonus)
            ? clampInt(remote.resonance_bonus, 6, 30)
            : computeResonanceBonus(clampedScore)
        const source =
          remote.source === 'llm' || remote.source === 'server_fallback'
            ? remote.source
            : 'llm'
        return {
          score: clampedScore,
          verdict: remote.verdict.trim(),
          reaction_tag: remote.reaction_tag,
          resonance_bonus: bonus,
          source,
        }
      }
    } catch {
      // Seamless fallback to local offline judge.
    }
  }

  return evaluateOrderOffline(order, element, starterIds)
}

function hasAnyKeyword(haystack: string, keywords: readonly string[]): boolean {
  for (let i = 0; i < keywords.length; i++) {
    if (haystack.indexOf(keywords[i]) !== -1) {
      return true
    }
  }
  return false
}

/**
 * Pick an optional physical chamber mini-performance for exciting, active, or chaotic syntheses.
 * Returns null for calm neutral elements so performances feel special and punchy.
 */
export function pickPerformanceEffect(
  element: ElementDef,
  condition: Condition,
  isNewElement: boolean,
): PerformanceEffectDef | null {
  if (element.behavior === 'unstable') {
    return PERFORMANCE_EFFECTS.shockwave
  }
  if (element.behavior === 'chain_spark') {
    return PERFORMANCE_EFFECTS.turbo_panic
  }
  if (element.behavior === 'time_slow') {
    return PERFORMANCE_EFFECTS.slowmo_zen
  }
  if (element.behavior === 'repel' || element.gravity_scale <= -0.25) {
    return PERFORMANCE_EFFECTS.antigrav_burst
  }

  const haystack = normalizeSimple(`${element.name} ${element.flavor} ${element.id}`)
  if (hasAnyKeyword(haystack, ['паник', 'тыгыдык', 'кофе', 'турбо', 'эспрессо', 'энерг', 'бешен'])) {
    return PERFORMANCE_EFFECTS.turbo_panic
  }
  if (hasAnyKeyword(haystack, ['взрыв', 'бум', 'бабах', 'шок', 'детонац', 'катастроф'])) {
    return PERFORMANCE_EFFECTS.shockwave
  }
  if (hasAnyKeyword(haystack, ['дзен', 'сон', 'медитац', 'мур', 'тишин', 'отпуск'])) {
    return PERFORMANCE_EFFECTS.slowmo_zen
  }
  if (hasAnyKeyword(haystack, ['антиграв', 'невесом', 'левит', 'полет', 'космос'])) {
    return PERFORMANCE_EFFECTS.antigrav_burst
  }

  if (isNewElement && condition === 'impact' && element.mass >= 2.2) {
    return PERFORMANCE_EFFECTS.shockwave
  }

  return null
}
