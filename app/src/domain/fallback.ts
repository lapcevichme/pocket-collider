// Deterministic local comedy fallback generator (Tier 3 offline synthesis).
// Pure TypeScript: zero external npm imports, zero LeCodes SDK globals, no Intl.
// Strictly satisfies shared/element.schema.json.

import type { Condition, ElementBehavior, ElementDef, ElementShape } from './types'

type ThemeKey =
  | 'human'
  | 'cat'
  | 'coffee'
  | 'fire'
  | 'water'
  | 'air'
  | 'earth'
  | 'electric'
  | 'money'
  | 'space'
  | 'deadline'

interface ThemeVocab {
  readonly adjectives: readonly string[]
  readonly nouns: readonly string[]
  readonly flavors: readonly string[]
}

const ALL_SHAPES: readonly ElementShape[] = [
  'orb',
  'hex',
  'crystal',
  'ring',
  'star',
  'core',
  'wave',
]

const CONDITION_SHAPES: Record<Condition, readonly ElementShape[]> = {
  gentle: ['orb', 'wave', 'hex', 'crystal'],
  impact: ['star', 'crystal', 'core', 'hex'],
  centrifuge: ['ring', 'core', 'orb', 'star'],
}

const IMPACT_ACTIVE_BEHAVIORS: readonly ElementBehavior[] = [
  'unstable',
  'chain_spark',
  'repel',
]

const CENTRIFUGE_ACTIVE_BEHAVIORS: readonly ElementBehavior[] = [
  'orbit',
  'gravity_well',
  'time_slow',
]

const THEME_VOCAB: Record<ThemeKey, ThemeVocab> = {
  human: {
    adjectives: ['Живой', 'Отважный', 'Хитрый', 'Упрямый', 'Весёлый'],
    nouns: ['мастер', 'умелец', 'турист', 'мечтатель', 'герой'],
    flavors: [
      'Собрано руками, смекалкой и лёгким недоумением.',
      'Человеческий фактор сработал самым неожиданным образом.',
    ],
  },
  cat: {
    adjectives: ['Пушистый', 'Усатый', 'Мурчащий', 'Наглый', 'Шкодный'],
    nouns: ['клубок', 'хвост', 'тыгыдык', 'мурлык', 'коготь'],
    flavors: [
      'Лапки поучаствовали в синтезе без твоего спроса.',
      'В три часа ночи эта штука активируется сама.',
    ],
  },
  coffee: {
    adjectives: ['Бодрый', 'Крепкий', 'Пенный', 'Горький', 'Остывший'],
    nouns: ['глоток', 'настой', 'сироп', 'осадок', 'напиток'],
    flavors: [
      'На вкус как третий эспрессо перед рассветом.',
      'Бодрит даже тех, кто не выспался с вторника.',
    ],
  },
  fire: {
    adjectives: ['Жаркий', 'Горелый', 'Дымный', 'Палёный', 'Острый'],
    nouns: ['уголь', 'пепел', 'жар', 'огонёк', 'костёр'],
    flavors: [
      'Подогрело так, что зашипело на всю комнату.',
      'Решило задачу радикально, но слегка подкоптило.',
    ],
  },
  water: {
    adjectives: ['Мокрый', 'Сырой', 'Скользкий', 'Пенный', 'Прохладный'],
    nouns: ['потоп', 'пар', 'туман', 'ручей', 'прибой'],
    flavors: [
      'Расплескалось широко и намочило всё вокруг.',
      'Освежает лучше утреннего ветра с реки.',
    ],
  },
  air: {
    adjectives: ['Летучий', 'Сквозной', 'Воздушный', 'Шумный', 'Лёгкий'],
    nouns: ['ветерок', 'сквозняк', 'вихрь', 'поток', 'свист'],
    flavors: [
      'Дует прямо в шею, но это всё ещё свежий воздух.',
      'Почти невесомая штука, улетает при первом вздохе.',
    ],
  },
  earth: {
    adjectives: ['Пыльный', 'Твёрдый', 'Грязный', 'Каменный', 'Упрямый'],
    nouns: ['камень', 'ком', 'песок', 'кактус', 'кристалл'],
    flavors: [
      'Надёжно как гранит и совершенно не боится времени.',
      'Осело на дно с видом абсолютного спокойствия.',
    ],
  },
  electric: {
    adjectives: ['Искрящий', 'Токовый', 'Заряженный', 'Бодрящий', 'Шумный'],
    nouns: ['разряд', 'импульс', 'контакт', 'сигнал', 'магнит'],
    flavors: [
      'Щёлкает статикой и заставляет волосы встать дыбом.',
      'Напряжение выросло, но предохранитель выдержал.',
    ],
  },
  money: {
    adjectives: ['Дорогой', 'Бюджетный', 'Халявный', 'Ценный', 'Золотой'],
    nouns: ['чек', 'клад', 'слиток', 'бонус', 'ценник'],
    flavors: [
      'Выглядит солидно, а тратится быстрее выходных.',
      'Инвестиция неожиданная, но блестит убедительно.',
    ],
  },
  space: {
    adjectives: ['Орбитальный', 'Звёздный', 'Вакуумный', 'Невесомый', 'Дальний'],
    nouns: ['спутник', 'вакуум', 'метеор', 'кратер', 'виток'],
    flavors: [
      'Улетело на дальнюю орбиту с первой космической.',
      'Космический масштаб в карманном формате.',
    ],
  },
  deadline: {
    adjectives: ['Срочный', 'Горящий', 'Офисный', 'Пятничный', 'Нервный'],
    nouns: ['отчёт', 'созвон', 'костыль', 'тикет', 'аврал'],
    flavors: [
      'Собрано в последний момент, но выглядит убедительно.',
      'Требует внимания примерно со вчерашнего вечера.',
    ],
  },
}

