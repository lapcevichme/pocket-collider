// Deterministic local morpheme fallback generator (Tier 3 offline synthesis).
// Pure TypeScript: zero external npm imports, zero LeCodes SDK globals, no Intl.
// Strictly satisfies shared/element.schema.json.

import type { Condition, ElementBehavior, ElementDef, ElementShape } from './types'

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

const GENTLE_PREFIXES = ['Сплав', 'Эфир', 'Синтез', 'Флюид', 'Конденсат', 'Кристалл'] as const
const IMPACT_ADJECTIVES = ['Ударный', 'Квантовый', 'Плазменный', 'Импульсный', 'Искровой', 'Барионный'] as const
const CENTRIFUGE_ADJECTIVES = ['Вихревой', 'Кристальный', 'Орбитальный', 'Спиновый', 'Тороидный', 'Циклонный'] as const

const CONSONANT_SUFFIXES = ['ит', 'он', 'ид', 'ар', 'ор'] as const
const VOWEL_SUFFIXES = ['ген', 'трон', 'лит', 'зон', 'тон'] as const
const FALLBACK_STEMS = ['квант', 'фотон', 'эфир', 'плазм', 'атом', 'спектр', 'крист', 'неон'] as const

const CONDITION_FLAVORS: Record<Condition, readonly string[]> = {
  gentle: [
    'Мягкий синтез дал устойчивую новую форму.',
    'Спокойное слияние породило редкий композит.',
    'Равновесная реакция с плотной структурой.',
  ],
  impact: [
    'Сверхбыстрый удар сжал материю в новый сплав.',
    'Кинетический импульс перестроил решётку.',
    'Энергия столкновения породила плотный сгусток.',
  ],
  centrifuge: [
    'Вихрь коллайдера закрутил частицы в ядро.',
    'Центробежное поле собрало новый элемент.',
    'Синтез в вихре стабилизировал материю.',
  ],
}

const BEHAVIOR_FLAVORS: Partial<Record<ElementBehavior, string>> = {
  gravity_well: 'Тяжёлое ядро притягивает соседние частицы.',
  repel: 'Упругое поле мягко отталкивает материю.',
  orbit: 'Стремится занять устойчивую орбиту в колбе.',
  unstable: 'Нестабильный сгусток на пороге детонации.',
  chain_spark: 'Передаёт электрический импульс по цепочке.',
  time_slow: 'Замедляет движение частиц в своём куполе.',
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
    return [96, 165, 250]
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
  const hn = ((h % 360) + 360) % 360 / 360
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

  // Enforce bright visibility on dark background: L >= 0.52, S >= 0.48 even after 8-bit rounding.
  const primaryS = clamp((s1 + s2) / 2, 0.50, 0.92)
  const primaryL = clamp((l1 + l2) / 2, 0.54, 0.76)

  const secondaryHue = baseHue + 8
  const secondaryS = clamp(primaryS * 0.85, 0.42, 0.90)
  const secondaryL = clamp(Math.max(primaryL + 0.22, 0.80), 0.80, 0.92)

  return {
    primary: hslToHex(baseHue, primaryS, primaryL),
    secondary: hslToHex(secondaryHue, secondaryS, secondaryL),
  }
}

function isRussianVowel(ch: string): boolean {
  return 'аеиоуыэюя'.indexOf(ch) !== -1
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

  if (best.length < 2) {
    return FALLBACK_STEMS[hash % FALLBACK_STEMS.length]
  }

  let stem = best.replace(/(ий|ый|ой|ая|ое|ие|ые|ия|ие|ь|й)$/, '')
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

function buildMorphemeName(
  first: ElementDef,
  second: ElementDef,
  condition: Condition,
  hash1: number,
  hash2: number,
): string {
  const stemA = extractRussianStem(first.name, hash1)
  const stemB = extractRussianStem(second.name, hash2)
  const chosenStem = (hash1 & 1) === 0 ? stemA : stemB

  const endsWithVowel = isRussianVowel(chosenStem[chosenStem.length - 1])
  const suffix = endsWithVowel
    ? VOWEL_SUFFIXES[hash2 % VOWEL_SUFFIXES.length]
    : CONSONANT_SUFFIXES[hash2 % CONSONANT_SUFFIXES.length]
  const rootNoun = `${chosenStem}${suffix}`

  let candidate: string
  if (condition === 'gentle') {
    const prefix = GENTLE_PREFIXES[hash1 % GENTLE_PREFIXES.length]
    candidate = `${prefix} ${rootNoun}а`
  } else if (condition === 'impact') {
    const adj = IMPACT_ADJECTIVES[hash1 % IMPACT_ADJECTIVES.length]
    candidate = `${adj} ${rootNoun}`
  } else {
    const adj = CENTRIFUGE_ADJECTIVES[hash1 % CENTRIFUGE_ADJECTIVES.length]
    candidate = `${adj} ${rootNoun}`
  }

  if (/двойн/i.test(candidate)) {
    candidate = `Квант ${rootNoun}`
  }
  if (candidate.length > 22) {
    candidate = candidate.slice(0, 22).trim()
  }
  if (candidate.length < 2) {
    candidate = 'Квантон'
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

function buildFlavor(behavior: ElementBehavior, condition: Condition, hash: number): string {
  const behaviorFlavor = BEHAVIOR_FLAVORS[behavior]
  if (behavior !== 'neutral' && behaviorFlavor && (hash & 1) === 0) {
    return behaviorFlavor.slice(0, 64)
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
    name: buildMorphemeName(first, second, condition, hash1, hash2),
    code: buildCode(first, second, condition, hash2),
    shape,
    color_primary: colors.primary,
    color_secondary: colors.secondary,
    behavior,
    mass,
    gravity_scale,
    radius,
    flavor: buildFlavor(behavior, condition, hash2 >>> 3),
  }
}
