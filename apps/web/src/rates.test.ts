import { describe, expect, it } from 'vitest'
import { ageWords, converted, daysOld, rateDate, readTable, suggestedRate } from './rates.ts'

const TABLE = { date: '2026-12-10', base: 'EUR', rates: { CHF: '0.938622', NGN: '1492.33', JPY: '163.94' } }

describe('the rate table, as fetched or as cached', () => {
  it('reads only a well-formed table', () => {
    expect(readTable(TABLE)).toEqual(TABLE)
    expect(readTable({ ...TABLE, date: 'today' })).toBeUndefined()
    expect(readTable({ ...TABLE, base: 7 })).toBeUndefined()
    expect(readTable({ ...TABLE, rates: { CHF: 0.9 } })).toBeUndefined()
    expect(readTable(null)).toBeUndefined()
  })

  it('dates a currency by its own date where the source gives one, else the table’s; keeps the source', () => {
    const dated = { ...TABLE, source: 'frankfurter', date: '2026-12-11', dates: { CHF: '2026-12-11', NGN: '2026-12-09' } }
    expect(readTable(dated)).toEqual(dated)
    expect(rateDate(dated, 'NGN')).toBe('2026-12-09')
    expect(rateDate(dated, 'JPY')).toBe('2026-12-11')
    expect(rateDate(TABLE, 'CHF')).toBe('2026-12-10')
    expect(readTable({ ...TABLE, dates: { CHF: 'soon' } })).toBeUndefined()
  })

  it('suggests "1 CHF = x EUR" by inverting the group currency’s table, to six significant digits', () => {
    expect(suggestedRate(TABLE, 'CHF')).toBe('1.06539')
    expect(suggestedRate(TABLE, 'NGN')).toBe('0.000670093')
    expect(suggestedRate(TABLE, 'GBP')).toBeUndefined()
    expect(suggestedRate(TABLE, 'EUR')).toBeUndefined()
  })
})

describe('how old a rate is, by the date the feed gave it', () => {
  it('counts whole days, never negative', () => {
    expect(daysOld('2026-12-10', '2026-12-10')).toBe(0)
    expect(daysOld('2026-12-10', '2026-12-11')).toBe(1)
    expect(daysOld('2026-11-30', '2026-12-03')).toBe(3)
    expect(daysOld('2026-12-11', '2026-12-10')).toBe(0)
  })

  it('says it in words', () => {
    expect(ageWords(0)).toBe('today’s rate')
    expect(ageWords(1)).toBe('yesterday’s rate')
    expect(ageWords(3)).toBe('the rate from 3 days ago')
  })
})

describe('the amount in the group currency, as the core will convert it', () => {
  it('converts a typed amount at a typed rate through the ISO table, to the nearest minor unit', () => {
    // CHF 45.02 at 1 CHF = 1.0654 EUR is €47.96 (4796.43… cents, rounded).
    expect(converted(4502, 'CHF', 'EUR', '1.0654')).toBe(4796)
    // ¥1,000 at 0.0061 is €6.10.
    expect(converted(1000, 'JPY', 'EUR', '0.0061')).toBe(610)
    expect(converted(4502, 'CHF', 'EUR', 'abc')).toBeUndefined()
    expect(converted(4502, 'CHF', 'EUR', '0')).toBeUndefined()
  })
})
