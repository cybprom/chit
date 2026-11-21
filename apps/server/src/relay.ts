// One group's relay: the core's server Session per socket, over a RecordSet rebuilt from
// SQLite. Ingest is the client's: shape, gap, deps held, one dot one record (I11, I17),
// plus authorship (I13). A socket gets nothing but a challenge until its device signs
// it (I12, ADR-0018). Hibernation keeps sockets and drops this object; each session is
// rebuilt from what its socket's attachment says (ADR-0017).
import {
  type Auth,
  type CloseReason,
  compareText,
  deviceIdOf,
  fromBase64Url,
  groupIdOf,
  type Output,
  parseAuth,
  type Record,
  RecordSet,
  type Received,
  Session,
  toBase64Url,
  type VersionVector,
} from 'chit-ledger'
import { verifyAuth } from './auth.ts'
import type { Socket, Sql } from './sql.ts'

// Application close code; the reason is the session's CloseReason, which the client's
// driver reads to decide whether to retry (ADR-0009, third amendment).
export const CLOSE_CODE = 4000

// The platform allows 16 KiB per attachment; the relay keeps to half.
export const ATTACHMENT_BUDGET = 8192

// How long a socket may stay unauthenticated (ARCHITECTURE §10).
export const AUTH_TIMEOUT_MS = 10_000

// `group`: from the URL the socket opened, which is what routed it to this object.
type Pending = { readonly nonce: string; readonly since: number; readonly group: string }
type Bound = { readonly device: string; readonly member: string }
// `peer: null`: the hello has not arrived, so the session is still in its handshake.
type Attachment = { readonly auth: Pending | Bound; readonly peer: VersionVector | null }
type Entry = { readonly session: Session; readonly auth: Bound }

export type RelayOptions = {
  readonly chunk?: number
  readonly now?: () => number
  readonly random?: (n: number) => Uint8Array
}

const SCHEMA = [
  // id is append order, which is a causal order (ADR-0010 amendment). lamport is the
  // set's derived value, kept so a delta can be ordered without the set (ADR-0002).
  'CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, replica TEXT NOT NULL, seq INTEGER NOT NULL, lamport INTEGER NOT NULL, json TEXT NOT NULL, UNIQUE (replica, seq))',
  // The server's authority on who a device is. device.bind records are not read (ADR-0018).
  'CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, member TEXT NOT NULL, key TEXT NOT NULL)',
]

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

// Any pointwise-lower vector is a safe resume point; dropping the lowest entries costs
// the smallest resend.
export const trimVector = (vector: VersionVector, budget: number): VersionVector => {
  if (bytes(vector) <= budget) return vector
  const entries = Object.entries(vector).sort(([a, x], [b, y]) => y - x || compareText(a, b))
  const kept: { [replica: string]: number } = {}
  for (const [replica, seq] of entries) {
    kept[replica] = seq
    if (bytes(kept) > budget) {
      delete kept[replica]
      break
    }
  }
  return kept
}

const isObject = (x: unknown): x is { [k: string]: unknown } => typeof x === 'object' && x !== null && !Array.isArray(x)
const isPending = (x: unknown): x is Pending => isObject(x) && typeof x.nonce === 'string' && typeof x.since === 'number' && typeof x.group === 'string'
const isBound = (x: unknown): x is Bound => isObject(x) && typeof x.device === 'string' && typeof x.member === 'string'
const isAttachment = (x: unknown): x is Attachment =>
  isObject(x) && (isPending(x.auth) || isBound(x.auth)) && (x.peer === null || isObject(x.peer))

const isGenesis = (key: Uint8Array, salt: string | undefined, group: string): boolean => {
  const bytes = salt === undefined ? undefined : fromBase64Url(salt)
  return bytes !== undefined && groupIdOf(key, bytes) === group
}

export class GroupRelay {
  readonly #sql: Sql
  readonly #sockets: () => Iterable<Socket>
  readonly #chunk: number | undefined
  readonly #now: () => number
  readonly #random: (n: number) => Uint8Array
  readonly #set = new RecordSet()
  readonly #devices = new Map<string, { readonly member: string; readonly key: string }>()
  #sessions: Map<Socket, Entry> | undefined
  // Unauthenticated sockets, with when each was challenged.
  readonly #pending = new Map<Socket, Pending>()
  readonly #verifying = new Set<Socket>()
  readonly #gone = new WeakSet<Socket>()
  // A write that failed after the set took its records. The set is ahead of the disk, so
  // nothing more is served; the owner must start a new relay from SQLite.
  #failed: unknown

