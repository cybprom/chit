// The sync footer's states 01–05 and 07 (DESIGN §3 Sync footer), from the driver's socket and
// session state, never navigator.onLine. Precedence follows DESIGN §10.12: 07 above all, then
// 06, 03, 02, 05, 04, 01. On a group's screens 06 is a card (GroupFooter).
import type { SyncStatus } from 'chit-ledger'
import type { Face } from '../people.ts'

export type Mark = 'hollow' | 'filled' | { readonly done: number; readonly total: number } | { readonly presence: Face }

// Numbers are apart from the words so they can be set as figures (assertion 25).
export type FooterLine = { readonly mark: Mark; readonly parts: readonly (string | number)[] }

type Status = Pick<SyncStatus, 'state' | 'held' | 'progress' | 'reason'>

// Someone another phone says is adding something (ADR-0013), in member order.
export type Adding = { readonly face: Face; readonly name: string }

// Two names, then a count in words: a local choice, §10.21 draws only one person.
const addingWords = ([first, second, ...rest]: readonly Adding[]): string => {
  if (second === undefined) return `${first?.name ?? ''} is adding something`
  if (rest.length === 0) return `${first?.name ?? ''} and ${second.name} are adding something`
  return `${first?.name ?? ''} and ${rest.length + 1} others are adding something`
}

export function footerLine({ state, held, progress, reason }: Status, adding: readonly Adding[] = []): FooterLine {
  // Refused for good: never "held offline", which says it will go (state 07). With records
  // held, the screen shows the dark card instead of this line.
  if (state === 'stopped' && held > 0) return { mark: 'hollow', parts: [held, ' can’t reach the others'] }
  if (state === 'stopped') return { mark: 'hollow', parts: [reason === 'revoked' ? 'This phone was removed from the group' : 'This phone can’t sync with the group'] }
  if (state === 'catching-up' && progress !== undefined && progress.total > 0) {
    return { mark: { done: progress.done, total: progress.total }, parts: ['Catching up, ', progress.done, ' of ', progress.total] }
  }
  if (held > 0) return { mark: 'hollow', parts: [held, ' held offline'] }
  const [first] = adding
  if (first !== undefined) return { mark: { presence: first.face }, parts: [addingWords(adding)] }
  if (state === 'live') return { mark: 'filled', parts: ['Up to date'] }
  return { mark: 'hollow', parts: ['Saved on this phone'] }
}

// `risk`: the group is at storage risk (state 06; storage.ts decides).
type GroupSync = { readonly status: Status; readonly risk?: boolean }

// The group list's footer: catching up anywhere sums into one 03; held anywhere is 02; up
// to date only when every group is live.
export function groupsFooterLine(groups: readonly GroupSync[]): FooterLine {
  // A refused group wins: its records will not go by themselves (state 07).
  const refused = groups.filter((g) => g.status.state === 'stopped').reduce((sum, g) => sum + g.status.held, 0)
  if (refused > 0) return { mark: 'hollow', parts: [refused, ' can’t reach the others'] }
  // At risk somewhere: the card is on that group's screens; the list says the count.
  const risky = groups.filter((g) => g.risk === true).reduce((sum, g) => sum + g.status.held, 0)
  if (risky > 0) return { mark: 'hollow', parts: [risky, risky === 1 ? ' exists only on this phone' : ' exist only on this phone'] }
  const held = groups.reduce((sum, g) => sum + g.status.held, 0)
  const moving = groups.flatMap((g) => (g.status.progress === undefined ? [] : [g.status.progress]))
  const progress = { done: moving.reduce((sum, p) => sum + p.done, 0), total: moving.reduce((sum, p) => sum + p.total, 0) }
  const live = groups.length > 0 && groups.every((g) => g.status.state === 'live')
  return footerLine({ state: progress.total > 0 ? 'catching-up' : live ? 'live' : 'offline', held, progress })
}

export const SAVED: FooterLine = footerLine({ state: 'offline', held: 0 })

// The join screens' line while a join waits (DESIGN §3 Sync footer, 04-join-5).
export const WAITING_TO_JOIN: FooterLine = { mark: 'hollow', parts: ['Waiting for signal to join'] }
