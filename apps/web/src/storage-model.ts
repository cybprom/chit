// Storage risk, sync state 06 (ADR-0014, DESIGN §3 Sync footer): when what exists only on this
// phone could be lost with it, and what the dark card says. Saved copies brought back.
import type { Imported } from 'chit-ledger'
import type { InstallFacts } from './install-model.ts'
import { previewRisk } from './preview/preview.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR

// How long this phone's own records may wait unacknowledged before the card shows (owner,
// 2026-12-12; ADR-0014 amendment). Shorter in a browser tab, which Safari may clear after
// seven days without use; never when the browser granted persistent storage. A preview build
// waits two minutes instead (preview/preview.ts).
export const RISK_AFTER: { readonly tab: number; readonly installed: number } = import.meta.env.VITE_PREVIEW === '1' ? previewRisk() : { tab: DAY, installed: 3 * DAY }

// `persisted` undefined: not read yet, so nothing shows. A browser without the storage API
// reads as not granted.
export type RiskFacts = { readonly held: number; readonly heldSince: number | undefined; readonly now: number; readonly persisted: boolean | undefined; readonly standalone: boolean }

const after = (f: RiskFacts): number => (f.standalone ? RISK_AFTER.installed : RISK_AFTER.tab)

export function atRisk(f: RiskFacts): boolean {
  if (f.held === 0 || f.heldSince === undefined || f.persisted !== false) return false
  return f.now - f.heldSince >= after(f)
}

// When the card will show if nothing changes, so a screen left open can redraw then.
export function riskFrom(f: RiskFacts): number | undefined {
  if (f.held === 0 || f.heldSince === undefined || f.persisted !== false) return undefined
  return f.heldSince + after(f)
}

const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']

// A count in a phrase is words (DESIGN §4 register boundary); the frame writes "These three".
export const riskTitle = (held: number): string => (held === 1 ? 'This one exists only on this phone' : `These ${WORDS[held] ?? String(held)} exist only on this phone`)

// The folded pill (10-sync-6): the count is the value read, so a figure.
export const riskPill = (held: number): readonly (string | number)[] => [held, held === 1 ? ' exists only on this phone' : ' exist only on this phone']

// A coarse relative age, allowed in the footer (DESIGN §4 date vs order).
export function riskBody(held: number, heldSince: number, now: number): string {
  const days = Math.max(1, Math.floor((now - heldSince) / DAY))
  const age = days === 1 ? 'a day' : `${days} days`
  return held === 1
    ? `It’s been offline for ${age}. If this phone is lost or reset before it reconnects, nobody else will have it.`
    : `They’ve been offline for ${age}. If this phone is lost or reset before it reconnects, nobody else will have them.`
}

// The card's line about installing (DESIGN §10.45). Android, not installed, and the browser
// offering its prompt: installing helps. iPhone, in the browser: the Home Screen app starts
// empty, so only signal helps. Installed, or elsewhere: no line.
export type RiskLine = { readonly text: string; readonly show: boolean }

export function riskLine(f: InstallFacts | undefined, held: number): RiskLine | null {
  if (f === undefined || !f.loaded || f.standalone || f.installed) return null
  const them = held === 1 ? 'it' : 'them'
  if (f.platform === 'android' && f.prompt) return { text: `Adding Tally to your Home Screen helps this phone keep ${them}.`, show: true }
  if (f.platform === 'iphone') return { text: `Get signal to send ${them}.`, show: false }
  return null
}

// A file from "Save a copy" (save-copy.ts). Its records are the wire format (ADR-0014).
export type SavedCopy = { readonly group: string; readonly name: string; readonly records: readonly unknown[] }

export function readCopy(text: string): SavedCopy | null {
  try {
    const x: unknown = JSON.parse(text)
    if (typeof x !== 'object' || x === null) return null
    const { tally, group, name, records } = x as { tally?: unknown; group?: unknown; name?: unknown; records?: unknown }
    if (tally !== 1 || typeof group !== 'string' || typeof name !== 'string' || !Array.isArray(records)) return null
    return { group, name, records }
  } catch {
    return null
  }
}

export const IMPORT_ROW = 'Add a saved copy'
export const IMPORT_HINT = 'A file from Save a copy, on this phone or another of yours'

// What bringing back a copy did, said where the row's hint was (DESIGN §10.11).
export type ImportOutcome = Imported | { readonly status: 'waiting' } | { readonly status: 'not-a-copy' } | { readonly status: 'other-group'; readonly name: string }

export function importWords(outcome: ImportOutcome, group: string): string {
  switch (outcome.status) {
    case 'added':
      return outcome.count === 0 ? 'Nothing new in that copy: this phone has all of it.' : `Added ${outcome.count} from your copy. ${outcome.count === 1 ? 'It sends' : 'They send'} like anything else.`
    case 'waiting':
      return 'It adds once this phone is up to date with the group.'
    case 'not-a-copy':
      return 'That file isn’t a copy saved from Tally.'
    case 'other-group':
      return `That copy is of ${outcome.name}, not ${group}.`
    case 'refused':
      if (outcome.reason === 'missing') return 'Nothing added: that copy needs entries this phone doesn’t have.'
      if (outcome.reason === 'mismatch') return 'Nothing added: that copy disagrees with what this phone holds.'
      return 'That file isn’t a copy saved from Tally.'
  }
}
