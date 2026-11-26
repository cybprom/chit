// "Save a copy" (ADR-0014): every record this phone holds for the group, as a JSON file the
// person keeps. Records, not identity: the device key cannot be exported (ADR-0007).
import type { Replica } from 'chit-ledger'
import { isoDate } from './when.ts'

export function saveCopy(replica: Replica): void {
  const name = replica.getSnapshot().group?.name ?? 'group'
  const body = JSON.stringify({ tally: 1, group: replica.group, name, saved: isoDate(new Date()), records: replica.records() }, null, 1)
  const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `Tally ${name.replace(/[\\/:*?"<>|]/g, ' ')} ${isoDate(new Date())}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
