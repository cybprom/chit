// Today's rates for a group's currency, cached at the edge. Frankfurter first (central-bank
// reference rates, blended); fawazahmed0's CC0 feed behind it, by dated URL, since jsDelivr
// may serve @latest for up to seven days. The app only suggests them: a person can change the
// rate, and the one saved is frozen into the expense (ADR-0006, amendment 2026-12-11).
import { CURRENCIES, decimalOf, ratioOf } from 'chit-ledger'

export const FRANKFURTER = (code: string): string => `https://api.frankfurter.dev/v2/rates?base=${code}`

// The feed asks clients to fall back to its second host when the first fails.
export const FALLBACK: readonly [(code: string, date: string) => string, (code: string, date: string) => string] = [
  (code, date) => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/${code}.min.json`,
  (code, date) => `https://${date}.currency-api.pages.dev/v1/currencies/${code}.min.json`,
]

// The sources update daily or through the day; six hours keeps the edge near them.
export const RATES_MAX_AGE = 6 * 60 * 60

// `rates`: 1 `base` = rates[code] of code, a decimal to six significant digits. `dates`: each
// code's own date, where the source gives one; `date`, the newest.
export type Rates = {
  readonly source: 'frankfurter' | 'fawazahmed0'
  readonly date: string
  readonly base: string
  readonly rates: { readonly [code: string]: string }
  readonly dates?: { readonly [code: string]: string }
}

const KNOWN = new Set(CURRENCIES)
const DATE = /^\d{4}-\d{2}-\d{2}$/

const decimal = (value: unknown): string | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const ratio = ratioOf(String(value))
  return ratio === undefined ? undefined : decimalOf(ratio)
}

const byCode = <T>(entries: [string, T][]): [string, T][] => entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

function fromFrankfurter(body: unknown, code: string): Rates | undefined {
  if (!Array.isArray(body)) return undefined
  const rates: { [code: string]: string } = {}
  const dates: { [code: string]: string } = {}
  for (const row of body as unknown[]) {
    if (typeof row !== 'object' || row === null) continue
    const { date, base, quote, rate } = row as { date?: unknown; base?: unknown; quote?: unknown; rate?: unknown }
    if (base !== code || typeof quote !== 'string' || quote === code || !KNOWN.has(quote) || typeof date !== 'string' || !DATE.test(date)) continue
    const value = decimal(rate)
    if (value === undefined) continue
    rates[quote] = value
    dates[quote] = date
  }
  const sorted = byCode(Object.entries(rates))
  if (sorted.length === 0) return undefined
  const newest = Object.values(dates).sort().at(-1) ?? ''
  return { source: 'frankfurter', date: newest, base: code, rates: Object.fromEntries(sorted), dates: Object.fromEntries(byCode(Object.entries(dates))) }
}

function fromFallback(body: unknown, code: string): Rates | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const { date } = body as { date?: unknown }
  const table = (body as { [k: string]: unknown })[code.toLowerCase()]
  if (typeof date !== 'string' || !DATE.test(date) || typeof table !== 'object' || table === null) return undefined
  const rates: { [code: string]: string } = {}
  for (const [key, raw] of byCode(Object.entries(table))) {
    const to = key.toUpperCase()
    const value = to === code || !KNOWN.has(to) ? undefined : decimal(raw)
    if (value !== undefined) rates[to] = value
  }
  return Object.keys(rates).length === 0 ? undefined : { source: 'fawazahmed0', date, base: code, rates }
}

const dayBefore = (iso: string): string => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) - 1)).toISOString().slice(0, 10)

const attempt = async (url: string, fetcher: (url: string) => Promise<Response>, read: (body: unknown) => Rates | undefined): Promise<Rates | undefined> => {
  try {
    const response = await fetcher(url)
    return response.ok ? read(await response.json()) : undefined
  } catch {
    return undefined
  }
}

// `today`: the UTC date, which names fawazahmed0's daily file.
export async function ratesFrom(code: string, today: string, fetcher: (url: string) => Promise<Response>): Promise<Rates | undefined> {
  if (!KNOWN.has(code)) return undefined
  const first = await attempt(FRANKFURTER(code), fetcher, (body) => fromFrankfurter(body, code))
  if (first !== undefined) return first
  // Today's file appears some time after midnight UTC; until then, the day before.
  for (const date of [today, dayBefore(today)]) {
    for (const url of FALLBACK) {
      const rates = await attempt(url(code.toLowerCase(), date), fetcher, (body) => fromFallback(body, code))
      if (rates !== undefined) return rates
    }
  }
  return undefined
}

export type RatesCache = { match(key: string): Promise<Response | undefined>; put(key: string, response: Response): Promise<void> }

const PATH = /^\/rates\/([A-Za-z]{3})$/
const HEADERS = { 'access-control-allow-origin': '*' }

// Undefined for any request that is not GET /rates/:code, which the Worker routes elsewhere.
export async function ratesResponse(request: Request, today: string, fetcher: (url: string) => Promise<Response>, cache: RatesCache): Promise<Response | undefined> {
  const code = request.method === 'GET' ? PATH.exec(new URL(request.url).pathname)?.[1] : undefined
  if (code === undefined) return undefined
  if (!KNOWN.has(code)) return new Response('unknown currency', { status: 404, headers: HEADERS })
  const key = new URL(`/rates/${code}`, request.url).toString()
  const held = await cache.match(key)
  if (held !== undefined) return held
  const rates = await ratesFrom(code, today, fetcher)
  if (rates === undefined) return new Response('no rates', { status: 502, headers: HEADERS })
  const response = new Response(JSON.stringify(rates), { headers: { ...HEADERS, 'content-type': 'application/json', 'cache-control': `public, max-age=${RATES_MAX_AGE}` } })
  await cache.put(key, response.clone())
  return response
}
