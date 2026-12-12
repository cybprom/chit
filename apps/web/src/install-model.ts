// When the install guide shows (DESIGN §10.45). Android only, through the browser's own
// prompt; the iPhone guide waits on the move link, because a Home Screen app there starts
// empty.
export type InstallFacts = {
  // What this phone keeps has been read from storage.
  readonly loaded: boolean
  readonly android: boolean
  // The browser is holding its install prompt for us.
  readonly prompt: boolean
  readonly standalone: boolean
  readonly installed: boolean
  // This phone has saved an expense.
  readonly saved: boolean
  readonly dismissed: boolean
}

export const installRow = (f: InstallFacts): boolean => f.loaded && f.android && f.prompt && !f.standalone && !f.installed

export const installCard = (f: InstallFacts): boolean => installRow(f) && f.saved && !f.dismissed

export const isAndroid = (userAgent: string): boolean => /\bAndroid\b/.test(userAgent)

export type Kept = { readonly saved: boolean; readonly dismissed: boolean; readonly installed: boolean }

export const NOTHING_KEPT: Kept = { saved: false, dismissed: false, installed: false }

export function readKept(text: string | undefined): Kept {
  if (text === undefined || text === '') return NOTHING_KEPT
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null) return NOTHING_KEPT
    const p = parsed as Partial<Record<keyof Kept, unknown>>
    return { saved: p.saved === true, dismissed: p.dismissed === true, installed: p.installed === true }
  } catch {
    return NOTHING_KEPT
  }
}

export const INSTALL_COPY = {
  title: 'Add Tally to your Home Screen',
  why: 'So this phone keeps your entries safe. It opens like any other app.',
  install: 'Install Tally',
  notNow: 'Not now',
  row: 'Add to Home Screen',
  rowHint: 'So this phone keeps your entries safe',
} as const
