import { describe, expect, it } from 'vitest'
import { dateWords, isoDate, whenRows } from './when.ts'

describe('whenRows: words before a calendar (DESIGN §10.6, decided 2026-11-22)', () => {
  const rows = whenRows('2026-11-22')

  it('offers Today, then Yesterday, then each earlier day', () => {
    expect(rows.slice(0, 4)).toEqual([
      { date: '2026-11-22', words: 'Today' },
      { date: '2026-11-21', words: 'Yesterday' },
      { date: '2026-11-20', words: 'Fri 20 November' },
      { date: '2026-11-19', words: 'Thu 19 November' },
    ])
  })

  it('goes back one year, naming the year once it changes', () => {
    expect(rows.at(-1)).toEqual({ date: '2025-11-22', words: 'Sat 22 November 2025' })
    expect(rows).toHaveLength(366)
  })

  it('crosses months and leap days', () => {
    const march = whenRows('2028-03-01')
    expect(march[1]).toEqual({ date: '2028-02-29', words: 'Yesterday' })
    expect(march[2]).toEqual({ date: '2028-02-28', words: 'Mon 28 February' })
  })
})

describe('dateWords: a stored date as the words WHEN shows', () => {
  it('names today and yesterday', () => {
    expect(dateWords('2026-11-22', '2026-11-22')).toBe('Today')
    expect(dateWords('2026-11-21', '2026-11-22')).toBe('Yesterday')
    expect(dateWords('2026-03-07', '2026-11-22')).toBe('Sat 7 March')
  })
})

describe('isoDate: the device’s own calendar day', () => {
  it('is the local date, zero-padded', () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})
