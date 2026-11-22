// The expense date: a human assertion in words, never a sync order (DESIGN §4 DATE VS ORDER).
// Dates are calendar days, worked in UTC so no daylight-saving shift can skip or repeat one.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// One year back (DESIGN §10.6, decided 2026-11-22).
const DAYS_BACK = 366

const pad = (n: number): string => String(n).padStart(2, '0')

// The device's own calendar day. A display concern; the fold never sees it.
export const isoDate = (at: Date): string => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`

const utc = (iso: string): Date => {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

const isoOf = (at: Date): string => `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`

const daysBefore = (iso: string, n: number): string => {
  const at = utc(iso)
  at.setUTCDate(at.getUTCDate() - n)
  return isoOf(at)
}

export function dateWords(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === daysBefore(today, 1)) return 'Yesterday'
  const at = utc(date)
  const year = at.getUTCFullYear() === utc(today).getUTCFullYear() ? '' : ` ${at.getUTCFullYear()}`
  return `${DAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}${year}`
}

export type WhenRow = { readonly date: string; readonly words: string }

export const whenRows = (today: string): readonly WhenRow[] =>
  Array.from({ length: DAYS_BACK }, (_, n) => {
    const date = daysBefore(today, n)
    return { date, words: dateWords(date, today) }
  })
