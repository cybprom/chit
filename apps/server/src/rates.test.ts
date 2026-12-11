import { describe, expect, it } from 'vitest'
import { FALLBACK, FRANKFURTER, RATES_MAX_AGE, ratesFrom, ratesResponse, type RatesCache } from './rates.ts'

const TODAY = '2026-12-11'
const YESTERDAY = '2026-12-10'

// Frankfurter v2: one row per quote, each with its own date; crypto and unknown codes mixed in.
const frankfurter = () => [
  { date: '2026-12-11', base: 'EUR', quote: 'CHF', rate: 0.931201987 },
  { date: '2026-12-10', base: 'EUR', quote: 'NGN', rate: 1508.2112 },
  { date: '2026-12-11', base: 'EUR', quote: 'JPY', rate: 163.94 },
  { date: '2026-12-10', base: 'EUR', quote: 'ADA', rate: 8.7402 },
  { date: '2026-12-11', base: 'EUR', quote: 'XXQ', rate: 2 },
  { date: '2026-12-11', base: 'EUR', quote: 'GBP', rate: -1 },
  { date: '2026-12-11', base: 'USD', quote: 'AUD', rate: 1.5 },
]

// fawazahmed0: one date for the whole table.
const fawaz = (date: string) => ({ date, eur: { chf: 0.938621987, ngn: 1650.4321, btc: 0.0000123, bad: -1 } })

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const down = () => new Response('down', { status: 503 })

// Answers each URL as told, and records what was asked; anything else is down.
const fetcher = (answers: { [url: string]: () => Response | Promise<Response> }) => {
  const asked: string[] = []
  const f = async (url: string): Promise<Response> => {
    asked.push(url)
    return answers[url]?.() ?? down()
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

describe('Frankfurter first (ADR-0006, 2026-12-11)', () => {
  it('reads the group currency’s rows: ISO codes only, upper case, six significant digits, each with its own date', async () => {
    const { f, asked } = fetcher({ [FRANKFURTER('EUR')]: () => ok(frankfurter()) })
    expect(await ratesFrom('EUR', TODAY, f)).toEqual({
      source: 'frankfurter',
      date: '2026-12-11',
      base: 'EUR',
      rates: { CHF: '0.931202', JPY: '163.94', NGN: '1508.21' },
      dates: { CHF: '2026-12-11', JPY: '2026-12-11', NGN: '2026-12-10' },
    })
    expect(asked).toEqual([FRANKFURTER('EUR')])
  })

  it('a malformed or empty answer counts as down', async () => {
    for (const body of [{ rates: [] }, [], [{ date: 'x', base: 'EUR', quote: 'CHF', rate: 1 }]]) {
      const { f, asked } = fetcher({ [FRANKFURTER('EUR')]: () => ok(body), [FALLBACK[0]('eur', TODAY)]: () => ok(fawaz(TODAY)) })
      expect((await ratesFrom('EUR', TODAY, f))?.source).toBe('fawazahmed0')
      expect(asked.slice(0, 2)).toEqual([FRANKFURTER('EUR'), FALLBACK[0]('eur', TODAY)])
    }
  })
})

describe('fawazahmed0 behind it, by dated URL: today, then the day before, each host in turn', () => {
  it('uses today’s file when it is out', async () => {
    const { f } = fetcher({ [FALLBACK[0]('eur', TODAY)]: () => ok(fawaz(TODAY)) })
    expect(await ratesFrom('EUR', TODAY, f)).toEqual({ source: 'fawazahmed0', date: TODAY, base: 'EUR', rates: { CHF: '0.938622', NGN: '1650.43' } })
  })

  it('before today’s file is published, falls back to the previous day’s, trying both hosts for each', async () => {
    const { f, asked } = fetcher({ [FALLBACK[1]('eur', YESTERDAY)]: () => ok(fawaz(YESTERDAY)) })
    expect((await ratesFrom('EUR', TODAY, f))?.date).toBe(YESTERDAY)
    expect(asked).toEqual([FRANKFURTER('EUR'), FALLBACK[0]('eur', TODAY), FALLBACK[1]('eur', TODAY), FALLBACK[0]('eur', YESTERDAY), FALLBACK[1]('eur', YESTERDAY)])
  })

  it('across a month and a year', async () => {
    const { f, asked } = fetcher({})
    await ratesFrom('EUR', '2027-01-01', f)
    expect(asked).toContain(FALLBACK[0]('eur', '2026-12-31'))
  })

  it('is undefined when every source fails, and refuses a code outside the table without asking', async () => {
    const { f } = fetcher({})
    expect(await ratesFrom('EUR', TODAY, f)).toBeUndefined()
    const none = fetcher({})
    expect(await ratesFrom('XXQ', TODAY, none.f)).toBeUndefined()
    expect(await ratesFrom('eur', TODAY, none.f)).toBeUndefined()
    expect(none.asked).toEqual([])
  })

  it('a throwing fetch is a failure like any other', async () => {
    const asked: string[] = []
    const f = async (url: string): Promise<Response> => {
      asked.push(url)
      if (url === FRANKFURTER('EUR')) throw new Error('offline')
      return url === FALLBACK[0]('eur', TODAY) ? ok(fawaz(TODAY)) : down()
    }
    expect((await ratesFrom('EUR', TODAY, f))?.source).toBe('fawazahmed0')
  })
})

describe('GET /rates/:code, cached at the edge', () => {
  const request = (path: string) => new Request(`https://sync.example${path}`)

  it('answers from the sources once, then from the cache', async () => {
    const { f, asked } = fetcher({ [FRANKFURTER('EUR')]: () => ok(frankfurter()) })
    const cache = memoryCache()
    const first = await ratesResponse(request('/rates/EUR'), TODAY, f, cache)
    expect(first?.status).toBe(200)
    expect(first?.headers.get('cache-control')).toBe(`public, max-age=${RATES_MAX_AGE}`)
    expect(first?.headers.get('access-control-allow-origin')).toBe('*')
    expect(await first?.json()).toMatchObject({ source: 'frankfurter', base: 'EUR' })
    const second = await ratesResponse(request('/rates/EUR'), TODAY, f, cache)
    expect(await second?.json()).toMatchObject({ source: 'frankfurter' })
    expect(asked).toHaveLength(1)
  })

  it('says 502 when nothing answers, caching nothing; 404 for an unknown code; undefined for other paths', async () => {
    const { f } = fetcher({})
    const cache = memoryCache()
    expect((await ratesResponse(request('/rates/GBP'), TODAY, f, cache))?.status).toBe(502)
    expect(cache.held.size).toBe(0)
    expect((await ratesResponse(request('/rates/XXQ'), TODAY, f, cache))?.status).toBe(404)
    expect(await ratesResponse(request('/g/abc'), TODAY, f, cache)).toBeUndefined()
    expect(await ratesResponse(new Request('https://sync.example/rates/EUR', { method: 'POST' }), TODAY, f, cache)).toBeUndefined()
  })
})
