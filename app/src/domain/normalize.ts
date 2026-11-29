// Canonical name normalization and reaction key construction.
// Pure TypeScript: zero external npm imports, zero LeCodes SDK globals, no Intl.
// Must remain 100% identical to backend/app/normalize.py (docs/CONTRACTS.md Section 5).

import type { Condition } from './types'

function normalizeBasic(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
}

/**
 * Normalize an element name or identifier using Russian alchemy canonicalization rules:
 * trim, lowercase, replace 'ё' with 'е', collapse whitespace, and apply synonym map.
 */
export function normalizeName(raw: string, synonyms?: Record<string, string>): string {
  const base = normalizeBasic(raw)
  if (!base || !synonyms) {
    return base
  }

  if (Object.prototype.hasOwnProperty.call(synonyms, base)) {
    return normalizeBasic(synonyms[base])
  }

  const keys = Object.keys(synonyms)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    if (normalizeBasic(key) === base) {
      return normalizeBasic(synonyms[key])
    }
  }

  return base
}

/**
 * Build a symmetric canonical recipe key `${first}+${second}:${condition}`.
 * Uses Unicode code-point comparison instead of localeCompare (Intl is absent on Android).
 */
export function canonicalKey(
  aNameOrId: string,
  bNameOrId: string,
  condition: Condition,
  synonyms?: Record<string, string>,
): string {
  const na = normalizeName(aNameOrId, synonyms)
  const nb = normalizeName(bNameOrId, synonyms)
  const cmp = na < nb ? -1 : na > nb ? 1 : 0
  const first = cmp <= 0 ? na : nb
  const second = cmp <= 0 ? nb : na
  return `${first}+${second}:${condition}`
}

/**
 * Truncate a display label to at most `maxChars` Unicode characters,
 * trimming surrounding whitespace and appending '…' when shortened.
 */
export function truncateLabel(text: string, maxChars: number): string {
  if (!text) return ''
  const trimmed = text.trim()
  const limit = Math.max(1, Math.floor(maxChars))
  const chars = Array.from(trimmed)
  if (chars.length <= limit) return trimmed
  if (limit === 1) return '…'
  return `${chars.slice(0, limit - 1).join('').trimEnd()}…`
}
