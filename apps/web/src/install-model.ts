// When the install guide shows (DESIGN §10.45). Android through the browser's own prompt;
// iPhone, in any browser, through the steps, and with groups through the move link, because a
// Home Screen app there starts empty. Nowhere else.
export type InstallFacts = {
  // What this phone keeps has been read from storage.
  readonly loaded: boolean
  readonly platform: Platform
  // The browser is holding its install prompt for us.
  readonly prompt: boolean
  readonly standalone: boolean
  readonly installed: boolean
  // This phone has saved an expense.
  readonly saved: boolean
  readonly dismissed: boolean
}

export type Platform = 'android' | 'iphone' | null

const offered = (f: InstallFacts): boolean => f.platform === 'iphone' || (f.platform === 'android' && f.prompt)

export const installRow = (f: InstallFacts): boolean => f.loaded && offered(f) && !f.standalone && !f.installed

export const installCard = (f: InstallFacts): boolean => installRow(f) && f.saved && !f.dismissed

// Before any group on an iPhone: install first, because the Home Screen app starts empty
// (14-install-ios-new-1, -2). The caller knows whether there are groups.
export const installFirst = (f: InstallFacts): boolean => f.platform === 'iphone' && !f.standalone

// iPadOS says it is a Mac, so it is desktop here (LATER).
export function platformOf(userAgent: string): Platform {
  if (/\b(iPhone|iPod)\b/.test(userAgent)) return 'iphone'
  return /\bAndroid\b/.test(userAgent) ? 'android' : null
}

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
  show: 'Show me how',
  notNow: 'Not now',
  row: 'Add to Home Screen',
  rowHint: 'So this phone keeps your entries safe',
} as const
