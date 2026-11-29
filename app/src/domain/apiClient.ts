// LeCodes fetch transport adapter for POST /api/v1/react, /judge, and /scan.
// Pure TypeScript: zero external npm imports, uses only host globals fetch/setTimeout/clearTimeout/FormData.
// Note: LeCodes FetchResponse has NO .ok or .headers, and res.json() is synchronous.

import { API_DEFAULTS } from './constants'
import type {
  JudgeApiRequest,
  JudgeApiResponse,
  JudgeReactionTag,
  ReactApiRequest,
  ReactApiResponse,
  ReactionTransport,
  ScanApiResponse,
} from './types'

export interface LeCodesFetchResponse {
  readonly status: number
  json<T = unknown>(): T
  text(): string
}

interface LeCodesFetchOptions {
  method?: string
  headers?: Record<string, string>
  body?: unknown
}

interface LeCodesFormDataLike {
  append(name: string, value: unknown): void
}

interface LeCodesHostGlobals {
  fetch?: (url: string, options?: LeCodesFetchOptions) => Promise<LeCodesFetchResponse>
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (id: unknown) => void
  FormData?: new () => LeCodesFormDataLike
}

interface RawJudgePayload {
  score: number
  verdict: string
  reaction_tag: string
  resonance_bonus: number
  source?: 'llm' | 'server_fallback' | 'local_offline'
}

/**
 * Generate a pure-JS pseudo-UUID v4 string without relying on Node crypto or Web Crypto.
 */
export function generateClientId(): string {
  const hex = '0123456789abcdef'
  let out = ''
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      out += '-'
    } else if (i === 14) {
      out += '4'
    } else if (i === 19) {
      const r = Math.floor(Math.random() * 16)
      out += hex[(r & 0x3) | 0x8]
    } else {
      out += hex[Math.floor(Math.random() * 16)]
    }
  }
  return out
}

function resolveHostGlobals(): LeCodesHostGlobals {
  const host = globalThis as unknown as LeCodesHostGlobals
  return {
    fetch:
      typeof fetch === 'function'
        ? (fetch as unknown as LeCodesHostGlobals['fetch'])
        : host.fetch,
    setTimeout:
      typeof setTimeout === 'function'
        ? (setTimeout as unknown as LeCodesHostGlobals['setTimeout'])
        : host.setTimeout,
    clearTimeout:
      typeof clearTimeout === 'function'
        ? (clearTimeout as unknown as LeCodesHostGlobals['clearTimeout'])
        : host.clearTimeout,
    FormData:
      typeof FormData === 'function'
        ? (FormData as unknown as LeCodesHostGlobals['FormData'])
        : host.FormData,
  }
}

function normalizeReactionTag(rawTag: string): JudgeReactionTag | null {
  switch (rawTag) {
    case 'genius':
      return 'genius'
    case 'chaos':
    case 'chaotic':
      return 'chaos'
    case 'fail':
    case 'disaster':
      return 'fail'
    case 'meh':
      return 'meh'
    default:
      return null
  }
}

async function runWithTimeout<T>(
  timeoutMs: number,
  logTag: string,
  task: (fetchFn: NonNullable<LeCodesHostGlobals['fetch']>) => Promise<T | null>,
): Promise<T | null> {
  const globals = resolveHostGlobals()
  const fetchFn = globals.fetch
  if (typeof fetchFn !== 'function') {
    console.log(`[API] ${logTag} fetch unavailable on host`)
    return null
  }

  let timerId: unknown = undefined
  const timeoutPromise = new Promise<null>((resolve) => {
    if (typeof globals.setTimeout === 'function') {
      timerId = globals.setTimeout(() => {
        console.log(`[API] ${logTag} timeout after ${timeoutMs}ms`)
        resolve(null)
      }, timeoutMs)
    }
  })

  try {
    return await Promise.race([task(fetchFn), timeoutPromise])
  } finally {
    if (timerId !== undefined && typeof globals.clearTimeout === 'function') {
      globals.clearTimeout(timerId)
    }
  }
}

/**
 * Create a ReactionTransport backed by LeCodes global fetch with strict Promise.race timeouts.
 * Returns null on any network error, timeout, non-200 status, or JSON parse failure.
 */
