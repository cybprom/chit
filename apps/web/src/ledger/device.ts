// This browser profile's device: one storage, one key, one replica and driver per group.
import { type GroupId, type JoinResult, Replica, type ReplicaOptions, type Runtime, SyncDriver } from 'chit-ledger'
import { IdbSigner, IdbStorage } from 'chit-ledger-idb'
import { WebSocketTransport } from 'chit-ledger-ws'
import { SyncStore } from './sync-store.ts'

const runtime: Runtime = {
  now: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  setTimer: (ms, fn) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

const SYNC_BASE = import.meta.env.VITE_SYNC_URL ?? 'ws://127.0.0.1:8787/g/'

export type Ledger = { readonly replica: Replica; readonly sync: SyncStore }

let options: Promise<ReplicaOptions> | undefined
const ledgers = new Map<GroupId, Promise<Ledger>>()

const device = (): Promise<ReplicaOptions> => {
  options ??= Promise.all([IdbStorage.open(), IdbSigner.open()]).then(([storage, signer]) => ({ storage, signer, runtime }))
  return options
}

const transport = () => new WebSocketTransport()
const urlOf = (group: GroupId) => `${SYNC_BASE}${group}`

const started = (replica: Replica): Ledger => {
  const driver = new SyncDriver(replica, { transport: transport(), runtime, url: urlOf(replica.group) })
  const ledger = { replica, sync: new SyncStore(replica, driver, runtime) }
  driver.start()
  return ledger
}

// Rejects when this device holds no identity in the group (ReplicaError 'no-identity').
export function openLedger(group: GroupId): Promise<Ledger> {
  let ledger = ledgers.get(group)
  if (ledger === undefined) {
    ledger = device().then((o) => Replica.open(o, group)).then(started)
    ledger.catch(() => ledgers.delete(group))
    ledgers.set(group, ledger)
  }
  return ledger
}

export async function createGroup(group: { readonly name: string; readonly currency: string; readonly member: string }): Promise<Ledger> {
  const ledger = started(await Replica.createGroup(await device(), group))
  ledgers.set(ledger.replica.group, Promise.resolve(ledger))
  return ledger
}

export async function joinGroup(group: GroupId, token: string): Promise<JoinResult['status'] | Ledger> {
  const result = await Replica.join({ ...(await device()), transport: transport(), url: urlOf(group) }, { group, token })
  if (result.status !== 'joined') return result.status
  const ledger = started(result.replica)
  ledgers.set(group, Promise.resolve(ledger))
  return ledger
}
