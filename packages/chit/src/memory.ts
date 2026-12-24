// In-memory adapters for tests, benchmarks and Node (ARCHITECTURE §8).
import type { GroupId, Runtime, Signer, StorageAdapter, TransportAdapter } from './adapters.ts'
import { inviteOf, PUBLIC_KEY_BYTES, parseRedeem, revokeOf, SIGNATURE_BYTES, sha256, tokenHashOf, toBase64Url } from './auth.ts'
import { compareText } from './clock.ts'
import { random01, STALL_MS, Watchdog } from './driver.ts'
import type { VersionVector } from './clock.ts'
import type { Record } from './record.ts'
import { RecordSet } from './set.ts'
import { PING, PONG, parseActivity } from './presence.ts'
import { type CloseReason, type Output, type Received, Session } from './sync.ts'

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
    if (records.length === 0) return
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

// A Signer for tests and Node runs: a stable key derived from a name, so device ids are
// reproducible. Its signatures are not ECDSA and no server accepts them.
export class MemorySigner implements Signer {
  readonly #key: Uint8Array

  constructor(name: string) {
    this.#key = MemorySigner.keyOf(name)
  }

  static keyOf(name: string): Uint8Array {
    const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff)
    const key = new Uint8Array(PUBLIC_KEY_BYTES)
    key[0] = 4
    key.set(sha256(ascii(name)), 1)
    key.set(sha256(ascii(`${name}.`)), 33)
    return key
  }

  async publicKey(): Promise<Uint8Array> {
    return this.#key.slice()
  }

  async sign(bytes: Uint8Array): Promise<Uint8Array> {
    const joined = new Uint8Array(this.#key.length + bytes.length)
    joined.set(this.#key)
    joined.set(bytes, this.#key.length)
    const digest = sha256(joined)
    const out = new Uint8Array(SIGNATURE_BYTES)
    out.set(digest)
    out.set(digest, 32)
    return out
  }
}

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

// Probabilities per frame, and the most a frame may be delayed. Different delays reorder.
// `hibernate`: the chance the hub sleeps before handling a frame it receives.
export type Faults = { readonly drop?: number; readonly duplicate?: number; readonly delay?: number; readonly hibernate?: number }

export type HubStats = {
  connects: number
  // Times every server session was thrown away and rebuilt, sockets kept open.
  hibernations: number
  frames: number
  dropped: number
  duplicated: number
  // Delivered after a frame sent later on the same link and direction.
  overtaken: number
  // Records per chunk the hub sent.
  chunks: number[]
  // Sessions the hub closed, by reason.
  closes: { [reason: string]: number }
}

type Peer = {
  session: Session
  readonly on: { open(): void; message(text: string): void; close(reason: string): void }
  readonly watchdog: Watchdog
  readonly sent: { up: number; down: number }
  readonly delivered: { up: number; down: number }
  alive: boolean
}

// A sync server in memory, for tests: one group, the server role of the same Session,
// persisting by holding records in a RecordSet. Frames travel by Runtime timers.
export class MemoryHub {
  readonly set = new RecordSet()
  readonly stats: HubStats = { connects: 0, hibernations: 0, frames: 0, dropped: 0, duplicated: 0, overtaken: 0, chunks: [], closes: {} }
  faults: Faults
  readonly #runtime: Runtime
  readonly #chunk: number | undefined
  readonly #stallMs: number
  readonly #peers = new Set<Peer>()
  #online = true

  constructor(runtime: Runtime, options: { readonly faults?: Faults; readonly chunk?: number; readonly stallMs?: number } = {}) {
    this.#runtime = runtime
    this.faults = options.faults ?? {}
    this.#chunk = options.chunk
    this.#stallMs = options.stallMs ?? STALL_MS
  }

  get online(): boolean {
    return this.#online
  }

  // Offline closes every connection and refuses new ones.
  set online(value: boolean) {
    this.#online = value
    if (!value) for (const peer of [...this.#peers]) this.#end(peer, 'offline')
  }

  transport(): TransportAdapter {
    return { connect: (_url, on) => this.#connect(on) }
  }

  // Answers a redeem from the invites the hub holds, as the relay does from its table: for
  // Replica.join in tests and Node runs. Signatures go unchecked and invites never expire, as
  // this hub checks no auth (ADR-0010 amendment 2026-12-24).
  joins(): TransportAdapter {
    return {
      connect: (_url, on) => {
        let alive = true
        const close = (reason: string) => {
          if (!alive) return
          alive = false
          this.#runtime.setTimer(1, () => on.close(reason))
        }
        if (!this.#online) {
          close('offline')
          return { send: () => undefined, close: () => undefined }
        }
        const nonce = toBase64Url(this.#runtime.randomBytes(16))
        this.#runtime.setTimer(1, () => {
          if (!alive) return
          on.open()
          on.message(JSON.stringify({ t: 'challenge', nonce }))
        })
        return {
          send: (text) => {
            if (!alive) return
            const redeem = parseRedeem(text)
            if (redeem === undefined) return close('malformed')
            const answer = this.#redeem(tokenHashOf(redeem.token))
            if (answer.startsWith('member:')) this.#runtime.setTimer(1, () => alive && on.message(JSON.stringify({ t: 'joined', member: answer.slice(7) })))
            else close(answer)
          },
          close: () => {
            alive = false
          },
        }
      },
    }
  }

  #redeem(hash: string): string {
    let member: string | undefined
    for (const record of this.set.records()) {
      const revoked = revokeOf(record.body)
      if (revoked !== undefined && 'tokenHash' in revoked && revoked.tokenHash === hash) return 'cancelled'
      const invite = inviteOf(record.body)
      if (invite?.tokenHash === hash) member = invite.member
    }
    return member === undefined ? 'not-known' : `member:${member}`
  }

  #connect(on: Peer['on']): { send(text: string): void; close(): void } {
    this.stats.connects += 1
    if (!this.#online) {
      this.#runtime.setTimer(1, () => on.close('offline'))
      return { send: () => undefined, close: () => undefined }
    }
    const session = new Session('server', this.set, this.#chunk === undefined ? {} : { chunk: this.#chunk })
    const peer: Peer = {
      session,
      on,
      watchdog: new Watchdog(this.#runtime, this.#stallMs, () => this.#close(peer, 'stalled')),
      sent: { up: 0, down: 0 },
      delivered: { up: 0, down: 0 },
      alive: true,
    }
    this.#peers.add(peer)
    this.#runtime.setTimer(1, () => {
      if (!peer.alive) return
      on.open()
      this.#run(peer, session.open())
    })
    return {
      send: (text) => this.#travel(peer, 'up', () => this.#heard(peer, text)),
      close: () => this.#forget(peer),
    }
  }

  #heard(peer: Peer, text: string): void {
    // As the server's platform answers a ping; presence is the relay's, not modelled here.
    if (text === PING) {
      this.#travel(peer, 'down', () => peer.on.message(PONG))
      return
    }
    if (parseActivity(text) !== undefined) return
    const { hibernate = 0 } = this.faults
    if (hibernate > 0 && random01(this.#runtime) < hibernate) this.hibernate()
    this.#run(peer, peer.session.frame(text), true)
  }

  // Loses every session as a sleeping Durable Object does; sockets stay open. Each is
  // rebuilt from a random lower bound of what it knew the client held (ADR-0017).
  hibernate(): void {
    this.stats.hibernations += 1
    const options = this.#chunk === undefined ? {} : { chunk: this.#chunk }
    for (const peer of [...this.#peers]) {
      const before = peer.session
      if (before.phase === 'handshake') {
        peer.session = new Session('server', this.set, options)
        continue
      }
      peer.session = Session.resume(this.set, this.#lowerBound(before.peer()), options)
      this.#run(peer, peer.session.open())
    }
  }

  #lowerBound(vector: VersionVector): VersionVector {
    const out: { [replica: string]: number } = {}
    for (const replica of Object.keys(vector).sort(compareText)) {
      const seq = Math.floor(random01(this.#runtime) * ((vector[replica] ?? 0) + 1))
      if (seq > 0) out[replica] = seq
    }
    return out
  }

  #run(peer: Peer, out: readonly Output[], heard = false): void {
    if (!peer.alive) return
    for (const o of out) {
      if (o.kind === 'send') {
        if (o.records > 0) this.stats.chunks.push(o.records)
        this.#travel(peer, 'down', () => peer.on.message(o.text))
      } else if (o.kind === 'receive') {
        const before = this.set.size
        this.#run(peer, peer.session.received(this.#store(o.records)))
        // Persist, acknowledge, then relay (ADR-0013).
        if (this.set.size > before) for (const other of [...this.#peers]) if (other !== peer) this.#run(other, other.session.grew())
      } else {
        this.#close(peer, o.reason)
        return
      }
    }
    if (peer.alive) peer.watchdog.update(peer.session.awaiting(), heard)
  }

  #store(records: readonly Record[]): Received {
    const results = this.set.preview(records)
    if (results.includes('mismatch')) return 'mismatch'
    records.forEach((record, i) => {
      if (results[i] === 'added') this.set.ingest(record)
    })
    return results.some((r) => r === 'gap' || r === 'missing-deps') ? 'declined' : 'ok'
  }

  #travel(peer: Peer, way: 'up' | 'down', deliver: () => void): void {
    if (!peer.alive) return
    const { drop = 0, duplicate = 0, delay = 0 } = this.faults
    const index = ++peer.sent[way]
    this.stats.frames += 1
    if (random01(this.#runtime) < drop) {
      this.stats.dropped += 1
      return
    }
    const copies = random01(this.#runtime) < duplicate ? 2 : 1
    if (copies === 2) this.stats.duplicated += 1
    for (let i = 0; i < copies; i++) {
      this.#runtime.setTimer(1 + Math.floor(random01(this.#runtime) * delay), () => {
        if (!peer.alive) return
        if (index < peer.delivered[way]) this.stats.overtaken += 1
        peer.delivered[way] = Math.max(peer.delivered[way], index)
        deliver()
      })
    }
  }

  // The hub ends the session and tells the client.
  #close(peer: Peer, reason: CloseReason): void {
    this.stats.closes[reason] = (this.stats.closes[reason] ?? 0) + 1
    this.#end(peer, reason)
  }

  #end(peer: Peer, reason: string): void {
    if (!peer.alive) return
    this.#forget(peer)
    this.#runtime.setTimer(1, () => peer.on.close(reason))
  }

  // The client closed: no event back to it.
  #forget(peer: Peer): void {
    peer.alive = false
    peer.watchdog.clear()
    this.#peers.delete(peer)
  }
}