  constructor(sql: Sql, sockets: () => Iterable<Socket>, options: RelayOptions = {}) {
    this.#sql = sql
    this.#sockets = sockets
    this.#chunk = options.chunk
    this.#now = options.now ?? (() => Date.now())
    this.#random = options.random ?? ((n) => crypto.getRandomValues(new Uint8Array(n)))
    for (const statement of SCHEMA) sql.exec(statement)
    for (const row of sql.exec('SELECT id, member, key FROM devices')) this.#devices.set(String(row.id), { member: String(row.member), key: String(row.key) })
    for (const row of sql.exec('SELECT json FROM records ORDER BY id')) {
      const record: Record = JSON.parse(String(row.json))
      if (this.#set.ingest(record) !== 'added') throw new Error(`records: ${record.dot.replica}:${record.dot.seq} breaks the closed set`)
    }
  }

  // A new socket, already accepted by the platform. It hears only the challenge until
  // its device answers it.
  accept(socket: Socket, group: string): void {
    this.#check()
    this.#all()
    const pending: Pending = { nonce: toBase64Url(this.#random(16)), since: this.#now(), group }
    this.#pending.set(socket, pending)
    const attachment: Attachment = { auth: pending, peer: null }
    socket.serializeAttachment(attachment)
    socket.send(JSON.stringify({ t: 'challenge', nonce: pending.nonce }))
  }

  // A promise only while an answer to the challenge is being verified.
  message(socket: Socket, data: string | ArrayBuffer): void | Promise<void> {
    this.#check()
    const entry = this.#all().get(socket)
    if (entry !== undefined) {
      // A binary frame is not a frame of this protocol.
      this.#run(socket, entry, entry.session.frame(typeof data === 'string' ? data : ''))
      return
    }
    const pending = this.#pending.get(socket)
    if (pending === undefined) return
    const auth = typeof data === 'string' ? parseAuth(data) : undefined
    if (auth === undefined || this.#verifying.has(socket)) return this.#close(socket, 'malformed')
    this.#verifying.add(socket)
    return this.#authenticate(socket, pending, auth)
  }

  closed(socket: Socket): void {
    this.#gone.add(socket)
    this.#sessions?.delete(socket)
    this.#pending.delete(socket)
    this.#verifying.delete(socket)
  }

  // Binds a device to a member. Trust on first use calls it; so will invite redemption.
  bind(device: string, key: string, member: string): void {
    const raw = fromBase64Url(key)
    if (raw === undefined || deviceIdOf(raw) !== device) throw new Error(`bind: ${device} is not the device id of its key`)
    const bound = this.#devices.get(device)
    if (bound !== undefined) {
      if (bound.member !== member) throw new Error(`bind: ${device} is bound to another member`)
      return
    }
    this.#sql.exec('INSERT INTO devices (id, member, key) VALUES (?, ?, ?)', device, member, key)
    this.#devices.set(device, { member, key })
  }

  // Closes every socket still unauthenticated after the timeout. Returns how long until the
  // next one is due, if any is waiting.
  expire(): number | undefined {
    this.#all()
    const now = this.#now()
    let next: number | undefined
    for (const [socket, { since }] of [...this.#pending]) {
      const left = since + AUTH_TIMEOUT_MS - now
      if (left <= 0) this.#close(socket, 'stalled')
      else next = Math.min(next ?? left, left)
    }
    return next
  }

  async #authenticate(socket: Socket, { nonce, group }: Pending, auth: Auth): Promise<void> {
    const key = await verifyAuth(auth, nonce)
    this.#verifying.delete(socket)
    if (this.#gone.has(socket)) return
    this.#check()
    if (key === undefined) return this.#close(socket, 'unauthorized')
    const device = deviceIdOf(key)
    const bound = this.#devices.get(device)
    // Trust on first use: only a group nobody has written to, and only by the key its id
    // commits to (ADR-0018).
    if (bound === undefined && this.#devices.size === 0 && this.#set.size === 0 && isGenesis(key, auth.genesis?.salt, group)) this.bind(device, auth.publicKey, auth.member)
    else if (bound?.member !== auth.member) return this.#close(socket, 'unauthorized')
    this.#pending.delete(socket)
    const entry: Entry = { session: new Session('server', this.#set, this.#options()), auth: { device, member: auth.member } }
    this.#all().set(socket, entry)
    this.#run(socket, entry, entry.session.open())
  }

  #check(): void {
    if (this.#failed !== undefined) throw new Error('relay: storage failed; start a new relay', { cause: this.#failed })
  }

  #options(): { chunk?: number } {
    return this.#chunk === undefined ? {} : { chunk: this.#chunk }
  }

  // Sessions are rebuilt on the first event after waking, for every open socket at once,
  // because a write on one must be relayed to all.
  #all(): Map<Socket, Entry> {
    if (this.#sessions !== undefined) return this.#sessions
    const sessions = new Map<Socket, Entry>()
    this.#sessions = sessions
    for (const socket of this.#sockets()) {
      const saved = socket.deserializeAttachment()
      // Not attached yet: accept() is about to take it.
      if (!isAttachment(saved)) continue
      const { auth, peer } = saved
      if (!isBound(auth)) {
        this.#pending.set(socket, auth)
        continue
      }
      if (peer === null) {
        sessions.set(socket, { session: new Session('server', this.#set, this.#options()), auth })
        continue
      }
      const entry: Entry = { session: Session.resume(this.#set, peer, this.#options()), auth }
      sessions.set(socket, entry)
      this.#run(socket, entry, entry.session.open())
    }
    return sessions
  }

  // I13, for what would be stored: a record already held is skipped, not accepted.
  #authored(records: readonly Record[], member: string): boolean {
    const results = this.#set.preview(records)
    return records.every((record, i) => results[i] === 'held' || (record.author === member && this.#devices.get(record.dot.replica)?.member === member))
  }

  #run(socket: Socket, entry: Entry, out: readonly Output[]): void {
    const { session, auth } = entry
    for (const o of out) {
      if (o.kind === 'send') socket.send(o.text)
      else if (o.kind === 'receive') {
        if (!this.#authored(o.records, auth.member)) {
          this.#close(socket, 'unauthorized')
          return
        }
        const before = this.#set.size
        this.#run(socket, entry, session.received(this.#store(o.records)))
        // Persist, acknowledge, then relay (ADR-0013). The platform holds outgoing frames
        // until the write is durable.
        if (this.#set.size > before) for (const [other, theirs] of this.#all()) if (other !== socket) this.#run(other, theirs, theirs.session.grew())
      } else {
        this.#close(socket, o.reason)
        return
      }
    }
    if (session.phase === 'closed') return
    const peer = session.phase === 'handshake' ? null : trimVector(session.peer(), ATTACHMENT_BUDGET - bytes({ auth, peer: null }))
    const attachment: Attachment = { auth, peer }
    socket.serializeAttachment(attachment)
  }

  // As a Replica stores a chunk: all or nothing for a mismatch; otherwise every record
  // that fits is kept, and the chunk is declined if any did not (ADR-0009).
  #store(records: readonly Record[]): Received {
    const results = this.#set.preview(records)
    if (results.includes('mismatch')) return 'mismatch'
    const added = records.filter((_, i) => results[i] === 'added')
    try {
      this.#sql.transaction(() => {
        for (const record of added) {
          if (this.#set.ingest(record) !== 'added') throw new Error('records: preview and ingest disagree')
          const lamport = this.#set.lamportOf(record.dot) ?? 0
          this.#sql.exec('INSERT INTO records (replica, seq, lamport, json) VALUES (?, ?, ?, ?)', record.dot.replica, record.dot.seq, lamport, JSON.stringify(record))
        }
      })
    } catch (error) {
      this.#failed = error
      throw error
    }
    return results.some((r) => r === 'gap' || r === 'missing-deps') ? 'declined' : 'ok'
  }

  #close(socket: Socket, reason: CloseReason): void {
    if (this.#gone.has(socket)) return
    this.closed(socket)
    socket.close(CLOSE_CODE, reason)
  }
}
