import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { API_DEFAULTS, STORAGE_KEYS } from '../../app/src/domain/constants.ts'
import { createLeCodesTransport, generateClientId } from '../../app/src/domain/apiClient.ts'
import { makeElement } from './_helpers.ts'

const originalFetch = globalThis.fetch
const originalClearTimeout = globalThis.clearTimeout
const originalFormData = globalThis.FormData

afterEach(() => {
  globalThis.fetch = originalFetch
  globalThis.clearTimeout = originalClearTimeout
  globalThis.FormData = originalFormData
})

describe('V5 constants', () => {
  it('uses V5 storage key and judge/scan API timeouts', () => {
    assert.equal(STORAGE_KEYS.PROGRESS, 'pocket_collider_v5:progress')
    assert.equal(STORAGE_KEYS.CLIENT_ID, 'pocket_collider_v1:client_id')
    assert.equal(STORAGE_KEYS.SETTINGS, 'pocket_collider_v1:settings')
    assert.equal(API_DEFAULTS.JUDGE_TIMEOUT_MS, 3800)
    assert.equal(API_DEFAULTS.SCAN_TIMEOUT_MS, 9500)
  })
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

  it('judgeOrder sends POST /judge, normalizes chaotic/disaster tags, fast-fallbacks on 404, and times out', async () => {
    let capturedUrl = ''
    let clearedTimers = 0
    const realClearTimeout = globalThis.clearTimeout
    globalThis.clearTimeout = ((id: unknown) => {
      clearedTimers++
      return realClearTimeout(id as ReturnType<typeof setTimeout>)
    }) as typeof clearTimeout

    const judgePayload = {
      score: 91,
      verdict: 'Гениально, даже кот замолчал!',
      reaction_tag: 'genius',
      resonance_bonus: 26,
      source: 'llm',
    }

    globalThis.fetch = (async (url: string) => {
      capturedUrl = url
      return {
        status: 200,
        json: () => judgePayload,
        text: () => JSON.stringify(judgePayload),
      }
    }) as unknown as typeof fetch

    const transport = createLeCodesTransport({
      baseUrl: 'https://collider.example.com/api/v1/',
      clientId: 'client-judge',
      judgeTimeoutMs: 5000,
    })

    const el = makeElement({ id: 'espresso', name: 'Эспрессо', code: 'Es', behavior: 'chain_spark' })
    const okRes = await transport.judgeOrder?.({
      order_id: 'ord_01_monday',
      order_text: 'Пережить понедельник без кофе',
      element: el,
      lang: 'ru',
    })
    assert.equal(capturedUrl, 'https://collider.example.com/api/v1/judge')
    assert.deepEqual(okRes, judgePayload)
    assert.equal(clearedTimers, 1)

    // Normalize live Railway 'chaotic' -> 'chaos' and 'disaster' -> 'fail' (+ default resonance_bonus)
    globalThis.fetch = (async () => ({
      status: 200,
      json: () => ({
        score: 70,
        verdict: 'Полный хаос, но сработало!',
        reaction_tag: 'chaotic',
        source: 'llm',
      }),
      text: () => '',
    })) as unknown as typeof fetch
    const chaoticRes = await transport.judgeOrder?.({
      order_id: 'ord_02_spider',
      order_text: 'Паук на кухне',
      element: el,
      lang: 'ru',
    })
    assert.equal(chaoticRes?.reaction_tag, 'chaos')
    assert.equal(chaoticRes?.resonance_bonus, 22)

    globalThis.fetch = (async () => ({
      status: 200,
      json: () => ({
        score: 12,
        verdict: 'Кухня сгорела.',
        reaction_tag: 'disaster',
        resonance_bonus: 10,
        source: 'server_fallback',
      }),
      text: () => '',
    })) as unknown as typeof fetch
    const disasterRes = await transport.judgeOrder?.({
      order_id: 'ord_02_spider',
      order_text: 'Паук на кухне',
      element: el,
      lang: 'ru',
    })
    assert.equal(disasterRes?.reaction_tag, 'fail')
    assert.equal(disasterRes?.resonance_bonus, 10)

    // 404 must return null immediately without waiting 5000ms timeout
    globalThis.fetch = (async () => ({
      status: 404,
      json: () => {
        throw new Error('404')
      },
      text: () => 'Not Found',
    })) as unknown as typeof fetch

    const start404 = Date.now()
    const notFoundRes = await transport.judgeOrder?.({
      order_id: 'ord_01_monday',
      order_text: 'Пережить понедельник без кофе',
      element: el,
      lang: 'ru',
    })
    const elapsed404 = Date.now() - start404
    assert.equal(notFoundRes, null)
    assert.ok(elapsed404 < 100, `Expected immediate 404 fallback, took ${elapsed404}ms`)

    // Timeout race
    globalThis.fetch = (async () => await new Promise(() => {})) as unknown as typeof fetch
    const slowTransport = createLeCodesTransport({
      baseUrl: 'https://collider.example.com/api/v1',
      clientId: 'client-judge',
      judgeTimeoutMs: 30,
    })
    const startTimeout = Date.now()
    const timeoutRes = await slowTransport.judgeOrder?.({
      order_id: 'ord_01_monday',
      order_text: 'Пережить понедельник без кофе',
      element: el,
      lang: 'ru',
    })
    const elapsedTimeout = Date.now() - startTimeout
    assert.equal(timeoutRes, null)
    assert.ok(elapsedTimeout < 500, `Expected fast judge timeout, took ${elapsedTimeout}ms`)

    // Context forwarding & defensive clamping (attempt_number 1..20, recent_verdicts max 5)
    let capturedJudgeBody = ''
    globalThis.fetch = (async (_url: string, init?: Record<string, unknown>) => {
      capturedJudgeBody = String(init?.body ?? '')
      return {
        status: 200,
        json: () => judgePayload,
        text: () => JSON.stringify(judgePayload),
      }
    }) as unknown as typeof fetch

    await transport.judgeOrder?.({
      order_id: 'ord_03_cheat_scanner',
      order_text: 'Что на столе?',
      element: el,
      lang: 'ru',
      attempt_number: 99,
      recent_verdicts: ['v1', 'v2', 'v3', 'v4', 'v5', 'v6'],
      is_raw_starter: false,
      is_duplicate: true,
      mood_seed: 7,
    })
    const parsedJudgeBody = JSON.parse(capturedJudgeBody) as Record<string, unknown>
    assert.equal(parsedJudgeBody.attempt_number, 20)
    assert.deepEqual(parsedJudgeBody.recent_verdicts, ['v2', 'v3', 'v4', 'v5', 'v6'])
    assert.equal(parsedJudgeBody.is_raw_starter, false)
    assert.equal(parsedJudgeBody.is_duplicate, true)
    assert.equal(parsedJudgeBody.mood_seed, 7)
  })

  it('scanPhoto uploads FormData with "file" field to POST /scan, preserves detected_object, handles missing FormData, 404, and timeout', async () => {
    class MockFormData {
      public entries: Array<[string, unknown]> = []
      append(name: string, value: unknown): void {
        this.entries.push([name, value])
      }
    }
    globalThis.FormData = MockFormData as unknown as typeof FormData

    let capturedUrl = ''
    let capturedBody: unknown
    const scannedEl = makeElement({ id: 'office_mug', name: 'Кружка', code: 'Mk' })

    globalThis.fetch = (async (url: string, init?: Record<string, unknown>) => {
      capturedUrl = url
      capturedBody = init?.body
      return {
        status: 200,
        json: () => ({ element: scannedEl, detected_object: 'Керамическая кружка', source: 'vision_llm' }),
        text: () => JSON.stringify({ element: scannedEl, detected_object: 'Керамическая кружка', source: 'vision_llm' }),
      }
    }) as unknown as typeof fetch

    const transport = createLeCodesTransport({
      baseUrl: 'https://collider.example.com/api/v1',
      clientId: 'client-scan',
    })

    const fakeBlob = { size: 123, type: 'image/jpeg' }
    const scanOk = await transport.scanPhoto?.(fakeBlob)
    assert.equal(capturedUrl, 'https://collider.example.com/api/v1/scan')
    assert.ok(capturedBody instanceof MockFormData)
    assert.deepEqual((capturedBody as MockFormData).entries, [['file', fakeBlob]])
    assert.deepEqual(scanOk, {
      element: scannedEl,
      detected_object: 'Керамическая кружка',
      source: 'vision_llm',
    })

    // Missing FormData -> immediate null
    globalThis.FormData = undefined as unknown as typeof FormData
    assert.equal(await transport.scanPhoto?.(fakeBlob), null)

    // Restore FormData and verify 404 fast-fallback + timeout
    globalThis.FormData = MockFormData as unknown as typeof FormData
    globalThis.fetch = (async () => ({
      status: 404,
      json: () => ({}),
      text: () => 'not found',
    })) as unknown as typeof fetch
    assert.equal(await transport.scanPhoto?.(fakeBlob), null)

    globalThis.fetch = (async () => await new Promise(() => {})) as unknown as typeof fetch
    const fastTimeoutTransport = createLeCodesTransport({
      baseUrl: 'https://collider.example.com/api/v1',
      clientId: 'client-scan',
      scanTimeoutMs: 30,
    })
    const start = Date.now()
    const timedOut = await fastTimeoutTransport.scanPhoto?.(fakeBlob)
    assert.equal(timedOut, null)
    assert.ok(Date.now() - start < 500)
  })
})
