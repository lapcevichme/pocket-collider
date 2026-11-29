import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as domainIndex from '../../app/src/domain/index.ts'
import { ROOT_DIR } from './_helpers.ts'

const DOMAIN_DIR = resolve(ROOT_DIR, 'app/src/domain')

const FORBIDDEN_SDK_GLOBALS = [
  'Scene2D',
  'Node2D',
  'Sprite',
  'Path2D',
  'Text2D',
  'Camera2D',
  'Physics2D',
  'Shape2D',
  'Texture2D',
  'AudioPlayer',
  'UIScreen',
  'UIWidget',
  'UIText',
  'UIBox',
  'UIButton',
  'localStorage',
  'device',
  'asset',
  'signal',
  'share',
  'fetchLocal',
]

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

describe('app/src/domain static constraints & CONTRACTS exports', () => {
  const tsFiles = readdirSync(DOMAIN_DIR).filter((f) => f.endsWith('.ts'))

  it('has all expected domain source files', () => {
    for (const expected of [
      'types.ts',
      'constants.ts',
      'normalize.ts',
      'fallback.ts',
      'graph.ts',
      'orders.ts',
      'mutators.ts',
      'progression.ts',
      'questCoach.ts',
      'apiClient.ts',
      'index.ts',
    ]) {
      assert.ok(tsFiles.includes(expected), `Missing ${expected} in app/src/domain/`)
    }
  })

  it('uses zero external npm imports, zero Intl/localeCompare, zero top-level await, and zero SDK globals', () => {
    for (const file of tsFiles) {
      const content = readFileSync(resolve(DOMAIN_DIR, file), 'utf8')
      const noComments = stripComments(content)

      // Check imports/re-exports: only relative './' or '../' allowed
      const importRegex = /(?:import|export)\s+(?:type\s+)?[\s\S]*?\s+from\s+['"]([^'"]+)['"]/g
      let match: RegExpExecArray | null
      while ((match = importRegex.exec(noComments)) !== null) {
        const spec = match[1]
        assert.ok(
          spec.startsWith('./') || spec.startsWith('../'),
          `Non-relative import "${spec}" in ${file}`,
        )
      }

      // Zero Intl / localeCompare
      assert.equal(/(?<!\.)\bIntl\b/.test(noComments), false, `Forbidden Intl usage in ${file}`)
      assert.equal(/\.localeCompare\b/.test(noComments), false, `Forbidden localeCompare in ${file}`)

      // Zero top-level await
      assert.equal(/^\s*await\b/m.test(noComments), false, `Forbidden top-level await in ${file}`)

      // Zero SDK globals (fetch/setTimeout/clearTimeout permitted only in apiClient.ts)
      for (const sym of FORBIDDEN_SDK_GLOBALS) {
        const re = new RegExp(`(?<!\\.)\\b${sym}\\b`)
        assert.equal(re.test(noComments), false, `Forbidden SDK global "${sym}" in ${file}`)
      }

      if (file !== 'apiClient.ts') {
        assert.equal(/(?<!\.)\bfetch\b/.test(noComments), false, `fetch used outside apiClient.ts in ${file}`)
        assert.equal(
          /(?<!\.)\b(?:setTimeout|clearTimeout)\b/.test(noComments),
          false,
          `timer used outside apiClient.ts in ${file}`,
        )
      }
    }
  })

  it('exports all runtime symbols promised in docs/CONTRACTS.md Section 2.1', () => {
    const requiredFunctions = [
      'getStarterElements',
      'getSuperArtifacts',
      'createReactionEngine',
      'createLeCodesTransport',
      'createProgressionEngine',
      'generateClientId',
      'normalizeName',
      'canonicalKey',
      'generateLocalFallback',
      'getCurrentOrder',
      'pickNextOrder',
      'getOrderById',
      'getPenaltyScenarioById',
      'resolvePenaltySynthesis',
      'evaluateOrderOffline',
      'judgeOrderWithFallback',
      'pickPerformanceEffect',
      'getOnboardingGoal',
      'getQuestCoachStep',
      'getMutatorById',
      'pickMutatorChoices',
    ]
    for (const fnName of requiredFunctions) {
      assert.equal(
        typeof (domainIndex as Record<string, unknown>)[fnName],
        'function',
        `index.ts missing exported function: ${fnName}`,
      )
    }

    assert.ok(domainIndex.STORAGE_KEYS)
    assert.ok(domainIndex.API_DEFAULTS)
    assert.ok(domainIndex.PHYSICS_CONSTANTS)
    assert.ok(domainIndex.RESONANCE_RULES)
    assert.ok(domainIndex.JUDGE_PATIENCE)
    assert.ok(Array.isArray(domainIndex.QUANTUM_ORDERS))
    assert.ok(domainIndex.PENALTY_SCENARIOS)
    assert.ok(Array.isArray(domainIndex.ROGUELIKE_MUTATORS))
  })
})
