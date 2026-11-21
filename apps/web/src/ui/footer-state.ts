// The words of sync states 01, 02 and 04 (screen 15). Precedence DESIGN §10.11; 03, 05
// and 06 are not built yet.
import type { SyncStatus } from 'chit-ledger'

const MIN = 60_000

// The one sanctioned age (DESIGN §10.25): since this device last moved records while
// live. Under a minute it says nothing; hours past the first.
const ago = (since: number | undefined, now: number): string => {
  if (since === undefined) return ''
  const minutes = Math.floor((now - since) / MIN)
  if (minutes < 1) return ''
  return minutes < 60 ? ` · ${minutes} MIN AGO` : ` · ${Math.floor(minutes / 60)} HR AGO`
}

export function footerWords(status: Pick<SyncStatus, 'state' | 'held'>, movedAt: number | undefined, now: number): string {
  if (status.held > 0) return `${status.held} HELD OFFLINE · THEY’LL SEND THEMSELVES`
  if (status.state === 'live') return `EVERYONE’S UP TO DATE${ago(movedAt, now)}`
  return 'SAVED ON THIS PHONE · NOTHING WAITING'
}