const GENERAL_ADJECTIVES: Record<Condition, readonly string[]> = {
  gentle: ['Тихий', 'Тёплый', 'Уютный', 'Мягкий', 'Спокойный', 'Дивный'],
  impact: ['Резкий', 'Ударный', 'Шумный', 'Дерзкий', 'Лихой', 'Крепкий'],
  centrifuge: ['Взбитый', 'Вихревой', 'Густой', 'Кручёный', 'Быстрый', 'Сбитый'],
}

const GENERAL_NOUNS = [
  'гибрид',
  'сплав',
  'кристалл',
  'элемент',
  'феномен',
  'состав',
  'эффект',
  'пирог',
] as const

const SHORT_SAFE_NOUNS = ['пар', 'сок', 'ком', 'луч', 'лад', 'шар'] as const

const CONSONANT_SUFFIXES = ['ик', 'ок', 'ец'] as const
const VOWEL_SUFFIXES = ['ник', 'чик', 'чок'] as const
const FALLBACK_STEMS = ['смес', 'состав', 'сплав', 'гибрид', 'природ', 'эффект'] as const

const CONDITION_FLAVORS: Record<Condition, readonly string[]> = {
  gentle: [
    'Спокойное слияние дало любопытный новый образец.',
    'Два мира подружились без лишнего шума и искр.',
    'Сварено неспешно, зато получилось на удивление складно.',
    'Мирная реакция с приятным послевкусием.',
  ],
  impact: [
    'Шарахнуло так, что проснулись даже соседи снизу.',
    'Чинили с размаху — вышло неожиданно крепко.',
    'Столкновение сжало материю в нечто совершенно новое.',
    'Резкий удар пересобрал знакомые части по-новому.',
  ],
  centrifuge: [
    'Взбито в вихре до полной потери исходной формы.',
    'После трёх кругов в центрифуге элементы сплелись.',
    'Вихрь закрутил ингредиенты в неожиданный коктейль.',
    'Центробежная сила собрала всё в аккуратное ядро.',
  ],
}

