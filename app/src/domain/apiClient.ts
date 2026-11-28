// LeCodes fetch transport adapter for POST /api/v1/react.
// Pure TypeScript: zero external npm imports, uses only host globals fetch/setTimeout/clearTimeout.
// Note: LeCodes FetchResponse has NO .ok or .headers, and res.json() is synchronous.

import { API_DEFAULTS } from './constants'
import type { ReactApiRequest, ReactApiResponse, ReactionTransport } from './types'

export interface LeCodesFetchResponse {
  readonly status: number
  json<T = unknown>(): T
  text(): string
}

interface LeCodesFetchOptions {
  method?: string
  headers?: Record<string, string>
  body?: string
}

interface LeCodesHostGlobals {
  fetch?: (url: string, options?: LeCodesFetchOptions) => Promise<LeCodesFetchResponse>
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (id: unknown) => void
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

/**
 * Create a ReactionTransport backed by LeCodes global fetch with a strict Promise.race timeout.
 * Returns null on any network error, timeout, non-200 status, or JSON parse failure.
 */
export function createLeCodesTransport(config: {
  baseUrl: string
  clientId: string
  timeoutMs?: number
}): ReactionTransport {
  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/react`
  const timeoutMs = config.timeoutMs ?? API_DEFAULTS.TIMEOUT_MS

  async function fetchReact(request: ReactApiRequest): Promise<ReactApiResponse | null> {
    const host = globalThis as unknown as LeCodesHostGlobals
    const fetchFn =
      typeof fetch === 'function'
        ? (fetch as unknown as LeCodesHostGlobals['fetch'])
        : host.fetch
    const setTimeoutFn =
      typeof setTimeout === 'function'
        ? (setTimeout as unknown as LeCodesHostGlobals['setTimeout'])
        : host.setTimeout
    const clearTimeoutFn =
      typeof clearTimeout === 'function'
        ? (clearTimeout as unknown as LeCodesHostGlobals['clearTimeout'])
        : host.clearTimeout

    if (typeof fetchFn !== 'function') {
      console.log('[API] fetch unavailable on host')
      return null
    }

    console.log(`[API] POST ${endpoint} ${request.a}+${request.b}:${request.condition}`)

    let timerId: unknown = undefined

    const fetchSafe = async (): Promise<ReactApiResponse | null> => {
      try {
        const res = await fetchFn(endpoint, {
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
    }

    const timeoutPromise = new Promise<null>((resolve) => {
      if (typeof setTimeoutFn === 'function') {
        timerId = setTimeoutFn(() => {
          console.log(`[API] timeout after ${timeoutMs}ms`)
          resolve(null)
        }, timeoutMs)
      }
    })

    try {
      return await Promise.race([fetchSafe(), timeoutPromise])
    } finally {
      if (timerId !== undefined && typeof clearTimeoutFn === 'function') {
        clearTimeoutFn(timerId)
      }
    }
  }

  return {
    react: fetchReact,
  }
}
