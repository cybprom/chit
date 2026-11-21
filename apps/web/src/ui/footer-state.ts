// The words of sync states 01, 02 and 04 (screen 15). Precedence DESIGN §10.11; 03, 05
// and 06 are not built yet.
import type { SyncStatus } from 'chit-ledger'

const MIN = 60_000

// The one sanctioned age (DESIGN §10.25): since this device last moved records while
// live. Under a minute it says nothing; then minutes, hours, and days after a day.
const ago = (since: number | undefined, now: number): string => {
  if (since === undefined) return ''
  const minutes = Math.floor((now - since) / MIN)
  if (minutes < 1) return ''
  if (minutes < 60) return ` · ${minutes} MIN AGO`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return ` · ${hours} HR AGO`
  const days = Math.floor(hours / 24)
  return ` · ${days} ${days === 1 ? 'DAY' : 'DAYS'} AGO`
}

export function footerWords(status: Pick<SyncStatus, 'state' | 'held'>, movedAt: number | undefined, now: number): string {
  if (status.held > 0) return `${status.held} HELD OFFLINE · THEY’LL SEND THEMSELVES`
  if (status.state === 'live') return `EVERYONE’S UP TO DATE${ago(movedAt, now)}`
  return 'SAVED ON THIS PHONE · NOTHING WAITING'
}

type GroupSync = { readonly status: Pick<SyncStatus, 'state' | 'held'>; readonly movedAt: number | undefined }

// The group list's footer (DESIGN §10.39): held anywhere is 02; up to date only when every
// group is live, aged by the group that moved most recently.
export function groupsFooterWords(groups: readonly GroupSync[], now: number): string {
  const held = groups.reduce((sum, g) => sum + g.status.held, 0)
  const live = groups.length > 0 && groups.every((g) => g.status.state === 'live')
  const moved = groups.flatMap((g) => (g.movedAt === undefined ? [] : [g.movedAt]))
  return footerWords({ state: live ? 'live' : 'offline', held }, moved.length === 0 ? undefined : Math.max(...moved), now)
}
