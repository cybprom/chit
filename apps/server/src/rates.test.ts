import { describe, expect, it } from 'vitest'
import { FEEDS, RATES_MAX_AGE, ratesFrom, ratesResponse, type RatesCache } from './rates.ts'

const feed = (date = '2026-12-10') => ({
  date,
  eur: { chf: 0.938621987, ngn: 1650.4321, gbp: 0.85, btc: 0.0000123, xau: 0.0005, usd: 1.0843, jpy: 163.94, bad: -1, nan: 'x' },
})

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

// Answers each feed URL as told, and records what was asked.
const fetcher = (answers: { [url: string]: () => Response | Promise<Response> }) => {
  const asked: string[] = []
  const f = async (url: string): Promise<Response> => {
    asked.push(url)
    const answer = answers[url]
    if (answer === undefined) throw new Error(`unexpected ${url}`)
    return answer()
  }
  return { f, asked }
}

const memoryCache = (): RatesCache & { readonly held: Map<string, Response> } => {
  const held = new Map<string, Response>()
  return {
    held,
    match: async (key) => held.get(key)?.clone(),
    put: async (key, response) => {
      held.set(key, response.clone())
    },
  }
}

describe('the rate table, from the CC0 feed (ADR-0006, 2026-12-11)', () => {
  it('reads the group currency’s table: ISO codes only, upper case, decimals to six significant digits, the feed’s date', async () => {
    const { f, asked } = fetcher({ [FEEDS[0]('eur')]: () => ok(feed()) })
    expect(await ratesFrom('EUR', f)).toEqual({
      date: '2026-12-10',
      base: 'EUR',
      rates: { CHF: '0.938622', GBP: '0.85', JPY: '163.94', NGN: '1650.43', USD: '1.0843' },
    })
    expect(asked).toEqual([FEEDS[0]('eur')])
  })

  it('falls back to the second feed when the first fails, answers wrong, or is malformed', async () => {
    for (const first of [() => new Response('down', { status: 503 }), () => ok({ nope: true }), () => new Response('{', { status: 200 }), () => Promise.reject(new Error('offline'))]) {
      const { f, asked } = fetcher({ [FEEDS[0]('eur')]: first, [FEEDS[1]('eur')]: () => ok(feed('2026-12-09')) })
      expect((await ratesFrom('EUR', f))?.date).toBe('2026-12-09')
      expect(asked).toEqual([FEEDS[0]('eur'), FEEDS[1]('eur')])
    }
  })

  it('is undefined when both feeds fail, and refuses a code outside the table without asking', async () => {
    const { f } = fetcher({ [FEEDS[0]('eur')]: () => new Response('', { status: 500 }), [FEEDS[1]('eur')]: () => new Response('', { status: 500 }) })
    expect(await ratesFrom('EUR', f)).toBeUndefined()
    const none = fetcher({})
    expect(await ratesFrom('XXQ', none.f)).toBeUndefined()
    expect(await ratesFrom('eur', none.f)).toBeUndefined()
    expect(none.asked).toEqual([])
  })
})

describe('GET /rates/:code, cached at the edge', () => {
  const request = (path: string) => new Request(`https://sync.example${path}`)

  it('answers from the feed once, then from the cache, with an age the app can trust', async () => {
    const { f, asked } = fetcher({ [FEEDS[0]('eur')]: () => ok(feed()) })
    const cache = memoryCache()
    const first = await ratesResponse(request('/rates/EUR'), f, cache)
    expect(first?.status).toBe(200)
    expect(first?.headers.get('cache-control')).toBe(`public, max-age=${RATES_MAX_AGE}`)
    expect(first?.headers.get('access-control-allow-origin')).toBe('*')
    expect(await first?.json()).toMatchObject({ date: '2026-12-10', base: 'EUR' })
    const second = await ratesResponse(request('/rates/EUR'), f, cache)
    expect(await second?.json()).toMatchObject({ date: '2026-12-10' })
    expect(asked).toHaveLength(1)
  })

  it('says 502 when no feed answers, caching nothing; 404 for an unknown code; undefined for other paths', async () => {
    const down = fetcher({ [FEEDS[0]('gbp')]: () => new Response('', { status: 500 }), [FEEDS[1]('gbp')]: () => new Response('', { status: 500 }) })
    const cache = memoryCache()
    expect((await ratesResponse(request('/rates/GBP'), down.f, cache))?.status).toBe(502)
    expect(cache.held.size).toBe(0)
    expect((await ratesResponse(request('/rates/XXQ'), down.f, cache))?.status).toBe(404)
    expect(await ratesResponse(request('/g/abc'), down.f, cache)).toBeUndefined()
    expect(await ratesResponse(new Request('https://sync.example/rates/EUR', { method: 'POST' }), down.f, cache)).toBeUndefined()
  })
})
