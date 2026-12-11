// Rates fetched through the Worker (ADR-0006, 2026-12-11): a suggestion for the rate field,
// never shared state. The table is for the group's currency; "1 CHF = x EUR" is read by
// inverting it. Exact ratios throughout, never a float (I7).
import { convert, decimalOf, exponentOf, minorRate, ratioOf } from 'chit-ledger'

// 1 `base` = rates[code] of code, as the Worker sends it; `date`: the source's newest day,
// `dates`: each code's own, where the source gives one (ADR-0006, 2026-12-11).
export type RateTable = {
  readonly date: string
  readonly base: string
  readonly rates: { readonly [code: string]: string }
  readonly dates?: { readonly [code: string]: string }
  readonly source?: string
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export function readTable(x: unknown): RateTable | undefined {
  if (typeof x !== 'object' || x === null) return undefined
  const { date, base, rates } = x as { date?: unknown; base?: unknown; rates?: unknown }
  if (typeof date !== 'string' || !DATE.test(date) || typeof base !== 'string' || typeof rates !== 'object' || rates === null) return undefined
  if (!Object.values(rates).every((v) => typeof v === 'string')) return undefined
  const { dates, source } = x as { dates?: unknown; source?: unknown }
  if (dates !== undefined && (typeof dates !== 'object' || dates === null || !Object.values(dates).every((v) => typeof v === 'string' && DATE.test(v)))) return undefined
  return {
    date,
    base,
    rates: rates as { [code: string]: string },
    ...(dates === undefined ? {} : { dates: dates as { [code: string]: string } }),
    ...(typeof source === 'string' ? { source } : {}),
  }
}

// The day a currency's rate is from: its own where given, else the table's.
export const rateDate = (table: RateTable, code: string): string => table.dates?.[code] ?? table.date

// "1 `from` = x base", to six significant digits; undefined if the table has no rate for it.
export function suggestedRate(table: RateTable, from: string): string | undefined {
  const text = table.rates[from]
  const k = text === undefined ? undefined : ratioOf(text)
  return k === undefined ? undefined : decimalOf({ numerator: k.denominator, denominator: k.numerator })
}

const dayNumber = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000

// Whole days from the feed's date to the phone's today (display only).
export const daysOld = (date: string, today: string): number => Math.max(0, dayNumber(today) - dayNumber(date))

export const ageWords = (days: number): string => (days === 0 ? 'today’s rate' : days === 1 ? 'yesterday’s rate' : `the rate from ${days} days ago`)

// `amountMinor` of `from` at "1 from = rate to", in minor units of `to`, as the core converts it.
export function converted(amountMinor: number, from: string, to: string, rate: string): number | undefined {
  const r = ratioOf(rate)
  const a = exponentOf(from)
  const b = exponentOf(to)
  if (r === undefined || a === undefined || b === undefined) return undefined
  return convert(amountMinor, minorRate(r, a, b))
}
