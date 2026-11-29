import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { canonicalKey, normalizeName, truncateLabel } from '../../app/src/domain/normalize.ts'

describe('normalizeName', () => {
  it('trims, lowercases, replaces ё/Ё with е, and collapses whitespace', () => {
    assert.equal(normalizeName('  Чёрная   Дыра \t\n '), 'черная дыра')
    assert.equal(normalizeName('ЁЖИК   в   ТУМАНЕ'), 'ежик в тумане')
    assert.equal(normalizeName('   ОГОНЁК  '), 'огонек')
  })

  it('maps synonyms after normalization and supports normalized synonym keys', () => {
    const synonyms = {
      'водяной пар': 'пар',
      'магма': 'лава',
      'огонёк': 'огонь',
      '  Лёд ': 'лед',
    }
    assert.equal(normalizeName('  ВОДЯНОЙ   ПАР ', synonyms), 'пар')
    assert.equal(normalizeName('Магма', synonyms), 'лава')
    assert.equal(normalizeName('Огонёк', synonyms), 'огонь')
    assert.equal(normalizeName('Лёд', synonyms), 'лед')
    assert.equal(normalizeName('Уголь', synonyms), 'уголь')
  })
})

describe('canonicalKey', () => {
  it('is symmetric for a+b and b+a', () => {
    const syn = { 'водяной пар': 'пар', 'магма': 'лава' }
    assert.equal(
      canonicalKey('Вода', 'Огонь', 'gentle', syn),
      canonicalKey('Огонь', 'Вода', 'gentle', syn),
    )
    assert.equal(
      canonicalKey('Водяной   Пар', 'Магма', 'impact', syn),
      canonicalKey('ЛАВА', 'Пар', 'impact', syn),
    )
  })

  it('sorts pairs by Unicode code point without localeCompare', () => {
    // After ё -> е replacement: "еж" (U+0435) comes BEFORE "ж" (U+0436).
    // If ё (U+0451) were sorted before replacement, "ж" would incorrectly come first.
    assert.equal(canonicalKey('ж', 'Ёж', 'gentle'), 'еж+ж:gentle')
    assert.equal(canonicalKey('Ёж', 'ж', 'gentle'), 'еж+ж:gentle')

    // ASCII comes before Cyrillic in Unicode code points
    assert.equal(canonicalKey('яблоко', 'alpha', 'centrifuge'), 'alpha+яблоко:centrifuge')

    // Cyrillic ordering consistency across conditions
    assert.equal(canonicalKey('Уголь', 'Вода', 'centrifuge'), 'вода+уголь:centrifuge')
    assert.equal(canonicalKey('Огонь', 'Водород', 'impact'), 'водород+огонь:impact')
  })

  it('handles self-reactions cleanly', () => {
    assert.equal(canonicalKey('  Уголь ', 'уголь', 'gentle'), 'уголь+уголь:gentle')
    assert.equal(canonicalKey('Уголь', 'УГОЛЬ', 'impact'), 'уголь+уголь:impact')
  })
})

describe('truncateLabel', () => {
  it('returns empty string for empty or whitespace-only input', () => {
    assert.equal(truncateLabel('', 10), '')
    assert.equal(truncateLabel('   \t\n ', 10), '')
  })

  it('keeps short strings and exact-boundary strings intact while trimming whitespace', () => {
    assert.equal(truncateLabel('  Вода  ', 10), 'Вода')
    assert.equal(truncateLabel('  Плазма  ', 6), 'Плазма')
    assert.equal(truncateLabel('Кот', 3), 'Кот')
  })

  it('truncates long Cyrillic labels cleanly without trailing space before ellipsis', () => {
    assert.equal(truncateLabel('Карстовая Воронка', 10), 'Карстовая…')
    assert.equal(truncateLabel('Карстовая Воронка', 11), 'Карстовая…')
    assert.equal(truncateLabel('Карстовая Воронка', 17), 'Карстовая Воронка')
    assert.equal(truncateLabel('Сингулярный Алхимик', 14), 'Сингулярный А…')
  })

  it('handles emoji and multi-byte Unicode without splitting surrogate pairs', () => {
    assert.equal(truncateLabel('🔥🚀✨Плазма', 4), '🔥🚀✨…')
    assert.equal(truncateLabel('  ◎ Грави-ядро  ', 8), '◎ Грави…')
  })

  it('handles maxChars=1 and smaller limits', () => {
    assert.equal(truncateLabel('Вода', 1), '…')
    assert.equal(truncateLabel('Вода', 0), '…')
    assert.equal(truncateLabel('Вода', -3), '…')
    assert.equal(truncateLabel('А', 1), 'А')
    assert.equal(truncateLabel('🔥', 1), '🔥')
  })
})