export function createLeCodesTransport(config: {
  baseUrl: string
  clientId: string
  timeoutMs?: number
  judgeTimeoutMs?: number
  scanTimeoutMs?: number
}): ReactionTransport {
  const cleanBase = config.baseUrl.replace(/\/+$/, '')
  const reactEndpoint = `${cleanBase}/react`
  const judgeEndpoint = `${cleanBase}/judge`
  const scanEndpoint = `${cleanBase}/scan`
  const reactTimeoutMs = config.timeoutMs ?? API_DEFAULTS.TIMEOUT_MS
  const judgeTimeoutMs = config.judgeTimeoutMs ?? config.timeoutMs ?? API_DEFAULTS.JUDGE_TIMEOUT_MS
  const scanTimeoutMs = config.scanTimeoutMs ?? API_DEFAULTS.SCAN_TIMEOUT_MS

  async function fetchReact(request: ReactApiRequest): Promise<ReactApiResponse | null> {
    console.log(`[API] POST ${reactEndpoint} ${request.a}+${request.b}:${request.condition}`)
    return runWithTimeout<ReactApiResponse>(reactTimeoutMs, 'react', async (fetchFn) => {
      try {
        const res = await fetchFn(reactEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Id': config.clientId,
          },
          body: JSON.stringify(request),
        })

        if (!res || res.status !== 200) {
          console.log(`[API] non-200 status=${res ? res.status : 'null'}`)
          return null
        }

        // LeCodes FetchResponse.json() is synchronous (must not be awaited).
        const data = res.json<ReactApiResponse>()
        if (!data || typeof data !== 'object' || !data.element || typeof data.key !== 'string') {
          console.log('[API] invalid payload')
          return null
        }
        console.log(`[API] OK source=${data.source} element=${data.element.id} cached=${data.cached}`)
        return data
      } catch (err) {
        console.log(`[API] error: ${String(err)}`)
        return null
      }
    })
  }

  async function judgeOrder(request: JudgeApiRequest): Promise<JudgeApiResponse | null> {
    const payload: JudgeApiRequest = {
      order_id: request.order_id,
      order_text: request.order_text,
      element: request.element,
      lang: request.lang,
    }
    if (typeof request.attempt_number === 'number' && Number.isFinite(request.attempt_number)) {
      const rounded = Math.round(request.attempt_number)
      payload.attempt_number = rounded < 1 ? 1 : rounded > 20 ? 20 : rounded
    }
    if (Array.isArray(request.recent_verdicts) && request.recent_verdicts.length > 0) {
      const cleanVerdicts: string[] = []
      for (let i = 0; i < request.recent_verdicts.length; i += 1) {
        const v = request.recent_verdicts[i]
        if (typeof v === 'string' && v.trim().length > 0) {
          cleanVerdicts.push(v.trim())
        }
      }
      if (cleanVerdicts.length > 0) {
        payload.recent_verdicts = cleanVerdicts.slice(-5)
      }
    }
    if (typeof request.is_raw_starter === 'boolean') {
      payload.is_raw_starter = request.is_raw_starter
    }
    if (typeof request.is_duplicate === 'boolean') {
      payload.is_duplicate = request.is_duplicate
    }
    if (typeof request.mood_seed === 'number' && Number.isFinite(request.mood_seed)) {
      payload.mood_seed = Math.round(request.mood_seed)
    }

    console.log(
      `[API] POST ${judgeEndpoint} order=${payload.order_id} el=${payload.element.id} attempt=${payload.attempt_number ?? '-'}`,
    )
    return runWithTimeout<JudgeApiResponse>(judgeTimeoutMs, 'judge', async (fetchFn) => {
      try {
        const res = await fetchFn(judgeEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Id': config.clientId,
          },
          body: JSON.stringify(payload),
        })

        if (!res || res.status !== 200) {
          console.log(`[API] judge non-200 status=${res ? res.status : 'null'}`)
          return null
        }

        const data = res.json<RawJudgePayload>()
        if (
          !data ||
          typeof data !== 'object' ||
          typeof data.score !== 'number' ||
          !Number.isFinite(data.score) ||
          typeof data.verdict !== 'string' ||
          typeof data.reaction_tag !== 'string'
        ) {
          console.log('[API] judge invalid payload')
          return null
        }

        const normalizedTag = normalizeReactionTag(data.reaction_tag)
        if (!normalizedTag) {
          console.log(`[API] judge unknown reaction_tag=${data.reaction_tag}`)
          return null
        }

        const clampedScore = Math.max(0, Math.min(100, Math.round(data.score)))
        const resonanceBonus =
          typeof data.resonance_bonus === 'number' && Number.isFinite(data.resonance_bonus)
            ? data.resonance_bonus
            : Math.max(6, Math.min(30, Math.round(8 + (clampedScore / 100) * 20)))

        console.log(`[API] judge OK score=${data.score} tag=${normalizedTag}`)
        return {
          score: data.score,
          verdict: data.verdict,
          reaction_tag: normalizedTag,
          resonance_bonus: resonanceBonus,
          source: data.source,
        }
      } catch (err) {
        console.log(`[API] judge error: ${String(err)}`)
        return null
      }
    })
  }

  async function scanPhoto(photo: unknown): Promise<ScanApiResponse | null> {
    if (photo === null || photo === undefined) {
      return null
    }
    const FormDataCtor = resolveHostGlobals().FormData
    if (typeof FormDataCtor !== 'function') {
      console.log('[API] scan FormData unavailable on host')
      return null
    }

    const form = new FormDataCtor()
    form.append('file', photo)
    console.log(`[API] POST ${scanEndpoint}`)

    return runWithTimeout<ScanApiResponse>(scanTimeoutMs, 'scan', async (fetchFn) => {
      try {
        const res = await fetchFn(scanEndpoint, {
          method: 'POST',
          headers: {
            'X-Client-Id': config.clientId,
          },
          body: form,
        })

        if (!res || res.status !== 200) {
          console.log(`[API] scan non-200 status=${res ? res.status : 'null'}`)
          return null
        }

        const data = res.json<ScanApiResponse>()
        if (
          !data ||
          typeof data !== 'object' ||
          !data.element ||
          typeof data.element !== 'object' ||
          typeof data.element.id !== 'string' ||
          typeof data.element.name !== 'string'
        ) {
          console.log('[API] scan invalid payload')
          return null
        }
        console.log(`[API] scan OK element=${data.element.id}`)
        return data
      } catch (err) {
        console.log(`[API] scan error: ${String(err)}`)
        return null
      }
    })
  }

  return {
    react: fetchReact,
    judgeOrder,
    scanPhoto,
  }
}
