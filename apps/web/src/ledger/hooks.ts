import type { GroupId, View } from 'chit-ledger'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { type Ledger, openLedger } from './device.ts'
import type { SyncSnapshot } from './sync-store.ts'

// Undefined until storage is open, or when this device is not in the group (DESIGN §10.8).
export function useLedger(group: GroupId): Ledger | undefined {
  const [ledger, setLedger] = useState<Ledger>()
  useEffect(() => {
    let current = true
    openLedger(group).then(
      (opened) => current && setLedger(opened),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [group])
  return ledger
}

export function useView(ledger: Ledger): View {
  const { replica } = ledger
  const subscribe = useCallback((listener: () => void) => replica.subscribe(listener), [replica])
  const snapshot = useCallback(() => replica.getSnapshot(), [replica])
  return useSyncExternalStore(subscribe, snapshot)
}

export function useSync(ledger: Ledger): SyncSnapshot {
  return useSyncExternalStore(ledger.sync.subscribe, ledger.sync.getSnapshot)
}

// A wall clock for display only, re-read on an interval (DESIGN §10.25).
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}