const BEHAVIOR_FLAVORS: Partial<Record<ElementBehavior, string>> = {
  gravity_well: 'Тянет к себе всё вокруг с нешуточной массой.',
  repel: 'Держит личные границы шире, чем интроверт в лифте.',
  orbit: 'Кружится по ровной орбите вокруг центра тяжести.',
  unstable: 'Накаляется на глазах и вот-вот весело бахнет.',
  chain_spark: 'Передаёт бодрый электрический импульс соседям.',
  time_slow: 'Замедляет всё вокруг, словно густой утренний туман.',
}

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function hexToRgb(hex: string): [number, number, number] {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex.trim())
  if (!match) {
    return [184, 132, 90]
  }
  const intVal = parseInt(match[1], 16)
  return [(intVal >> 16) & 0xff, (intVal >> 8) & 0xff, intVal & 0xff]
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min

  if (d === 0) {
    return [0, 0, l]
  }

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0)
  } else if (max === gn) {
    h = (bn - rn) / d + 2
  } else {
    h = (rn - gn) / d + 4
  }
  return [h * 60, s, l]
}

function hueToChannel(p: number, q: number, t: number): number {
  let tn = t
  if (tn < 0) tn += 1
  if (tn > 1) tn -= 1
  if (tn < 1 / 6) return p + (q - p) * 6 * tn
  if (tn < 1 / 2) return q
  if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6
  return p
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = (((h % 360) + 360) % 360) / 360
  const sn = clamp(s, 0, 1)
  const ln = clamp(l, 0, 1)

  let r: number
  let g: number
  let b: number

  if (sn === 0) {
    r = ln
    g = ln
    b = ln
  } else {
    const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn
    const p = 2 * ln - q
    r = hueToChannel(p, q, hn + 1 / 3)
    g = hueToChannel(p, q, hn)
    b = hueToChannel(p, q, hn - 1 / 3)
  }

  const toHex = (n: number): string => {
    const byte = clamp(Math.round(n * 255), 0, 255)
    const str = byte.toString(16).toUpperCase()
    return str.length === 1 ? `0${str}` : str
  }

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function blendColors(
  aHex: string,
  bHex: string,
  condition: Condition,
  hash: number,
): { primary: string; secondary: string } {
  const [r1, g1, b1] = hexToRgb(aHex)
  const [r2, g2, b2] = hexToRgb(bHex)
  const [h1, s1, l1] = rgbToHsl(r1, g1, b1)
  const [h2, s2, l2] = rgbToHsl(r2, g2, b2)

  const conditionHueBias = condition === 'impact' ? 14 : condition === 'centrifuge' ? -14 : 0
  const hashHueJitter = (hash % 31) - 15

  let baseHue: number
  if (s1 < 0.05 && s2 < 0.05) {
    baseHue = hash % 360
  } else if (s1 < 0.05) {
    baseHue = h2 + conditionHueBias + hashHueJitter
  } else if (s2 < 0.05) {
    baseHue = h1 + conditionHueBias + hashHueJitter
  } else {
    let dh = h2 - h1
    if (dh > 180) dh -= 360
    if (dh < -180) dh += 360
    baseHue = h1 + dh * 0.5 + conditionHueBias + hashHueJitter
  }

  // Keep Teenage Engineering / Braun matte enamel readability on dark backgrounds.
  const primaryS = clamp((s1 + s2) / 2, 0.48, 0.86)
  const primaryL = clamp((l1 + l2) / 2, 0.52, 0.74)

  const secondaryHue = baseHue + 8
  const secondaryS = clamp(primaryS * 0.82, 0.40, 0.88)
  const secondaryL = clamp(Math.max(primaryL + 0.22, 0.80), 0.80, 0.92)

  return {
    primary: hslToHex(baseHue, primaryS, primaryL),
    secondary: hslToHex(secondaryHue, secondaryS, secondaryL),
  }
}

function isRussianVowel(ch: string): boolean {
  return 'аеиоуыэюя'.indexOf(ch) !== -1
}

function detectThemes(el: ElementDef): ThemeKey[] {
  const text = `${el.id} ${el.name}`.toLowerCase().replace(/ё/g, 'е')
  const matched: ThemeKey[] = []

  if (/(human|человек|люд|повар|пират|герой|рыцар|космонавт|учен|бариста|студент|фермер|дачник|пловец|пожарн|киборг|воздухан|дружб|толп|миллионер|стартап)/.test(text)) {
    matched.push('human')
  }
  if (/(cat|кот|кош|мур|тыгыд|мяу|шерст)/.test(text)) matched.push('cat')
  if (/(coffee|кофе|латте|эспрес|капуч|раф|турк|чай|кружк|брю)/.test(text)) matched.push('coffee')
  if (/(fire|огон|огн|жар|плам|дым|пожар|пеп|шашлык|кост|лав|взрыв|вулкан|дракон|феникс|смерч)/.test(text)) {
    matched.push('fire')
  }
  if (/(water|вод|луж|пар|дожд|мокр|туч|лед|айсберг|океан|волн|шторм|цунами|гейзер|болот|туман|кипят)/.test(text)) {
    matched.push('water')
  }
  if (/(air|воздух|ветер|облак|туч|сквозняк|ураган|торнадо|самолет|воздухан)/.test(text)) {
    matched.push('air')
  }
  if (/(earth|земл|гряз|глин|камен|песок|кактус|гора|остров|лес|кирпич|алмаз|нефт)/.test(text)) {
    matched.push('earth')
  }
  if (/(electr|электр|молни|искр|ток|магнит|статик|гроз|робот|лазер|сварк|плазм)/.test(text)) {
    matched.push('electric')
  }
  if (/(money|деньг|денег|зарплат|инфляц|клад|золот|богат|миллион|сверхуроч)/.test(text)) {
    matched.push('money')
  }
  if (/(space|космос|орбит|звезд|солнц|лун|комет|метеор|планет|дыра|сверхнов)/.test(text)) {
    matched.push('space')
  }
  if (/(deadline|дедлайн|созвон|спринт|баг|код|прод|отчет|офис|тикет|кранч|выгоран|прокрастинац)/.test(text)) {
    matched.push('deadline')
  }

  return matched
}

function extractRussianStem(name: string, hash: number): string {
  const normalized = name.trim().toLowerCase().replace(/ё/g, 'е')
  const parts = normalized.split(/[\s-]+/)
  let best = ''
  for (let i = 0; i < parts.length; i++) {
    const clean = parts[i].replace(/[^а-я]/g, '')
    if (clean.length > best.length) {
      best = clean
    }
  }

  if (best.length < 3) {
    return FALLBACK_STEMS[hash % FALLBACK_STEMS.length]
  }

  let stem = best.replace(/(ий|ый|ой|ая|ое|ие|ые|ия|ь|й)$/, '')
  if (stem.length < 3) {
    stem = best
  }
  if (stem.length > 5) {
    stem = stem.slice(0, 5)
  }
  while (stem.length > 3 && isRussianVowel(stem[stem.length - 1])) {
    stem = stem.slice(0, -1)
  }
  if (stem.length < 2) {
    return FALLBACK_STEMS[hash % FALLBACK_STEMS.length]
  }
  return stem
}

function pickGroundThemedName(
  first: ElementDef,
  second: ElementDef,
  condition: Condition,
  themesA: readonly ThemeKey[],
  themesB: readonly ThemeKey[],
  hash1: number,
  hash2: number,
): string {
  const condAdjs = GENERAL_ADJECTIVES[condition]
  const themeA = themesA.length > 0 ? themesA[hash1 % themesA.length] : null
  const themeB = themesB.length > 0 ? themesB[hash2 % themesB.length] : null

  let adj: string
  if (themeA && (hash1 % 4) !== 0) {
    const list = THEME_VOCAB[themeA].adjectives
    adj = list[hash1 % list.length]
  } else {
    adj = condAdjs[hash1 % condAdjs.length]
  }

  let noun: string
  if (themeB && (hash2 % 5) !== 0) {
    const list = THEME_VOCAB[themeB].nouns
    noun = list[hash2 % list.length]
  } else if (themeA && (hash2 % 3) !== 0) {
    const list = THEME_VOCAB[themeA].nouns
    noun = list[hash2 % list.length]
  } else if ((hash2 & 3) === 0) {
    const chosen = (hash1 & 1) === 0 ? first.name : second.name
    const stem = extractRussianStem(chosen, hash2)
    const endsWithVowel = isRussianVowel(stem[stem.length - 1])
    const suffix = endsWithVowel
      ? VOWEL_SUFFIXES[hash2 % VOWEL_SUFFIXES.length]
      : CONSONANT_SUFFIXES[hash2 % CONSONANT_SUFFIXES.length]
    noun = `${stem}${suffix}`
  } else {
    noun = GENERAL_NOUNS[hash2 % GENERAL_NOUNS.length]
  }

  let candidate = `${adj} ${noun}`
  if (/двойн/i.test(candidate)) {
    candidate = `Особый ${SHORT_SAFE_NOUNS[hash2 % SHORT_SAFE_NOUNS.length]}`
  }
  if (candidate.length > 22) {
    const shortNoun = SHORT_SAFE_NOUNS[hash2 % SHORT_SAFE_NOUNS.length]
    candidate = `${adj} ${shortNoun}`
  }
  if (candidate.length > 22) {
    candidate = candidate.slice(0, 22).trim()
  }
  if (candidate.length < 2) {
    candidate = 'Странный гибрид'
  }
  return candidate.charAt(0).toUpperCase() + candidate.slice(1)
}

function buildId(first: ElementDef, second: ElementDef, condition: Condition, hash1: number): string {
  const sanitize = (s: string): string => {
    const cleaned = s.toLowerCase().replace(/[^a-z0-9]/g, '')
    return cleaned.length > 0 ? cleaned.slice(0, 5) : 'el'
  }
  const p1 = sanitize(first.id)
  const p2 = sanitize(second.id)
  const condTag = condition === 'gentle' ? 'g' : condition === 'impact' ? 'i' : 'c'
  const hex = hash1.toString(16).padStart(8, '0').slice(0, 6)
  const raw = `fb_${p1}_${p2}_${condTag}_${hex}`
  return raw.slice(0, 32)
}

function buildCode(first: ElementDef, second: ElementDef, condition: Condition, hash2: number): string {
  const firstAlpha = first.code.replace(/[^A-Za-z]/g, '')
  const secondAlpha = second.code.replace(/[^A-Za-z0-9]/g, '')
  const c0 = firstAlpha.length > 0 ? firstAlpha[0].toUpperCase() : 'X'
  const c1 = secondAlpha.length > 0 ? secondAlpha[0].toLowerCase() : 'q'
  const condChars = condition === 'gentle' ? 'g' : condition === 'impact' ? 'i' : 'v'
  const useCond = (hash2 & 1) === 0
  const c2 = useCond ? condChars : String((hash2 % 9) + 1)
  return `${c0}${c1}${c2}`
}

function pickBehavior(
  first: ElementDef,
  second: ElementDef,
  condition: Condition,
  hash: number,
): ElementBehavior {
  const activeA = first.behavior !== 'neutral' ? first.behavior : null
  const activeB = second.behavior !== 'neutral' ? second.behavior : null

  if (activeA && activeB) {
    return (hash & 1) === 0 ? activeA : activeB
  }
  if (activeA) {
    return activeA
  }
  if (activeB) {
    return activeB
  }

  if (condition === 'impact' && hash % 10 < 4) {
    return IMPACT_ACTIVE_BEHAVIORS[hash % IMPACT_ACTIVE_BEHAVIORS.length]
  }
  if (condition === 'centrifuge' && hash % 10 < 4) {
    return CENTRIFUGE_ACTIVE_BEHAVIORS[hash % CENTRIFUGE_ACTIVE_BEHAVIORS.length]
  }
  return 'neutral'
}

function pickShape(
  first: ElementDef,
  second: ElementDef,
  condition: Condition,
  hash: number,
): ElementShape {
  const mode = hash % 4
  if (mode === 0) return first.shape
  if (mode === 1) return second.shape
  const pool = CONDITION_SHAPES[condition]
  if (mode === 2) return pool[hash % pool.length]
  return ALL_SHAPES[hash % ALL_SHAPES.length]
}

function buildFlavor(
  behavior: ElementBehavior,
  condition: Condition,
  themesA: readonly ThemeKey[],
  themesB: readonly ThemeKey[],
  hash: number,
): string {
  const behaviorFlavor = BEHAVIOR_FLAVORS[behavior]
  if (behavior !== 'neutral' && behaviorFlavor && (hash % 3) === 0) {
    return behaviorFlavor.slice(0, 64)
  }

  const combinedThemes = [...themesA, ...themesB]
  if (combinedThemes.length > 0 && (hash & 1) === 0) {
    const pickedTheme = combinedThemes[hash % combinedThemes.length]
    const themeFlavors = THEME_VOCAB[pickedTheme].flavors
    return themeFlavors[hash % themeFlavors.length].slice(0, 64)
  }

  const pool = CONDITION_FLAVORS[condition]
  return pool[hash % pool.length].slice(0, 64)
}

/**
 * Deterministically generate an offline fallback ElementDef from two parent elements and a condition.
 * Order-independent across (a, b) vs (b, a) and strictly compliant with shared/element.schema.json.
 */
export function generateLocalFallback(
  a: ElementDef,
  b: ElementDef,
  condition: Condition,
): ElementDef {
  const cmp = a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  const first = cmp <= 0 ? a : b
  const second = cmp <= 0 ? b : a

  const seedStr = `${first.id}+${second.id}:${condition}`
  const hash1 = fnv1a32(seedStr, 0x811c9dc5)
  const hash2 = fnv1a32(seedStr, 0x9e3779b9)

  const themesA = detectThemes(first)
  const themesB = detectThemes(second)
  const colors = blendColors(first.color_primary, second.color_primary, condition, hash1)
  const behavior = pickBehavior(first, second, condition, hash2)
  const shape = pickShape(first, second, condition, hash1 >>> 4)

  const massConditionBias = condition === 'impact' ? 0.15 : condition === 'centrifuge' ? 0.1 : -0.05
  const massJitter = ((hash1 % 31) - 15) * 0.01
  const mass = round2(clamp((first.mass + second.mass) / 2 + massConditionBias + massJitter, 0.3, 4.0))

  const gravityJitter = ((hash2 % 31) - 15) * 0.01
  const gravity_scale = round2(
    clamp((first.gravity_scale + second.gravity_scale) / 2 + gravityJitter, -0.5, 1.5),
  )

  const radiusJitter = (hash1 % 5) - 2
  const radius = Math.trunc(clamp(Math.round((first.radius + second.radius) / 2 + radiusJitter), 18, 34))

  return {
    id: buildId(first, second, condition, hash1),
    name: pickGroundThemedName(first, second, condition, themesA, themesB, hash1, hash2),
    code: buildCode(first, second, condition, hash2),
    shape,
    color_primary: colors.primary,
    color_secondary: colors.secondary,
    behavior,
    mass,
    gravity_scale,
    radius,
    flavor: buildFlavor(behavior, condition, themesA, themesB, hash2 >>> 3),
  }
}
