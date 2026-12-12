// Storage risk on this phone (ADR-0014): persistence asked for once, at the first write; when
// state 06 shows; and a saved copy brought back, which waits until the phone is up to date.
import type { GroupId } from 'chit-ledger'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useInstall } from './install.ts'
import { deviceStore, type Ledger, ownWrites, savePersist, saveImport, storedImport, storedPersist } from './ledger/device.ts'
import { useSync } from './ledger/hooks.ts'
import { atRisk, type ImportOutcome, readCopy, type RiskFacts, riskFrom } from './storage-model.ts'

const listeners = new Set<() => void>()
const publish = (): void => {
  for (const listener of [...listeners]) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

let persisted: boolean | undefined
let asked = false

// Without the storage API nothing is promised, so it reads as not granted.
async function readPersisted(): Promise<void> {
  const storage = typeof navigator === 'undefined' ? undefined : navigator.storage
  persisted = typeof storage?.persisted === 'function' ? await storage.persisted() : false
  publish()
}

async function askOnce(): Promise<void> {
  if (asked) return
  asked = true
  const storage = navigator.storage
  const granted = typeof storage?.persist === 'function' ? await storage.persist() : false
  // Recorded, as ADR-0014 asks: what this browser answered, the one time it was asked.
  await savePersist(JSON.stringify({ granted, supported: typeof storage?.persist === 'function' })).catch(() => undefined)
  persisted = granted
  publish()
}

// Before anything renders. Installing can change the answer, so it is read again on return.
export function watchStorage(): void {
  storedPersist()
    .then((text) => {
      if (text !== undefined && text !== '') asked = true
    })
    .catch(() => undefined)
  ownWrites.add(() => void askOnce())
  void readPersisted().catch(() => undefined)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void readPersisted().catch(() => undefined)
  })
  watchImports()
}

export const usePersisted = (): boolean | undefined => useSyncExternalStore(subscribe, () => persisted)

// State 06 for a group, or null. Redraws when the wait runs out on an open screen.
export function useRisk(ledger: Ledger): RiskFacts | null {
  const sync = useSync(ledger)
  const stored = usePersisted()
  const install = useInstall()
  const [, redraw] = useState(0)
  const facts: RiskFacts = { held: sync.status.held, heldSince: sync.heldSince, now: Date.now(), persisted: install === undefined ? undefined : stored, standalone: install?.standalone ?? false }
  const from = riskFrom(facts)
  useEffect(() => {
    if (from === undefined) return
    const wait = from - Date.now()
    if (wait <= 0) return
    // setTimeout holds at most 2^31 − 1 ms.
    const timer = setTimeout(() => redraw((n) => n + 1), Math.min(wait, 2_147_483_647))
    return () => clearTimeout(timer)
  }, [from])
  return sync.status.state !== 'stopped' && atRisk(facts) ? facts : null
}

// For the group list, which reads every group at once: the same rule, without hooks.
export const atRiskNow = (held: number, heldSince: number | undefined, standalone: boolean | undefined): boolean =>
  standalone !== undefined && atRisk({ held, heldSince, now: Date.now(), persisted, standalone })

// Saved copies (ADR-0014 amendment): this member's records only, added once the phone is up
// to date with the server, so anything a copy needs has had its chance to arrive.
const outcomes = new Map<GroupId, ImportOutcome>()
const waiting = new Map<GroupId, () => void>()

export const useImported = (group: GroupId): ImportOutcome | undefined => useSyncExternalStore(subscribe, () => outcomes.get(group))

const tell = (group: GroupId, outcome: ImportOutcome): void => {
  outcomes.set(group, outcome)
  publish()
}

async function add(ledger: Ledger, text: string): Promise<void> {
  const { group } = ledger.replica
  const copy = readCopy(text)
  await saveImport(group, '').catch(() => undefined)
  if (copy === null) return tell(group, { status: 'not-a-copy' })
  tell(group, await ledger.replica.importCopy(copy.records))
}

// Waits for live, then adds; the text is kept in storage so a reload does not lose it.
function whenLive(ledger: Ledger, text: string): void {
  const { group } = ledger.replica
  waiting.get(group)?.()
  const check = () => {
    if (ledger.sync.getSnapshot().status.state !== 'live') return
    stop()
    waiting.delete(group)
    void add(ledger, text)
  }
  const stop = ledger.sync.subscribe(check)
  waiting.set(group, stop)
  check()
}

export async function bringBack(ledger: Ledger, text: string): Promise<void> {
  const { group } = ledger.replica
  const copy = readCopy(text)
  if (copy === null) return tell(group, { status: 'not-a-copy' })
  if (copy.group !== group) return tell(group, { status: 'other-group', name: copy.name })
  if (ledger.sync.getSnapshot().status.state === 'live') return add(ledger, text)
  await saveImport(group, text)
  tell(group, { status: 'waiting' })
  whenLive(ledger, text)
}

// A copy chosen before a reload is still waiting for its group.
const watched = new Set<GroupId>()
function watchImports(): void {
  const look = () => {
    for (const ledger of deviceStore.getSnapshot()?.groups ?? []) {
      const { group } = ledger.replica
      if (watched.has(group)) continue
      watched.add(group)
      void storedImport(group)
        .then((text) => {
          if (text === undefined || text === '' || waiting.has(group)) return
          tell(group, { status: 'waiting' })
          whenLive(ledger, text)
        })
        .catch(() => undefined)
    }
  }
  deviceStore.subscribe(look)
  look()
}
