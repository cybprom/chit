// One tab or window writes at a time (ADR-0023). Only the holder of the writer lock opens
// this profile's storage, key, replicas and sockets; every other tab shows DESIGN §10.46.
import type { GroupId, Record, StorageAdapter } from 'chit-ledger'
import { useSyncExternalStore } from 'react'

export type TabState = 'waiting' | 'active' | 'elsewhere'

const LOCK = 'tally:writer'
const CHANNEL = 'tally:writer'
// Long enough for this tab's previous page to let go on a reload.
const GRACE = 500
// A holder that does not answer by then is frozen or gone, so not writing.
const ANSWER = 3000
const TAKE_KEY = 'tally:take'

let state: TabState = 'waiting'
let everActive = false
let handingOver = false
let release: (() => void) | undefined
let acked: (() => void) | undefined
let channel: BroadcastChannel | undefined
const listeners = new Set<() => void>()
const closers = new Set<() => Promise<void>>()
// Unique to this tab, so `query()` tells which clientId is ours.
const tabLock = `tally:tab:${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`

let activated: () => void = () => undefined
const active = new Promise<void>((resolve) => {
  activated = resolve
})

const set = (next: TabState): void => {
  state = next
  for (const listener of [...listeners]) listener()
}

const locking = (): boolean => typeof navigator.locks?.request === 'function' && typeof BroadcastChannel === 'function'

// Resolves once this tab may open storage; never, in a tab that waits.
export const whenActive = (): Promise<void> => active

// Run when this tab hands over or loses the lock: stop syncing, finish writes, close.
export const onRelease = (close: () => Promise<void>): void => {
  closers.add(close)
}

const closeAll = async (): Promise<void> => {
  await Promise.allSettled([...closers].map((close) => close()))
}

function becameActive(): void {
  everActive = true
  set('active')
  activated()
}

// Stolen while frozen, or taken by a tab that never heard back: stop at once.
function lost(): void {
  if (state !== 'active') return
  release = undefined
  set('elsewhere')
  void closeAll()
}

async function handOver(): Promise<void> {
  if (state !== 'active' || handingOver) return
  handingOver = true
  await closeAll()
  release?.()
  release = undefined
  handingOver = false
  set('elsewhere')
}

// Granted, or not (unavailable within the signal, or aborted). Held until `release`.
function acquire(options: LockOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let granted = false
    navigator.locks
      .request(LOCK, options, (lock) => {
        if (lock === null) {
          resolve(false)
          return undefined
        }
        granted = true
        resolve(true)
        return new Promise<void>((done) => {
          release = done
        })
      })
      .catch(() => {
        if (granted) lost()
        else resolve(false)
      })
  })
}

const within = (ms: number): { signal: AbortSignal; stop: () => void } => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  return { signal: controller.signal, stop: () => clearTimeout(timer) }
}

let taking = false
async function takeOver(): Promise<void> {
  if (taking) return
  taking = true
  const wait = within(ANSWER)
  // Answered: the holder is finishing a write, however long that takes.
  acked = wait.stop
  channel?.postMessage('take')
  let granted = await acquire({ signal: wait.signal })
  wait.stop()
  acked = undefined
  if (!granted) granted = await acquire({ steal: true })
  taking = false
  if (granted) becameActive()
}

// "Use Tally here". A tab that was active before starts again from a reload, so nothing it
// had open carries over.
export async function takeOverHere(): Promise<void> {
  if (!everActive) return takeOver()
  sessionStorage.setItem(TAKE_KEY, '1')
  location.reload()
}

let deaf = false

export function startOneTab(): void {
  if (!locking()) {
    becameActive()
    return
  }
  // Held before the writer lock is asked for, so the first write's check can find it.
  new Promise<void>((named) => {
    void navigator.locks.request(tabLock, () => {
      named()
      return new Promise<never>(() => undefined)
    })
  }).then(begin)
}

function begin(): void {
  channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (event: MessageEvent) => {
    if (event.data === 'ack') acked?.()
    if (event.data !== 'take' || state !== 'active' || deaf) return
    channel?.postMessage('ack')
    void handOver()
  }
  const take = sessionStorage.getItem(TAKE_KEY) === '1'
  sessionStorage.removeItem(TAKE_KEY)
  if (take) {
    void takeOver()
    return
  }
  // Not queued: a waiting tab must not take the lock when the active one reloads.
  const grace = within(GRACE)
  void acquire({ signal: grace.signal }).then((granted) => {
    grace.stop()
    if (granted) becameActive()
    else set('elsewhere')
  })
}

async function holding(): Promise<boolean> {
  if (state !== 'active') return false
  if (!locking()) return true
  const { held = [] } = await navigator.locks.query()
  const me = held.find((l) => l.name === tabLock)?.clientId
  return me !== undefined && held.some((l) => l.name === LOCK && l.clientId === me) && state === 'active'
}

export class LostLock extends Error {
  constructor() {
    super('tally: this tab no longer holds the writer lock (ADR-0023)')
  }
}

// Writes held back for a test, to put one in flight across a takeover.
let gate: Promise<void> = Promise.resolve()
let opened: () => void = () => undefined

export type Guarded = StorageAdapter & { closeWhenIdle(): Promise<void> }

// Every write asks first whether this tab still holds the lock, so a stolen tab writes
// nothing more. The core stores before its set takes a record (ADR-0010), so a refused
// write leaves the replica as it was.
export function guarded(storage: StorageAdapter & { close(): void }): Guarded {
  let inflight = 0
  let shut = false
  let idle: (() => void)[] = []
  const write = async (run: () => Promise<void>): Promise<void> => {
    inflight += 1
    try {
      await gate
      if (shut || !(await holding())) throw new LostLock()
      await run()
    } finally {
      inflight -= 1
      if (inflight === 0) {
        for (const done of idle) done()
        idle = []
      }
    }
  }
  return {
    groups: () => storage.groups(),
    load: (group: GroupId) => storage.load(group),
    getMeta: (key: string) => storage.getMeta(key),
    append: (group: GroupId, records: Record[]) => write(() => storage.append(group, records)),
    setMeta: (key: string, value: string) => write(() => storage.setMeta(key, value)),
    ...(storage.estimate ? { estimate: storage.estimate.bind(storage) } : {}),
    async closeWhenIdle() {
      // A write queued behind one in flight reaches storage within a task.
      do {
        while (inflight > 0) await new Promise<void>((done) => idle.push(done))
        await new Promise((done) => setTimeout(done, 0))
      } while (inflight > 0)
      shut = true
      storage.close()
    },
  }
}

export const useTab = (): TabState =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )

// For e2e, through the dev hook only.
export const oneTabTesting = {
  holdWrites(): void {
    gate = new Promise((resolve) => {
      opened = resolve
    })
  },
  releaseWrites(): void {
    opened()
    gate = Promise.resolve()
  },
  // Stops answering, as a frozen tab would, while still running.
  deafen(): void {
    deaf = true
  },
  state: (): TabState => state,
}
