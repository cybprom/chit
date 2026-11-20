// In-memory adapters for tests, benchmarks and Node (ARCHITECTURE §8).
import type { GroupId, Runtime, StorageAdapter } from './adapters.ts'
import { compareText } from './clock.ts'
import type { Record } from './record.ts'

const dotKey = (record: Record): string => `${record.dot.replica}:${record.dot.seq}`

export class MemoryStorage implements StorageAdapter {
  readonly #logs = new Map<GroupId, { records: Record[]; dots: Set<string> }>()
  readonly #meta = new Map<string, string>()
  #bytes = 0
  // Makes the next append reject, as a full disk would.
  failNext = false

  async groups(): Promise<GroupId[]> {
    return [...this.#logs.keys()].sort(compareText)
  }

  async *load(group: GroupId): AsyncIterable<Record[]> {
    const log = this.#logs.get(group)
    if (log !== undefined && log.records.length > 0) yield log.records.map(copy)
  }

  async append(group: GroupId, records: Record[]): Promise<void> {
    if (this.failNext) {
      this.failNext = false
      throw new Error('storage: append failed')
    }
    // Copied as a real store would serialise them; the caller keeps its objects.
    const texts = records.map((record) => JSON.stringify(record))
    const log = this.#logs.get(group) ?? { records: [], dots: new Set<string>() }
    this.#logs.set(group, log)
    records.forEach((record, i) => {
      const key = dotKey(record)
      if (log.dots.has(key)) return
      log.dots.add(key)
      const text = texts[i] ?? ''
      log.records.push(JSON.parse(text))
      this.#bytes += text.length
    })
  }

  async getMeta(key: string): Promise<string | undefined> {
    return this.#meta.get(key)
  }

  async setMeta(key: string, value: string): Promise<void> {
    this.#meta.set(key, value)
  }

  async estimate(): Promise<{ bytes: number }> {
    return { bytes: this.#bytes }
  }
}

const copy = (record: Record): Record => JSON.parse(JSON.stringify(record))

// A clock that moves only when told, and a seeded generator, so runs replay exactly.
export class ManualRuntime implements Runtime {
  #now = 0
  #state: number
  #next = 0
  readonly #timers = new Map<number, { at: number; fn: () => void }>()

  constructor(seed: number) {
    this.#state = seed >>> 0 || 1
  }

  now(): number {
    return this.#now
  }

  // xorshift32: not cryptographic, only reproducible.
  randomBytes(n: number): Uint8Array {
    const out = new Uint8Array(n)
    for (let i = 0; i < n; i += 1) {
      let x = this.#state
      x ^= x << 13
      x ^= x >>> 17
      x ^= x << 5
      this.#state = x >>> 0
      out[i] = this.#state & 0xff
    }
    return out
  }

  setTimer(ms: number, fn: () => void): unknown {
    this.#next += 1
    this.#timers.set(this.#next, { at: this.#now + ms, fn })
    return this.#next
  }

  clearTimer(handle: unknown): void {
    if (typeof handle === 'number') this.#timers.delete(handle)
  }

  // Fires due timers in time order, then by when they were set.
  advance(ms: number): void {
    const until = this.#now + ms
    for (;;) {
      const due = [...this.#timers.entries()].filter(([, t]) => t.at <= until).sort(([a, x], [b, y]) => x.at - y.at || a - b)[0]
      if (due === undefined) break
      const [handle, timer] = due
      this.#timers.delete(handle)
      this.#now = timer.at
      timer.fn()
    }
    this.#now = until
  }
}
