// The sync footer's states 01–04 (DESIGN §3 Sync footer), from the driver's socket and
// session state, never navigator.onLine. Precedence follows DESIGN §10.12: 03, 02, 04, 01.
import type { SyncStatus } from 'chit-ledger'
import type { Face } from '../people.ts'

// 05's face and three dots wait for presence (ADR-0013); only /specimen draws it yet.
export type Mark = 'hollow' | 'filled' | { readonly done: number; readonly total: number } | { readonly presence: Face }

// Numbers are apart from the words so they can be set as figures (assertion 25).
export type FooterLine = { readonly mark: Mark; readonly parts: readonly (string | number)[] }

type Status = Pick<SyncStatus, 'state' | 'held' | 'progress' | 'reason'>

export function footerLine({ state, held, progress, reason }: Status): FooterLine {
  // Refused for good: never "held offline", which says it will go (state 07). With records
  // held, the screen shows the dark card instead of this line.
  if (state === 'stopped' && held > 0) return { mark: 'hollow', parts: [held, ' can’t reach the others'] }
  if (state === 'stopped') return { mark: 'hollow', parts: [reason === 'revoked' ? 'This phone was removed from the group' : 'This phone can’t sync with the group'] }
  if (state === 'catching-up' && progress !== undefined && progress.total > 0) {
    return { mark: { done: progress.done, total: progress.total }, parts: ['Catching up, ', progress.done, ' of ', progress.total] }
  }
  if (held > 0) return { mark: 'hollow', parts: [held, ' held offline'] }
  if (state === 'live') return { mark: 'filled', parts: ['Up to date'] }
  return { mark: 'hollow', parts: ['Saved on this phone'] }
}

type GroupSync = { readonly status: Status }

// The group list's footer: catching up anywhere sums into one 03; held anywhere is 02; up
// to date only when every group is live.
export function groupsFooterLine(groups: readonly GroupSync[]): FooterLine {
  // A refused group wins: its records will not go by themselves (state 07).
  const refused = groups.filter((g) => g.status.state === 'stopped').reduce((sum, g) => sum + g.status.held, 0)
  if (refused > 0) return { mark: 'hollow', parts: [refused, ' can’t reach the others'] }
  const held = groups.reduce((sum, g) => sum + g.status.held, 0)
  const moving = groups.flatMap((g) => (g.status.progress === undefined ? [] : [g.status.progress]))
  const progress = { done: moving.reduce((sum, p) => sum + p.done, 0), total: moving.reduce((sum, p) => sum + p.total, 0) }
  const live = groups.length > 0 && groups.every((g) => g.status.state === 'live')
  return footerLine({ state: progress.total > 0 ? 'catching-up' : live ? 'live' : 'offline', held, progress })
}

export const SAVED: FooterLine = footerLine({ state: 'offline', held: 0 })

// The join screens' line while a join waits (DESIGN §3 Sync footer, 04-join-5).
export const WAITING_TO_JOIN: FooterLine = { mark: 'hollow', parts: ['Waiting for signal to join'] }
