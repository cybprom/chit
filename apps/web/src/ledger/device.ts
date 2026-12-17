// This browser profile's device: one storage, one key, one replica and driver per group.
import { BACKOFF, backoffDelay, deviceIdOf, type GroupId, type JoinRefused, type JoinWaiting, Replica, type ReplicaOptions, type Runtime, type StorageAdapter, SyncDriver } from 'chit-ledger'
import { IdbSigner, IdbStorage } from 'chit-ledger-idb'
import { WebSocketTransport } from 'chit-ledger-ws'
import { mergeOf } from '../expense.ts'
import type { InviteLink } from '../invite-link.ts'
import { inviteOfMove, type MoveLink } from '../move-link.ts'
import { guarded, onRelease, whenActive } from './one-tab.ts'
import { SyncStore } from './sync-store.ts'
import { DEFAULT_SYNC_URL } from '../sync-url.ts'

const runtime: Runtime = {
  now: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  setTimer: (ms, fn) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

const SYNC_BASE = import.meta.env.VITE_SYNC_URL ?? DEFAULT_SYNC_URL

export type Ledger = { readonly replica: Replica; readonly sync: SyncStore; readonly driver: SyncDriver }

// The rate proxy beside the sync relay (ADR-0006): ws(s)://host/g/ becomes http(s)://host/rates/.
export const ratesUrl = (code: string): string => new URL(`/rates/${code}`, SYNC_BASE.replace(/^ws/, 'http')).toString()
// The last table fetched for a currency, kept in storage meta with its own date.
const ratesKey = (code: string): string => `rates:${code}`
export const storedRates = async (code: string): Promise<string | undefined> => (await device()).storage.getMeta(ratesKey(code))
export const saveRates = async (code: string, text: string): Promise<void> => (await device()).storage.setMeta(ratesKey(code), text)

// The install guide's answers on this phone (DESIGN §10.45).
const INSTALL_KEY = 'device:install'
export const storedInstall = async (): Promise<string | undefined> => (await device()).storage.getMeta(INSTALL_KEY)
export const saveInstall = async (text: string): Promise<void> => (await device()).storage.setMeta(INSTALL_KEY, text)

// Storage risk (ADR-0014): the answer to the one persistence request, and a saved copy
// waiting for this phone to be up to date before it is added.
const PERSIST_KEY = 'device:persist'
export const storedPersist = async (): Promise<string | undefined> => (await device()).storage.getMeta(PERSIST_KEY)
export const savePersist = async (text: string): Promise<void> => (await device()).storage.setMeta(PERSIST_KEY, text)
const importKey = (group: GroupId): string => `import:${group}`
export const storedImport = async (group: GroupId): Promise<string | undefined> => (await device()).storage.getMeta(importKey(group))
export const saveImport = async (group: GroupId, text: string): Promise<void> => (await device()).storage.setMeta(importKey(group), text)

// Told when this phone writes something of its own: a user action, so storage.ts may ask
// for persistence then and not at launch (ADR-0014).
export const ownWrites = new Set<() => void>()
const wrote = (): void => {
  for (const listener of [...ownWrites]) listener()
}

let options: Promise<ReplicaOptions> | undefined
const ledgers = new Map<GroupId, Promise<Ledger>>()

// Nothing opens until this tab holds the writer lock (ADR-0023).
const device = (): Promise<ReplicaOptions> => {
  options ??= whenActive()
    .then(() => Promise.all([IdbStorage.open(), IdbSigner.open()]))
    .then(([idb, signer]) => {
      const storage = guarded(idb)
      onRelease(async () => {
        for (const ledger of known) ledger.driver.stop()
        if (retryTimer !== undefined) clearTimeout(retryTimer)
        retryTimer = undefined
        await storage.closeWhenIdle()
      })
      return { storage, signer, runtime }
    })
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
// `move`: one group of a move link, joining as yourself (ADR-0019 amendment 2026-12-12).
export type PendingJoin = { readonly link: InviteLink; readonly name: string; readonly own: boolean; readonly since: number; readonly reason: JoinWaiting['reason']; readonly move?: boolean }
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

// What the balance says once, kept in storage meta so a reload neither repeats nor loses it
// (owner, 2026-12-07): the joined note (04-join-4) and merges not yet told (DESIGN §10.42).
const joinedKey = (group: GroupId): string => `joined:${group}`
const mergesKey = (group: GroupId): string => `merges:${group}`
// Claims (owner, 2026-12-08): claims this phone chose to keep waiting on, and put-back
// payments the balance has not yet told.
const waitedKey = (group: GroupId): string => `waited:${group}`
const putBackKey = (group: GroupId): string => `putback:${group}`
// My reopen requests the other side accepted, told once (09-reopen-6a).
const reopenedKey = (group: GroupId): string => `reopened:${group}`
type Told = { readonly told: readonly string[]; readonly pending: readonly string[] }
type Notes = {
  readonly joined: string | undefined
  readonly merges: Told | undefined
  readonly waited: readonly string[]
  readonly putBack: readonly string[]
  readonly reopened: Told | undefined
}

const readStrings = (text: string | undefined): string[] => {
  if (text === undefined || text === '') return []
  try {
    const parsed: unknown = JSON.parse(text)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const readTold = (text: string | undefined): Told | undefined => {
  if (text === undefined || text === '') return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const { told, pending } = parsed as { told?: unknown; pending?: unknown }
    const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === 'string')
    return strings(told) && strings(pending) ? { told, pending } : undefined
  } catch {
    return undefined
  }
}

async function readNotes(storage: StorageAdapter, group: GroupId): Promise<Notes> {
  const [joined, merges, waited, putBack, reopened] = await Promise.all([
    storage.getMeta(joinedKey(group)),
    storage.getMeta(mergesKey(group)),
    storage.getMeta(waitedKey(group)),
    storage.getMeta(putBackKey(group)),
    storage.getMeta(reopenedKey(group)),
  ])
  return { joined: joined === '' ? undefined : joined, merges: readTold(merges), waited: readStrings(waited), putBack: readStrings(putBack), reopened: readTold(reopened) }
}

// Meta writes for one key, in order.
const writes = new Map<string, Promise<void>>()
function saveMeta(storage: StorageAdapter, key: string, value: string): void {
  const next = (writes.get(key) ?? Promise.resolve()).then(() => storage.setMeta(key, value)).catch(() => undefined)
  writes.set(key, next)
}

// Only a merge on an expense this phone already held is told, so joining, or the first open
// with nothing stored, tells nothing of the past.
const untold = new Map<GroupId, { readonly pending: Set<string>; readonly save: () => void }>()

function watchMerges(replica: Replica, storage: StorageAdapter, stored: Told | undefined): void {
  const told = new Set(stored?.told ?? [])
  const pending = new Set(stored?.pending ?? [])
  const held = new Set(stored === undefined ? [] : replica.getSnapshot().expenses.map((e) => e.id))
  const save = () => saveMeta(storage, mergesKey(replica.group), JSON.stringify({ told: [...told], pending: [...pending] }))
  untold.set(replica.group, { pending, save })
  const look = (first: boolean) => {
    let changed = first && stored === undefined
    for (const e of replica.getSnapshot().expenses) {
      const merge = mergeOf(e)
      if (merge !== null && !told.has(merge.key)) {
        told.add(merge.key)
        if (held.has(e.id)) pending.add(e.id)
        changed = true
      }
      held.add(e.id)
    }
    if (changed) save()
  }
  look(true)
  replica.subscribe(() => look(false))
}

// As merges: only a request this phone had seen waiting is told accepted, so joining, or the
// first open with nothing stored, tells nothing of the past.
const untoldReopens = new Map<GroupId, { readonly pending: Set<string>; readonly save: () => void }>()

function watchReopens(replica: Replica, storage: StorageAdapter, stored: Told | undefined): void {
  const told = new Set(stored?.told ?? [])
  const pending = new Set(stored?.pending ?? [])
  const mine = () => replica.getSnapshot().payments.flatMap((p) => p.reopen.filter((q) => q.by === replica.member))
  const seen = new Set(stored === undefined ? [] : mine().map((q) => q.id))
  const save = () => saveMeta(storage, reopenedKey(replica.group), JSON.stringify({ told: [...told], pending: [...pending] }))
  untoldReopens.set(replica.group, { pending, save })
  const look = (first: boolean) => {
    let changed = first && stored === undefined
    for (const q of mine()) {
      if (q.answer === 'accepted' && !told.has(q.id)) {
        told.add(q.id)
        if (seen.has(q.id)) pending.add(q.id)
        changed = true
      }
      seen.add(q.id)
    }
    if (changed) save()
  }
  look(true)
  replica.subscribe(() => look(false))
}

export function takeReopened(group: GroupId): readonly string[] {
  const entry = untoldReopens.get(group)
  if (entry === undefined || entry.pending.size === 0) return []
  const taken = [...entry.pending]
  entry.pending.clear()
  entry.save()
  return taken
}

// Takes the merges not yet told for a group, so each is told once.
export function takeMerges(group: GroupId): readonly string[] {
  const entry = untold.get(group)
  if (entry === undefined || entry.pending.size === 0) return []
  const taken = [...entry.pending]
  entry.pending.clear()
  entry.save()
  return taken
}

const joinedAs = new Map<GroupId, string>()
const waitedOn = new Map<GroupId, string[]>()
const putBackUntold = new Map<GroupId, string[]>()

const saveList = (key: string, list: readonly string[]): void => {
  void device().then(({ storage }) => saveMeta(storage, key, JSON.stringify(list)))
}

// "Keep waiting" on a claim this phone sees has not arrived: the card drops its question.
export const waited = (group: GroupId): readonly string[] => waitedOn.get(group) ?? []
export function keepWaiting(group: GroupId, payment: string): void {
  const list = [...waited(group).filter((id) => id !== payment), payment]
  waitedOn.set(group, list)
  saveList(waitedKey(group), list)
}

// "Put it back": the balance says so once (09-never-arrived-4), wherever it was tapped.
export function rememberPutBack(group: GroupId, payment: string): void {
  const list = [...(putBackUntold.get(group) ?? []).filter((id) => id !== payment), payment]
  putBackUntold.set(group, list)
  saveList(putBackKey(group), list)
}
export function takePutBack(group: GroupId): readonly string[] {
  const taken = putBackUntold.get(group) ?? []
  if (taken.length === 0) return []
  putBackUntold.set(group, [])
  saveList(putBackKey(group), [])
  return taken
}

const started = (replica: Replica, storage: StorageAdapter, notes: Notes): Ledger => {
  if (notes.joined !== undefined) joinedAs.set(replica.group, notes.joined)
  waitedOn.set(replica.group, [...notes.waited])
  putBackUntold.set(replica.group, [...notes.putBack])
  watchMerges(replica, storage, notes.merges)
  watchReopens(replica, storage, notes.reopened)
  const driver = new SyncDriver(replica, { transport: transport(), runtime, url: urlOf(replica.group) })
  const ledger = { replica, sync: new SyncStore(replica, driver, runtime), driver }
  let held = ledger.sync.getSnapshot().status.held
  ledger.sync.subscribe(() => {
    const now = ledger.sync.getSnapshot().status.held
    if (now > held) wrote()
    held = now
  })
  driver.start()
  known.add(ledger)
  if (snapshot !== undefined) publish({ ...snapshot, groups: [...known] })
  return ledger
}

const NO_NOTES: Notes = { joined: undefined, merges: undefined, waited: [], putBack: [], reopened: undefined }

// The ones already open, so a screen of one draws in its first frame.
const open = new Map<GroupId, Ledger>()
export const openedLedger = (group: GroupId): Ledger | undefined => open.get(group)

// Rejects when this device holds no identity in the group (ReplicaError 'no-identity').
export function openLedger(group: GroupId): Promise<Ledger> {
  let ledger = ledgers.get(group)
  if (ledger === undefined) {
    ledger = device().then(async (o) => {
      const replica = await Replica.open(o, group)
      return started(replica, o.storage, await readNotes(o.storage, group))
    })
    ledger.then(
      (l) => open.set(group, l),
      () => ledgers.delete(group),
    )
    ledgers.set(group, ledger)
  }
  return ledger
}

export async function createGroup(group: { readonly name: string; readonly currency: string; readonly member: string }): Promise<Ledger> {
  const o = await device()
  const ledger = started(await Replica.createGroup(o, group), o.storage, NO_NOTES)
  ledgers.set(ledger.replica.group, Promise.resolve(ledger))
  open.set(ledger.replica.group, ledger)
  wrote()
  return ledger
}

// Joined, and as whom: the balance says so once (04-join-4).
export const justJoined = (group: GroupId): string | undefined => joinedAs.get(group)
export const forgetJoined = (group: GroupId): void => {
  if (!joinedAs.delete(group)) return
  void device().then(({ storage }) => saveMeta(storage, joinedKey(group), ''))
}

const rememberJoined = (storage: StorageAdapter, group: GroupId, name: string): void => {
  joinedAs.set(group, name)
  saveMeta(storage, joinedKey(group), name)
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
export function joinGroup(link: InviteLink, name: string, own: boolean, move = false): Promise<'joined' | PendingJoin | JoinRefusal> {
  let attempt = inflight.get(link.token)
  if (attempt === undefined) {
    attempt = tryJoin(link, name, own, move).finally(() => inflight.delete(link.token))
    inflight.set(link.token, attempt)
  }
  return attempt
}

async function tryJoin(link: InviteLink, name: string, own: boolean, move: boolean): Promise<'joined' | PendingJoin | JoinRefusal> {
  const o = await device()
  // The join screen asked the first-run question when there was no answer yet (ADR-0007).
  if ((await o.storage.getMeta(NAME_KEY)) === undefined) await setDeviceName(name)
  const already = ledgers.get(link.group)
  const result = await Replica.join({ ...o, transport: transport(), url: urlOf(link.group) }, { group: link.group, token: link.token, ...(own ? { name } : {}) })
  const others = currentJoins().filter((j) => j.link.token !== link.token)
  const refused = { ...(snapshot?.refused ?? {}) }
  if (result.status === 'joined') {
    if (already === undefined) {
      const ledger = started(result.replica, o.storage, NO_NOTES)
      ledgers.set(link.group, Promise.resolve(ledger))
      open.set(link.group, ledger)
      rememberJoined(o.storage, link.group, name)
    } else {
      // Joined again after the server refused this phone: the same replica, syncing again;
      // what it held now sends (state 07).
      const ledger = await already
      ledger.driver.start()
      rememberJoined(o.storage, link.group, name)
    }
    await saveJoins(others, refused)
    return 'joined'
  }
  if (result.status === 'refused') {
    refused[link.token] = result.reason
    await saveJoins(others, refused)
    return result.reason
  }
  const pending: PendingJoin = { link, name, own, since: result.since, reason: result.reason, ...(move ? { move } : {}) }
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
    for (const join of currentJoins()) await joinGroup(join.link, join.name, join.own, join.move === true).catch(() => undefined)
    if (currentJoins().length === 0) retries = 0
    else retrySoon()
  }, wait)
}

// The network may be back: every driver and any waiting join retry within the first
// backoff window. A hint only; nothing shown changes until a socket says so (ADR-0013).
export function nudgeAll(): void {
  for (const ledger of known) ledger.driver.nudge()
  if (retryTimer === undefined) return
  clearTimeout(retryTimer)
  retryTimer = undefined
  retries = 0
  retrySoon()
}

// Every group of a move link not already on this phone, one after another: each is its own
// join, so one that waits or is refused leaves the others to finish (ADR-0019 amendment
// 2026-12-12). Your name is that member's already, so nothing renames it.
export async function joinMove(move: MoveLink): Promise<void> {
  for (const g of move.groups) {
    if (ledgers.has(g.group)) continue
    await joinGroup(inviteOfMove(move, g), move.as, false, true).catch(() => undefined)
  }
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
