// The expense date: a human assertion in words, never a sync order (DESIGN §4 DATE VS ORDER).
// Dates are calendar days, worked in UTC so no daylight-saving shift can skip or repeat one.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// The month strip: this month and the eleven before it (06-add-expense-sheet-when).
const MONTHS_SHOWN = 12

const pad = (n: number): string => String(n).padStart(2, '0')

// The device's own calendar day. A display concern; the fold never sees it.
export const isoDate = (at: Date): string => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`

const utc = (iso: string): Date => {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

const isoOf = (at: Date): string => `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`

export const daysBefore = (iso: string, n: number): string => {
  const at = utc(iso)
  at.setUTCDate(at.getUTCDate() - n)
  return isoOf(at)
}

// "Sat 23 Jan", as the frames write a date; the year only when it is not this one.
export function shortDate(date: string, today: string): string {
  const at = utc(date)
  const year = at.getUTCFullYear() === utc(today).getUTCFullYear() ? '' : ` ${at.getUTCFullYear()}`
  return `${DAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}${year}`
}

// What the When row shows: always what the date sheet offers (DESIGN §10.8).
export function dateWords(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === daysBefore(today, 1)) return 'Yesterday'
  return shortDate(date, today)
}

// A day in full, for a screen reader on the calendar grid.
export function dateName(date: string): string {
  const at = utc(date)
  return `${DAY_NAMES[at.getUTCDay()]} ${at.getUTCDate()} ${MONTH_NAMES[at.getUTCMonth()]} ${at.getUTCFullYear()}`
}

export type Month = { readonly key: string; readonly year: number; readonly month: number; readonly short: string; readonly name: string }

const monthOf = (year: number, month: number): Month => ({
  key: `${year}-${pad(month + 1)}`,
  year,
  month,
  short: MONTHS[month] ?? '',
  name: `${MONTH_NAMES[month]} ${year}`,
})

// Oldest first, ending with this month.
export function monthsBack(today: string): readonly Month[] {
  const at = utc(today)
  return Array.from({ length: MONTHS_SHOWN }, (_, i) => {
    const back = MONTHS_SHOWN - 1 - i
    const first = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - back, 1))
    return monthOf(first.getUTCFullYear(), first.getUTCMonth())
  })
}

export const monthKey = (date: string): string => date.slice(0, 7)

export type Day = { readonly date: string; readonly day: number; readonly future: boolean }

// A month's days, weeks starting on Monday as the frame draws them; `lead` blanks come first.
export function monthDays(month: Month, today: string): { readonly lead: number; readonly days: readonly Day[] } {
  const first = new Date(Date.UTC(month.year, month.month, 1))
  const length = new Date(Date.UTC(month.year, month.month + 1, 0)).getUTCDate()
  const days = Array.from({ length }, (_, i) => {
    const date = isoOf(new Date(Date.UTC(month.year, month.month, i + 1)))
    return { date, day: i + 1, future: date > today }
  })
  return { lead: (first.getUTCDay() + 6) % 7, days }
}
