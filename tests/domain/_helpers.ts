import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ElementDef, SeedGraphData } from '../../app/src/domain/types.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT_DIR = resolve(HERE, '../..')

export function loadSeedGraph(): SeedGraphData {
  const raw = readFileSync(resolve(ROOT_DIR, 'app/data/seed_graph.json'), 'utf8')
  return JSON.parse(raw) as SeedGraphData
}

export function loadElementSchema(): Record<string, unknown> {
  const raw = readFileSync(resolve(ROOT_DIR, 'shared/element.schema.json'), 'utf8')
  return JSON.parse(raw) as Record<string, unknown>
}

const REQUIRED_KEYS = [
  'id',
  'name',
  'code',
  'shape',
  'color_primary',
  'color_secondary',
  'behavior',
  'mass',
  'gravity_scale',
  'radius',
  'flavor',
] as const

const SHAPES = new Set(['orb', 'hex', 'crystal', 'ring', 'star', 'core', 'wave'])
const BEHAVIORS = new Set([
  'neutral',
  'gravity_well',
  'repel',
  'orbit',
  'unstable',
  'chain_spark',
  'time_slow',
])

export function validateElementAgainstSchema(el: unknown): string[] {
  const errors: string[] = []
  if (!el || typeof el !== 'object' || Array.isArray(el)) {
    return ['element must be a plain object']
  }

  const obj = el as Record<string, unknown>
  for (const key of REQUIRED_KEYS) {
    if (!(key in obj)) {
      errors.push(`missing required field: ${key}`)
    }
  }
  for (const key of Object.keys(obj)) {
    if (!(REQUIRED_KEYS as readonly string[]).includes(key)) {
      errors.push(`unexpected additionalProperty: ${key}`)
    }
  }

  if (typeof obj.id !== 'string' || !/^[a-z0-9_]{2,32}$/.test(obj.id)) {
    errors.push(`invalid id: ${String(obj.id)}`)
  }
  if (typeof obj.name !== 'string' || obj.name.length < 2 || obj.name.length > 22) {
    errors.push(`invalid name length: ${String(obj.name)}`)
  }
  if (typeof obj.code !== 'string' || !/^[A-Z][a-zA-Z0-9]{0,2}$/.test(obj.code)) {
    errors.push(`invalid code: ${String(obj.code)}`)
  }
  if (typeof obj.shape !== 'string' || !SHAPES.has(obj.shape)) {
    errors.push(`invalid shape: ${String(obj.shape)}`)
  }
  if (typeof obj.color_primary !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(obj.color_primary)) {
    errors.push(`invalid color_primary: ${String(obj.color_primary)}`)
  }
  if (typeof obj.color_secondary !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(obj.color_secondary)) {
    errors.push(`invalid color_secondary: ${String(obj.color_secondary)}`)
  }
  if (typeof obj.behavior !== 'string' || !BEHAVIORS.has(obj.behavior)) {
    errors.push(`invalid behavior: ${String(obj.behavior)}`)
  }
  if (typeof obj.mass !== 'number' || !Number.isFinite(obj.mass) || obj.mass < 0.3 || obj.mass > 4.0) {
    errors.push(`invalid mass: ${String(obj.mass)}`)
  }
  if (
    typeof obj.gravity_scale !== 'number' ||
    !Number.isFinite(obj.gravity_scale) ||
    obj.gravity_scale < -0.5 ||
    obj.gravity_scale > 1.5
  ) {
    errors.push(`invalid gravity_scale: ${String(obj.gravity_scale)}`)
  }
  if (typeof obj.radius !== 'number' || !Number.isInteger(obj.radius) || obj.radius < 18 || obj.radius > 34) {
    errors.push(`invalid radius: ${String(obj.radius)}`)
  }
  if (typeof obj.flavor !== 'string' || obj.flavor.length > 64) {
    errors.push(`invalid flavor: ${String(obj.flavor)}`)
  }

  return errors
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) {
    return { h: 0, s: 0, l }
  }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r) {
    h = (g - b) / d + (g < b ? 6 : 0)
  } else if (max === g) {
    h = (b - r) / d + 2
  } else {
    h = (r - g) / d + 4
  }
  return { h: h * 60, s, l }
}

export function makeElement(overrides: Partial<ElementDef> = {}): ElementDef {
  return {
    id: 'test_elem',
    name: 'Тест',
    code: 'Ts',
    shape: 'orb',
    color_primary: '#60A5FA',
    color_secondary: '#DBEAFE',
    behavior: 'neutral',
    mass: 1.0,
    gravity_scale: 0.5,
    radius: 22,
    flavor: 'Тестовый элемент.',
    ...overrides,
  }
}
