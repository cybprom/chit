// This browser profile's device: one storage, one key, one replica and driver per group.
import { BACKOFF, backoffDelay, deviceIdOf, type GroupId, type JoinRefused, type JoinWaiting, Replica, type ReplicaOptions, type Runtime, SyncDriver } from 'chit-ledger'
import { IdbSigner, IdbStorage } from 'chit-ledger-idb'
import { WebSocketTransport } from 'chit-ledger-ws'
import { mergeOf } from '../expense.ts'
import type { InviteLink } from '../invite-link.ts'
import { SyncStore } from './sync-store.ts'

const runtime: Runtime = {
  now: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  setTimer: (ms, fn) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

const SYNC_BASE = import.meta.env.VITE_SYNC_URL ?? 'ws://127.0.0.1:8787/g/'

export type Ledger = { readonly replica: Replica; readonly sync: SyncStore; readonly driver: SyncDriver }

let options: Promise<ReplicaOptions> | undefined
const ledgers = new Map<GroupId, Promise<Ledger>>()

const device = (): Promise<ReplicaOptions> => {
  options ??= Promise.all([IdbStorage.open(), IdbSigner.open()]).then(([storage, signer]) => ({ storage, signer, runtime }))
  return options
}

const transport = () => new WebSocketTransport()

// This phone's device id: the replica its records are written under (ADR-0007).
let deviceId: Promise<string> | undefined
export const thisDevice = (): Promise<string> => {
  deviceId ??= device().then(async ({ signer }) => deviceIdOf(await signer.publicKey()))
  return deviceId
}
const urlOf = (group: GroupId) => `${SYNC_BASE}${group}`

// A join waiting for signal, or for the server to learn the invite (ADR-0007, ADR-0021):
// kept, with the name chosen for it, and tried again by itself.
// `own`: the name is the joiner's (first run, or typed), so joining writes it; the link's
// label may be stale and is never written back over a name someone chose (ADR-0021).
export type PendingJoin = { readonly link: InviteLink; readonly name: string; readonly own: boolean; readonly since: number; readonly reason: JoinWaiting['reason'] }
export type JoinRefusal = JoinRefused['reason']

// What the shell needs before any group: the first-run name, the groups this device is in,
// its joins still waiting, and the links refused this session, by token. Undefined until
// storage is open (DESIGN §10.8).
export type DeviceSnapshot = {
  readonly name: string | undefined
  readonly groups: readonly Ledger[]
  readonly joins: readonly PendingJoin[]
  readonly refused: { readonly [token: string]: JoinRefusal }
}

// The first-run answer lives on the device, beside its key, not in any group's ledger.
const NAME_KEY = 'device:name'
const JOINS_KEY = 'device:joins'

let snapshot: DeviceSnapshot | undefined
let loading: Promise<void> | undefined
const listeners = new Set<() => void>()

const publish = (next: DeviceSnapshot) => {
  snapshot = next
  for (const listener of [...listeners]) listener()
}

// Every group this device holds an identity in, once its replica is open.
const known = new Set<Ledger>()

// Merges this phone has not been told about yet, by expense: shown once on the balance (owner,
// 2026-12-07). Only a merge on an expense this phone already held counts, so a phone that
// joins, or opens with merges already stored, is not told about the past. Kept in memory,
// like the joined note.
const untold = new Map<GroupId, Set<string>>()

function watchMerges(replica: Replica): void {
  const told = new Set<string>()
  const held = new Set<string>()
  const pending = new Set<string>()
  untold.set(replica.group, pending)
  const look = () => {
    for (const e of replica.getSnapshot().expenses) {
      const merge = mergeOf(e)
      if (merge !== null && !told.has(merge.key)) {
        told.add(merge.key)
        if (held.has(e.id)) pending.add(e.id)
      }
      held.add(e.id)
    }
  }
  look()
  replica.subscribe(look)
}

// Takes the merges not yet told for a group, so each is told once.
export function takeMerges(group: GroupId): readonly string[] {
  const pending = untold.get(group)
  if (pending === undefined || pending.size === 0) return []
  const taken = [...pending]
  pending.clear()
  return taken
}

const started = (replica: Replica): Ledger => {
  watchMerges(replica)
  const driver = new SyncDriver(replica, { transport: transport(), runtime, url: urlOf(replica.group) })
  const ledger = { replica, sync: new SyncStore(replica, driver, runtime), driver }
  driver.start()
  known.add(ledger)
  if (snapshot !== undefined) publish({ ...snapshot, groups: [...known] })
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

// Joined this session, and as whom: the balance says so once (04-join-4).
const joinedAs = new Map<GroupId, string>()
export const justJoined = (group: GroupId): string | undefined => joinedAs.get(group)
export const forgetJoined = (group: GroupId): void => {
  joinedAs.delete(group)
}

const readJoins = (text: string | undefined): PendingJoin[] => {
  if (text === undefined || text === '') return []
  try {
    const x: unknown = JSON.parse(text)
    return Array.isArray(x) ? (x as PendingJoin[]) : []
  } catch {
    return []
  }
}

async function saveJoins(joins: readonly PendingJoin[], refused: DeviceSnapshot['refused']): Promise<void> {
  const { storage } = await device()
  await storage.setMeta(JOINS_KEY, JSON.stringify(joins))
  await loading
  if (snapshot !== undefined) publish({ ...snapshot, joins, refused })
}

const currentJoins = (): readonly PendingJoin[] => snapshot?.joins ?? []
const inflight = new Map<string, Promise<'joined' | PendingJoin | JoinRefusal>>()

// One attempt at a time per link: two at once would both redeem and both open the group.
export function joinGroup(link: InviteLink, name: string, own: boolean): Promise<'joined' | PendingJoin | JoinRefusal> {
  let attempt = inflight.get(link.token)
  if (attempt === undefined) {
    attempt = tryJoin(link, name, own).finally(() => inflight.delete(link.token))
    inflight.set(link.token, attempt)
  }
  return attempt
}

async function tryJoin(link: InviteLink, name: string, own: boolean): Promise<'joined' | PendingJoin | JoinRefusal> {
  const o = await device()
  // The join screen asked the first-run question when there was no answer yet (ADR-0007).
  if ((await o.storage.getMeta(NAME_KEY)) === undefined) await setDeviceName(name)
  const already = ledgers.get(link.group)
  const result = await Replica.join({ ...o, transport: transport(), url: urlOf(link.group) }, { group: link.group, token: link.token, ...(own ? { name } : {}) })
  const others = currentJoins().filter((j) => j.link.token !== link.token)
  const refused = { ...(snapshot?.refused ?? {}) }
  if (result.status === 'joined') {
    if (already === undefined) {
      ledgers.set(link.group, Promise.resolve(started(result.replica)))
      joinedAs.set(link.group, name)
    } else {
      // Joined again after the server refused this phone: the same replica, syncing again;
      // what it held now sends (state 07).
      const ledger = await already
      ledger.driver.start()
      joinedAs.set(link.group, name)
    }
    await saveJoins(others, refused)
    return 'joined'
  }
  if (result.status === 'refused') {
    refused[link.token] = result.reason
    await saveJoins(others, refused)
    return result.reason
  }
  const pending: PendingJoin = { link, name, own, since: result.since, reason: result.reason }
  await saveJoins([...others, pending], refused)
  retrySoon()
  return pending
}

// Waiting joins are tried again with the sync driver's backoff while the app is open, and
// on every start (ADR-0021). No deadline: only an expired link stops it (ADR-0007).
let retryTimer: ReturnType<typeof setTimeout> | undefined
let retries = 0

function retrySoon(): void {
  if (retryTimer !== undefined || currentJoins().length === 0) return
  const wait = Math.max(BACKOFF.base, backoffDelay(retries, Math.random(), BACKOFF))
  retryTimer = setTimeout(async () => {
    retryTimer = undefined
    retries += 1
    for (const join of currentJoins()) await joinGroup(join.link, join.name, join.own).catch(() => undefined)
    if (currentJoins().length === 0) retries = 0
    else retrySoon()
  }, wait)
}

async function load(): Promise<void> {
  const { storage } = await device()
  const [name, ids, joins] = await Promise.all([storage.getMeta(NAME_KEY), storage.groups(), storage.getMeta(JOINS_KEY)])
  await Promise.allSettled(ids.map(openLedger))
  publish({ name, groups: [...known], joins: readJoins(joins), refused: {} })
  retrySoon()
}

export const deviceStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    // A storage that will not open leaves the shell on --field (DESIGN §10.8).
    loading ??= load().catch(() => undefined)
    return () => {
      listeners.delete(listener)
    }
  },
  getSnapshot: (): DeviceSnapshot | undefined => snapshot,
}

export async function setDeviceName(name: string): Promise<void> {
  const { storage } = await device()
  await storage.setMeta(NAME_KEY, name)
  await loading
  if (snapshot !== undefined) publish({ ...snapshot, name })
}
