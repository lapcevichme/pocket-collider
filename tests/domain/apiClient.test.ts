import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createLeCodesTransport, generateClientId } from '../../app/src/domain/apiClient.ts'
import { makeElement } from './_helpers.ts'

const originalFetch = globalThis.fetch
const originalClearTimeout = globalThis.clearTimeout

afterEach(() => {
  globalThis.fetch = originalFetch
  globalThis.clearTimeout = originalClearTimeout
})

describe('generateClientId', () => {
  it('generates distinct UUID-like strings', () => {
    const a = generateClientId()
    const b = generateClientId()
    assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    assert.notEqual(a, b)
  })
})

describe('createLeCodesTransport', () => {
  it('sends POST /react with X-Client-Id, parses synchronous res.json(), and clears timeout timer', async () => {
    let capturedUrl = ''
    let capturedInit: Record<string, unknown> | undefined
    let clearedTimers = 0

    const realClearTimeout = globalThis.clearTimeout
    globalThis.clearTimeout = ((id: unknown) => {
      clearedTimers++
      return realClearTimeout(id as ReturnType<typeof setTimeout>)
    }) as typeof clearTimeout

    const payload = {
      key: 'огонь+уголь:impact',
      element: makeElement({ id: 'nitro', name: 'Нитроглицерин', code: 'Nt', behavior: 'unstable' }),
      is_first_discovery: true,
      cached: false,
      source: 'llm',
    }

    // Mimic LeCodes FetchResponse: NO res.ok, NO res.headers, SYNCHRONOUS res.json()
    globalThis.fetch = (async (url: string, init?: Record<string, unknown>) => {
      capturedUrl = url
      capturedInit = init
      return {
        status: 200,
        json: () => payload,
        text: () => JSON.stringify(payload),
      }
    }) as unknown as typeof fetch

    const transport = createLeCodesTransport({
      baseUrl: 'https://collider.example.com/api/v1/',
      clientId: 'client-1234',
      timeoutMs: 3800,
    })

    const res = await transport.react({
      a: 'Огонь',
      b: 'Уголь',
      condition: 'impact',
      lang: 'ru',
    })

    assert.equal(capturedUrl, 'https://collider.example.com/api/v1/react')
    assert.equal(capturedInit?.method, 'POST')
    const headers = capturedInit?.headers as Record<string, string>
    assert.equal(headers['Content-Type'], 'application/json')
    assert.equal(headers['X-Client-Id'], 'client-1234')
    assert.deepEqual(res, payload)
    assert.equal(clearedTimers, 1, 'Expected clearTimeout to run after fast response')
  })

  it('returns null on non-200 status without using res.ok', async () => {
    for (const status of [0, 400, 404, 429, 500, 503]) {
      globalThis.fetch = (async () => ({
        status,
        json: () => {
          throw new Error('should not parse body on non-200')
        },
        text: () => 'error',
      })) as unknown as typeof fetch

      const transport = createLeCodesTransport({
        baseUrl: 'https://collider.example.com/api/v1',
        clientId: 'client-1234',
      })
      const res = await transport.react({ a: 'Вода', b: 'Огонь', condition: 'gentle', lang: 'ru' })
      assert.equal(res, null)
    }
  })

  it('returns null when synchronous res.json() throws or fetch rejects', async () => {
    globalThis.fetch = (async () => ({
      status: 200,
      json: () => {
        throw new SyntaxError('Unexpected token')
      },
      text: () => '{bad json',
    })) as unknown as typeof fetch

    const transport = createLeCodesTransport({
      baseUrl: 'https://collider.example.com/api/v1',
      clientId: 'client-1234',
    })
    assert.equal(
      await transport.react({ a: 'Вода', b: 'Огонь', condition: 'gentle', lang: 'ru' }),
      null,
    )

    globalThis.fetch = (async () => {
      throw new Error('ECONNREFUSED')
    }) as unknown as typeof fetch

    assert.equal(
      await transport.react({ a: 'Вода', b: 'Огонь', condition: 'gentle', lang: 'ru' }),
      null,
    )
  })

  it('times out via Promise.race and returns null without hanging timers', async () => {
    globalThis.fetch = (async () => {
      // Never resolves
      return await new Promise(() => {})
    }) as unknown as typeof fetch

    const transport = createLeCodesTransport({
      baseUrl: 'https://collider.example.com/api/v1',
      clientId: 'client-1234',
      timeoutMs: 30,
    })

    const start = Date.now()
    const res = await transport.react({ a: 'Вода', b: 'Огонь', condition: 'gentle', lang: 'ru' })
    const elapsed = Date.now() - start

    assert.equal(res, null)
    assert.ok(elapsed < 500, `Expected fast timeout, took ${elapsed}ms`)
  })
})
