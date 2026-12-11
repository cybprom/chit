// Today's rates for a group's currency, proxied from a CC0 feed (fawazahmed0/exchange-api) and
// cached at the edge. The app only suggests them: a person can change the rate, and the one
// saved is frozen into the expense (ADR-0006, amendment 2026-12-11).
import { CURRENCIES, decimalOf, ratioOf } from 'chit-ledger'

// The feed asks clients to fall back to its second host when the first fails.
export const FEEDS: readonly [(code: string) => string, (code: string) => string] = [
  (code) => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${code}.min.json`,
  (code) => `https://latest.currency-api.pages.dev/v1/currencies/${code}.min.json`,
]

// The feed updates daily; six hours keeps the edge near it without asking it per request.
export const RATES_MAX_AGE = 6 * 60 * 60

// `rates`: 1 `base` = rates[code] of code, a decimal to six significant digits.
export type Rates = { readonly date: string; readonly base: string; readonly rates: { readonly [code: string]: string } }

const KNOWN = new Set(CURRENCIES)
const DATE = /^\d{4}-\d{2}-\d{2}$/

const read = (body: unknown, code: string): Rates | undefined => {
  if (typeof body !== 'object' || body === null) return undefined
  const { date } = body as { date?: unknown }
  const table = (body as { [k: string]: unknown })[code.toLowerCase()]
  if (typeof date !== 'string' || !DATE.test(date) || typeof table !== 'object' || table === null) return undefined
  const rates: { [code: string]: string } = {}
  for (const [key, value] of Object.entries(table).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const to = key.toUpperCase()
    if (to === code || !KNOWN.has(to) || typeof value !== 'number' || !Number.isFinite(value)) continue
    const ratio = ratioOf(String(value))
    if (ratio !== undefined) rates[to] = decimalOf(ratio)
  }
  return { date, base: code, rates }
}

export async function ratesFrom(code: string, fetcher: (url: string) => Promise<Response>): Promise<Rates | undefined> {
  if (!KNOWN.has(code)) return undefined
  for (const feed of FEEDS) {
    try {
      const response = await fetcher(feed(code.toLowerCase()))
      if (!response.ok) continue
      const rates = read(await response.json(), code)
      if (rates !== undefined) return rates
    } catch {
      // The next feed.
    }
  }
  return undefined
}

export type RatesCache = { match(key: string): Promise<Response | undefined>; put(key: string, response: Response): Promise<void> }

const PATH = /^\/rates\/([A-Za-z]{3})$/
const HEADERS = { 'access-control-allow-origin': '*' }

// Undefined for any request that is not GET /rates/:code, which the Worker routes elsewhere.
export async function ratesResponse(request: Request, fetcher: (url: string) => Promise<Response>, cache: RatesCache): Promise<Response | undefined> {
  const code = request.method === 'GET' ? PATH.exec(new URL(request.url).pathname)?.[1] : undefined
  if (code === undefined) return undefined
  if (!KNOWN.has(code)) return new Response('unknown currency', { status: 404, headers: HEADERS })
  const key = new URL(`/rates/${code}`, request.url).toString()
  const held = await cache.match(key)
  if (held !== undefined) return held
  const rates = await ratesFrom(code, fetcher)
  if (rates === undefined) return new Response('no rates', { status: 502, headers: HEADERS })
  const response = new Response(JSON.stringify(rates), { headers: { ...HEADERS, 'content-type': 'application/json', 'cache-control': `public, max-age=${RATES_MAX_AGE}` } })
  await cache.put(key, response.clone())
  return response
}
