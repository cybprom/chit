// The sync footer's states 01, 02 and 04 (DESIGN §3 Sync footer). 03, 05 and 06 are not
// built; precedence follows DESIGN §10.12.
import type { SyncStatus } from 'chit-ledger'

// The count is apart from the words so it can be set as a figure (assertion 25).
export type FooterLine = { readonly dot: 'hollow' | 'filled'; readonly count: number | null; readonly words: string }

export function footerLine(status: Pick<SyncStatus, 'state' | 'held'>): FooterLine {
  if (status.held > 0) return { dot: 'hollow', count: status.held, words: 'held offline' }
  if (status.state === 'live') return { dot: 'filled', count: null, words: 'Up to date' }
  return { dot: 'hollow', count: null, words: 'Saved on this phone' }
}

type GroupSync = { readonly status: Pick<SyncStatus, 'state' | 'held'> }

// The group list's footer: held anywhere is 02; up to date only when every group is live.
export function groupsFooterLine(groups: readonly GroupSync[]): FooterLine {
  const held = groups.reduce((sum, g) => sum + g.status.held, 0)
  const live = groups.length > 0 && groups.every((g) => g.status.state === 'live')
  return footerLine({ state: live ? 'live' : 'offline', held })
}

export const SAVED: FooterLine = footerLine({ state: 'offline', held: 0 })
