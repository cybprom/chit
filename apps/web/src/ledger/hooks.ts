import type { GroupId, MemberId, View } from 'chit-ledger'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { type DeviceSnapshot, deviceStore, type Ledger, openLedger, thisDevice } from './device.ts'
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

// Undefined until storage is open (DESIGN §10.8).
export function useDevice(): DeviceSnapshot | undefined {
  return useSyncExternalStore(deviceStore.subscribe, deviceStore.getSnapshot)
}

export type LiveGroup = { readonly group: GroupId; readonly view: View; readonly me: MemberId; readonly sync: SyncSnapshot }

const sameItems = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

// Every group's View and sync at once. The array is rebuilt only when one of them changes,
// so useSyncExternalStore sees a stable snapshot (ADR-0015).
export function useGroups(ledgers: readonly Ledger[]): readonly LiveGroup[] {
  const cache = useRef<{ parts: readonly unknown[]; groups: readonly LiveGroup[] }>(undefined)
  const subscribe = useCallback(
    (listener: () => void) => {
      const offs = ledgers.flatMap((l) => [l.replica.subscribe(listener), l.sync.subscribe(listener)])
      return () => {
        for (const off of offs) off()
      }
    },
    [ledgers],
  )
  const snapshot = useCallback(() => {
    const parts = ledgers.flatMap((l) => [l.replica.getSnapshot(), l.sync.getSnapshot()])
    if (cache.current !== undefined && sameItems(cache.current.parts, parts)) return cache.current.groups
    const groups = ledgers.map((l) => ({ group: l.replica.group, view: l.replica.getSnapshot(), me: l.replica.member, sync: l.sync.getSnapshot() }))
    cache.current = { parts, groups }
    return groups
  }, [ledgers])
  return useSyncExternalStore(subscribe, snapshot)
}

// This phone's device id, once its key is open.
export function useThisDevice(): string | undefined {
  const [id, setId] = useState<string>()
  useEffect(() => {
    let current = true
    thisDevice().then(
      (found) => current && setId(found),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [])
  return id
}
