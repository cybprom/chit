import { describe, expect, it } from 'vitest'
import { dateName, dateWords, isoDate, monthDays, monthKey, monthsBack, shortDate } from './when.ts'

describe('dateWords: what the When row shows (DESIGN §10.8)', () => {
  it('names today and yesterday, then a short date as the frames write it', () => {
    expect(dateWords('2027-01-23', '2027-01-23')).toBe('Today')
    expect(dateWords('2027-01-22', '2027-01-23')).toBe('Yesterday')
    expect(dateWords('2027-01-18', '2027-01-23')).toBe('Mon 18 Jan')
  })

  it('crosses months, years and leap days', () => {
    expect(dateWords('2028-02-29', '2028-03-01')).toBe('Yesterday')
    expect(dateWords('2026-12-31', '2027-01-01')).toBe('Yesterday')
    expect(dateWords('2026-02-14', '2027-01-23')).toBe('Sat 14 Feb 2026')
  })

  it('short dates on the Today and Yesterday tiles, and a full name for a screen reader', () => {
    expect(shortDate('2027-01-23', '2027-01-23')).toBe('Sat 23 Jan')
    expect(dateName('2027-01-18')).toBe('Monday 18 January 2027')
  })
})

describe('the calendar (06-add-expense-sheet-when)', () => {
  it('offers this month and the eleven before it, oldest first', () => {
    const months = monthsBack('2027-01-23')
    expect(months.map((m) => `${m.short} ${m.year}`)).toEqual([
      'Feb 2026',
      'Mar 2026',
      'Apr 2026',
      'May 2026',
      'Jun 2026',
      'Jul 2026',
      'Aug 2026',
      'Sep 2026',
      'Oct 2026',
      'Nov 2026',
      'Dec 2026',
      'Jan 2027',
    ])
    expect(months.at(-1)?.name).toBe('January 2027')
    expect(months.at(-1)?.key).toBe(monthKey('2027-01-23'))
  })

  it('starts weeks on Monday and marks the days after today', () => {
    const [jan] = monthsBack('2027-01-23').slice(-1)
    if (jan === undefined) throw new Error('no month')
    const { lead, days } = monthDays(jan, '2027-01-23')
    // 1 January 2027 is a Friday: four blanks, as the frame draws.
    expect(lead).toBe(4)
    expect(days).toHaveLength(31)
    expect(days.filter((d) => d.future).map((d) => d.day)).toEqual([24, 25, 26, 27, 28, 29, 30, 31])
  })

  it('knows February in a leap year, and a month starting on Monday has no blanks', () => {
    const feb = monthsBack('2028-02-10').at(-1)
    if (feb === undefined) throw new Error('no month')
    expect(monthDays(feb, '2028-02-10').days).toHaveLength(29)
    const march2027 = monthsBack('2027-03-05').at(-1)
    if (march2027 === undefined) throw new Error('no month')
    expect(monthDays(march2027, '2027-03-05').lead).toBe(0)
  })
})

describe('isoDate: the device’s own calendar day', () => {
  it('is the local date, zero-padded', () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})
