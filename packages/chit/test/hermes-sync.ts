// Replicas over MemoryStorage syncing through a faulty MemoryHub, using only the public
// entry point, so Hermes runs Replica, Session and SyncDriver as an app would. Each run
// reopens one device from its storage mid-run. Framework-free.
import { type ExpenseInput, ManualRuntime, MemoryHub, MemorySigner, MemoryStorage, type Runtime, Replica, SyncDriver } from '../src/index.ts'
// Joining a group has no public API yet (ADR-0007): a device is given its member directly.
import { identityKey } from '../src/replica.ts'

declare const setTimeout: (fn: () => void, ms: number) => unknown

// Fires one timer at a time and drains every promise job before the next. Firing several
// at once lets devices' async chains interleave by how many ticks a promise takes, which
// differs between engines, and that reorders draws from the shared generator.
class SteppedRuntime implements Runtime {
  readonly #inner: ManualRuntime
  #now = 0
  #next = 0
  readonly #timers = new Map<number, { at: number; fn: () => void }>()
  constructor(seed: number) {
    this.#inner = new ManualRuntime(seed)
  }
  now(): number {
    return this.#now
  }
  randomBytes(n: number): Uint8Array {
    return this.#inner.randomBytes(n)
  }
  setTimer(ms: number, fn: () => void): unknown {
    this.#next += 1
    this.#timers.set(this.#next, { at: this.#now + ms, fn })
    return this.#next
  }
  clearTimer(handle: unknown): void {
    if (typeof handle === 'number') this.#timers.delete(handle)
  }
  async advance(ms: number): Promise<void> {
    const until = this.#now + ms
    for (;;) {
      await drain()
      const due = [...this.#timers.entries()].filter(([, t]) => t.at <= until).sort(([a, x], [b, y]) => x.at - y.at || a - b)[0]
      if (due === undefined) break
      this.#timers.delete(due[0])
      this.#now = due[1].at
      due[1].fn()
    }
    this.#now = until
  }
}

// A macrotask runs only once the microtask queue is empty (Hermes: -Xmicrotask-queue).
const drain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

type Device = { name: string; storage: MemoryStorage; replica: Replica; driver: SyncDriver; reopened: boolean }

export type SyncTally = { runs: number; writes: number; refused: number; reopened: number; hubOffline: number; frames: number; dropped: number }

const STEP = 50

export async function syncRun(seed: number, tally: SyncTally): Promise<string> {
  const runtime = new SteppedRuntime(seed)
  const roll = (n: number): number => (runtime.randomBytes(1)[0] ?? 0) % n
  const hub = new MemoryHub(runtime, { faults: { drop: 0.1, duplicate: 0.1, delay: 120 }, chunk: 3, stallMs: 1000 })
  const driverFor = (replica: Replica) =>
    new SyncDriver(replica, { transport: hub.transport(), runtime, url: 'memory://group', stallMs: 1000, backoff: { base: 100, cap: 2000 }, chunk: 3 })

  const firstStorage = new MemoryStorage()
  const first = await Replica.createGroup({ storage: firstStorage, runtime, signer: new MemorySigner('r0') }, { name: 'Lisbon', currency: 'EUR', member: 'Maya' })
  const devices: Device[] = [{ name: 'r0', storage: firstStorage, replica: first, driver: driverFor(first), reopened: false }]
  for (let i = 1; i < 2 + roll(3); i++) {
    const storage = new MemoryStorage()
    await storage.setMeta(identityKey(first.group), first.member)
    const replica = await Replica.open({ storage, runtime, signer: new MemorySigner(`r${i}`) }, first.group)
    devices.push({ name: `r${i}`, storage, replica, driver: driverFor(replica), reopened: false })
  }
  for (const d of devices) d.driver.start()

  const input = (d: Device, amountMinor: number): ExpenseInput => {
    const members = d.replica.getSnapshot().members.map((m) => m.id)
    return { amountMinor, payers: [{ member: d.replica.member, amountMinor }], split: { kind: 'equal', members }, description: `x${amountMinor}`, date: '2026-11-20' }
  }
  const write = async (d: Device) => {
    const expenses = d.replica.getSnapshot().expenses
    const target = expenses[roll(Math.max(expenses.length, 1))]
    const kind = roll(10)
    const amount = 100 + roll(200) * 7
    tally.writes += 1
    try {
      if (kind < 2 && d.replica.getSnapshot().members.length < 4) await d.replica.addMember(`${d.name}-${tally.writes}`)
      else if (kind < 5 || target === undefined) await d.replica.addExpense(input(d, amount))
      else if (kind < 8 && target.status === 'live') await d.replica.editExpense(target.id, input(d, amount))
      else if (target.status === 'live') await d.replica.removeExpense(target.id)
      else await d.replica.addExpense(input(d, amount))
    } catch (error) {
      if (!(error instanceof Error)) throw error
      tally.refused += 1
    }
  }

  for (let step = 0; step < 60; step++) {
    if (roll(4) === 0) {
      const d = devices[roll(devices.length)]
      if (d !== undefined) await write(d)
    }
    if (step === 20 || step === 35) {
      hub.online = !hub.online
      tally.hubOffline += hub.online ? 0 : 1
    }
    if (step === 30) {
      const d = devices[roll(devices.length)]
      if (d !== undefined) {
        d.driver.stop()
        await drain()
        d.replica = await Replica.open({ storage: d.storage, runtime, signer: new MemorySigner(d.name) }, first.group)
        d.driver = driverFor(d.replica)
        d.driver.start()
        d.reopened = true
        tally.reopened += 1
      }
    }
    await runtime.advance(STEP)
  }
  hub.online = true
  hub.faults = {}

  const views = () => devices.map((d) => JSON.stringify(d.replica.getSnapshot()))
  const converged = () => views().every((v) => v === views()[0]) && devices.every((d) => d.driver.status().held === 0)
  for (let i = 0; i < 2000 && !converged(); i++) {
    await runtime.advance(STEP)
  }
  if (!converged()) throw new Error(`sync run ${seed} did not converge`)
  for (const d of devices) {
    const reopened = await Replica.open({ storage: d.storage, runtime, signer: new MemorySigner(d.name) }, first.group)
    if (JSON.stringify(reopened.getSnapshot()) !== views()[0]) throw new Error(`sync run ${seed}: ${d.name} reopened to a different view`)
    d.driver.stop()
  }
  tally.runs += 1
  tally.frames += hub.stats.frames
  tally.dropped += hub.stats.dropped
  return views()[0] ?? ''
}
