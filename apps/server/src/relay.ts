// One group's relay: the core's server Session per socket, over a RecordSet rebuilt from
// SQLite. Ingest is the client's: shape, gap, deps held, one dot one record (I11, I17),
// plus authorship (I13). A socket gets nothing but a challenge until its device signs
// it (I12, ADR-0018). Hibernation keeps sockets and drops this object; each session is
// rebuilt from what its socket's attachment says (ADR-0017). A second device binds by
// redeeming an invite the server learned from a record (ADR-0019). A removed phone is
// refused for good, and a revoked link is unknown (ADR-0022). Who is adding something is
// held in memory and told to the others (ADR-0013).
import {
  type Auth,
  type CloseReason,
  compareText,
  deviceIdOf,
  fromBase64Url,
  groupIdOf,
  inviteOf,
  type Output,
  PING,
  PONG,
  PRESENCE_TTL_MS,
  presenceFrame,
  parseActivity,
  parseAuth,
  parseRedeem,
  type Record,
  RecordSet,
  type Received,
  type Redeem,
  type RedeemRefusal,
  revokeOf,
  Session,
  tokenHashOf,
  toBase64Url,
  type VersionVector,
} from 'chit-ledger'
import { verifyAuth, verifyRedeem } from './auth.ts'
import { PresenceTable } from './presence.ts'
import type { Socket, Sql } from './sql.ts'

// Application close code; the reason is the session's CloseReason, which the client's
// driver reads to decide whether to retry (ADR-0009, third amendment).
export const CLOSE_CODE = 4000

// The platform allows 16 KiB per attachment; the relay keeps to half.
export const ATTACHMENT_BUDGET = 8192

// How long a socket may stay unauthenticated (ARCHITECTURE §10).
export const AUTH_TIMEOUT_MS = 10_000

// Measured: fewer frames than 25, without the convergence tail of 100 (ADR-0013).
export const COALESCE_MS = 50

// How long a session owed a frame waits for one, as the client's watchdog does (ADR-0013).
export const SESSION_STALL_MS = 15_000

// By the server's clock, from when it first learned the invite (ADR-0007, ADR-0019).
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000

// The first protocol whose clients understand presence frames.
const PRESENCE_PROTOCOL = 2

// `group`: from the URL the socket opened, which is what routed it to this object.
type Pending = { readonly nonce: string; readonly since: number; readonly group: string }
type Bound = { readonly device: string; readonly member: string }
// `peer: null`: the hello has not arrived, so the session is still in its handshake.
// `heard`: when the socket last sent a frame, by the server's clock. `protocol`: its hello's.
type Attachment = { readonly auth: Pending | Bound; readonly peer: VersionVector | null; readonly heard?: number; readonly protocol?: number }
type Entry = { readonly session: Session; readonly auth: Bound; heard: number; protocol?: number }

export type RelayOptions = {
  readonly chunk?: number
  readonly now?: () => number
  readonly random?: (n: number) => Uint8Array
  // Records ingested within this window reach each other socket together (ADR-0013).
  readonly coalesceMs?: number
  readonly setTimer?: (ms: number, fn: () => void) => void
}

const SCHEMA = [
  // id is append order, which is a causal order (ADR-0010 amendment). lamport is the
  // set's derived value, kept so a delta can be ordered without the set (ADR-0002).
  'CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, replica TEXT NOT NULL, seq INTEGER NOT NULL, lamport INTEGER NOT NULL, json TEXT NOT NULL, UNIQUE (replica, seq))',
  // The server's authority on who a device is. device.bind records are not read (ADR-0018).
  'CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, member TEXT NOT NULL, key TEXT NOT NULL)',
  // since: the server's clock when the record that carried the hash was first stored.
  'CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, member TEXT NOT NULL, since INTEGER NOT NULL)',
  // Removed by their own member; never bound again (ADR-0022).
  'CREATE TABLE IF NOT EXISTS revoked_devices (id TEXT PRIMARY KEY)',
  'CREATE TABLE IF NOT EXISTS revoked_invites (hash TEXT PRIMARY KEY)',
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
  isObject(x) &&
  (isPending(x.auth) || isBound(x.auth)) &&
  (x.peer === null || isObject(x.peer)) &&
  (x.heard === undefined || typeof x.heard === 'number') &&
  (x.protocol === undefined || typeof x.protocol === 'number')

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
  readonly #coalesceMs: number
  readonly #setTimer: ((ms: number, fn: () => void) => void) | undefined
  // Sockets owed what the set gained during the open window.
  #due: Set<Socket> | undefined
  readonly #set = new RecordSet()
  readonly #devices = new Map<string, { readonly member: string; readonly key: string }>()
  readonly #revoked = new Set<string>()
  #sessions: Map<Socket, Entry> | undefined
  // Unauthenticated sockets, with when each was challenged.
  readonly #pending = new Map<Socket, Pending>()
  readonly #verifying = new Set<Socket>()
  readonly #gone = new WeakSet<Socket>()
  readonly #presence = new PresenceTable<Socket>()
  // What each socket was last told of presence, so an empty list is said once.
  readonly #told = new Map<Socket, string>()
  // A write that failed after the set took its records. The set is ahead of the disk, so
  // nothing more is served; the owner must start a new relay from SQLite.
  #failed: unknown

  constructor(sql: Sql, sockets: () => Iterable<Socket>, options: RelayOptions = {}) {
    this.#sql = sql
    this.#sockets = sockets
    this.#chunk = options.chunk
    this.#now = options.now ?? (() => Date.now())
    this.#random = options.random ?? ((n) => crypto.getRandomValues(new Uint8Array(n)))
    this.#setTimer = options.setTimer
    this.#coalesceMs = options.setTimer === undefined ? 0 : (options.coalesceMs ?? 0)
    for (const statement of SCHEMA) sql.exec(statement)
    for (const row of sql.exec('SELECT id, member, key FROM devices')) this.#devices.set(String(row.id), { member: String(row.member), key: String(row.key) })
    for (const row of sql.exec('SELECT id FROM revoked_devices')) this.#revoked.add(String(row.id))
    for (const row of sql.exec('SELECT json FROM records ORDER BY id')) {
      const record: Record = JSON.parse(String(row.json))
      if (this.#set.ingest(record) !== 'added') throw new Error(`records: ${record.dot.replica}:${record.dot.seq} breaks the closed set`)
    }
  }

  get records(): number {
    return this.#set.size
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
      const text = typeof data === 'string' ? data : ''
      // The platform answers pings itself (ADR-0013); this is for anything else that runs the relay.
      if (text === PING) return socket.send(PONG)
      entry.heard = this.#now()
      const activity = parseActivity(text)
      if (activity === undefined) return this.#run(socket, entry, entry.session.frame(text))
      if (activity.adding) this.#presence.set(socket, entry.auth.member, this.#now() + PRESENCE_TTL_MS)
      else this.#presence.delete(socket)
      return this.#tell()
    }
    const pending = this.#pending.get(socket)
    if (pending === undefined) return
    const text = typeof data === 'string' ? data : ''
    const auth = parseAuth(text)
    const redeem = auth === undefined ? parseRedeem(text) : undefined
    if ((auth === undefined && redeem === undefined) || this.#verifying.has(socket)) return this.#close(socket, 'malformed')
    this.#verifying.add(socket)
    if (auth !== undefined) return this.#authenticate(socket, pending, auth)
    if (redeem !== undefined) return this.#redeem(socket, pending, redeem)
  }

  closed(socket: Socket): void {
    this.#gone.add(socket)
    this.#sessions?.delete(socket)
    this.#pending.delete(socket)
    this.#verifying.delete(socket)
    this.#told.delete(socket)
    if (this.#presence.delete(socket)) this.#tell()
  }


  // Closes every socket still unauthenticated after the timeout, and every session owed a
  // frame that has heard none for the stall time. Returns how long until the next is due.
  expire(): number | undefined {
    const sessions = this.#all()
    const now = this.#now()
    let next: number | undefined
    const due = (socket: Socket, left: number) => {
      if (left <= 0) this.#close(socket, 'stalled')
      else next = Math.min(next ?? left, left)
    }
    for (const [socket, { since }] of [...this.#pending]) due(socket, since + AUTH_TIMEOUT_MS - now)
    for (const [socket, { session, heard }] of [...sessions]) if (session.awaiting()) due(socket, heard + SESSION_STALL_MS - now)
    if (this.#presence.reap(now)) this.#tell()
    const lapse = this.#presence.next(now)
    if (lapse !== undefined) next = Math.min(next ?? lapse, lapse)
    return next
  }

  async #authenticate(socket: Socket, { nonce, group }: Pending, auth: Auth): Promise<void> {
    const key = await verifyAuth(auth, nonce)
    this.#verifying.delete(socket)
    if (this.#gone.has(socket)) return
    this.#check()
    if (key === undefined) return this.#close(socket, 'unauthorized')
    const device = deviceIdOf(key)
    if (this.#revoked.has(device)) return this.#close(socket, 'revoked')
    const bound = this.#devices.get(device)
    // Trust on first use: only a group nobody has written to, and only by the key its id
    // commits to (ADR-0018).
    if (bound === undefined && this.#devices.size === 0 && this.#set.size === 0 && isGenesis(key, auth.genesis?.salt, group)) this.#bind(device, auth.publicKey, auth.member)
    else if (bound?.member !== auth.member) return this.#close(socket, 'unauthorized')
    this.#admit(socket, { device, member: auth.member })
  }

  // Unknown means wait; only expired is a failure (ADR-0007). A device already bound may
  // redeem only for its own member.
  async #redeem(socket: Socket, { nonce }: Pending, redeem: Redeem): Promise<void> {
    const key = await verifyRedeem(redeem, nonce)
    this.#verifying.delete(socket)
    if (this.#gone.has(socket)) return
    this.#check()
    if (key === undefined) return this.#close(socket, 'unauthorized')
    const device = deviceIdOf(key)
    if (this.#revoked.has(device)) return this.#close(socket, 'revoked')
    const hash = tokenHashOf(redeem.token)
    const [invite] = this.#sql.exec('SELECT member, since FROM invites WHERE hash = ?', hash)
    const [revoked] = this.#sql.exec('SELECT hash FROM revoked_invites WHERE hash = ?', hash)
    if (revoked !== undefined) return this.#close(socket, 'cancelled')
    if (invite === undefined) return this.#close(socket, 'not-known')
    if (this.#now() - Number(invite.since) >= INVITE_TTL_MS) return this.#close(socket, 'expired')
    const member = String(invite.member)
    const bound = this.#devices.get(device)
    if (bound === undefined) this.#bind(device, redeem.publicKey, member)
    else if (bound.member !== member) return this.#close(socket, 'unauthorized')
    socket.send(JSON.stringify({ t: 'joined', member }))
    this.#admit(socket, { device, member })
  }

  #bind(device: string, key: string, member: string): void {
    this.#sql.exec('INSERT INTO devices (id, member, key) VALUES (?, ?, ?)', device, member, key)
    this.#devices.set(device, { member, key })
  }

  #admit(socket: Socket, auth: Bound): void {
    this.#pending.delete(socket)
    const entry: Entry = { session: new Session('server', this.#set, this.#options()), auth, heard: this.#now() }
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
      const { auth, peer, protocol } = saved
      const heard = saved.heard ?? this.#now()
      if (!isBound(auth)) {
        this.#pending.set(socket, auth)
        continue
      }
      if (this.#revoked.has(auth.device)) {
        this.#close(socket, 'revoked')
        continue
      }
      if (peer === null) {
        sessions.set(socket, { session: new Session('server', this.#set, this.#options()), auth, heard })
        continue
      }
      const entry: Entry = { session: Session.resume(this.#set, peer, this.#options()), auth, heard, ...(protocol === undefined ? {} : { protocol }) }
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
        const received = this.#store(o.records)
        // A removed phone hears nothing more, not even that the set grew (ADR-0022).
        for (const [other, theirs] of [...this.#all()]) if (this.#revoked.has(theirs.auth.device)) this.#close(other, 'revoked')
        const removed = this.#gone.has(socket)
        if (!removed) this.#run(socket, entry, session.received(received))
        // Persist, acknowledge, then relay (ADR-0013). The platform holds outgoing frames
        // until the write is durable.
        if (this.#set.size > before) this.#relay(socket)
        if (removed) return
      } else {
        this.#close(socket, o.reason)
        return
      }
    }
    if (session.phase === 'closed') return
    const hello = session.peerProtocol()
    if (entry.protocol === undefined && hello !== undefined) {
      entry.protocol = hello
      this.#tell(socket)
    }
    const peer = session.phase === 'handshake' ? null : trimVector(session.peer(), ATTACHMENT_BUDGET - bytes({ auth, peer: null, heard: entry.heard, protocol: entry.protocol ?? 0 }))
    const attachment: Attachment = { auth, peer, heard: entry.heard, ...(entry.protocol === undefined ? {} : { protocol: entry.protocol }) }
    socket.serializeAttachment(attachment)
  }

  // Tells each session that understands presence who is adding: every time while anyone
  // is, so a phone can forget by itself if this object sleeps, and once when nobody is.
  #tell(only?: Socket): void {
    for (const [socket, entry] of [...this.#all()]) {
      if (only !== undefined && socket !== only) continue
      if ((entry.protocol ?? 0) < PRESENCE_PROTOCOL) continue
      const adding = this.#presence.adding(entry.auth.member)
      const key = adding.join(',')
      if (adding.length === 0 && key === (this.#told.get(socket) ?? '')) continue
      this.#told.set(socket, key)
      socket.send(presenceFrame(adding))
    }
  }

  // Every socket but the writer's is owed what the set gained: now, or when the window
  // closes. A window lost to eviction loses nothing: a resumed session sends what it lacks.
  #relay(from: Socket): void {
    const setTimer = this.#setTimer
    if (this.#coalesceMs <= 0 || setTimer === undefined) {
      for (const [other, theirs] of this.#all()) if (other !== from) this.#run(other, theirs, theirs.session.grew())
      return
    }
    const opening = this.#due === undefined
    const due = this.#due ?? new Set<Socket>()
    this.#due = due
    for (const other of this.#all().keys()) if (other !== from) due.add(other)
    if (!opening) return
    setTimer(this.#coalesceMs, () => {
      this.#due = undefined
      if (this.#failed !== undefined) return
      const sessions = this.#all()
      for (const other of due) {
        const theirs = sessions.get(other)
        if (theirs !== undefined) this.#run(other, theirs, theirs.session.grew())
      }
    })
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
          const invite = inviteOf(record.body)
          if (invite !== undefined) this.#sql.exec('INSERT OR IGNORE INTO invites (hash, member, since) VALUES (?, ?, ?)', invite.tokenHash, invite.member, this.#now())
          const revoke = revokeOf(record.body)
          if (revoke !== undefined && 'tokenHash' in revoke) this.#sql.exec('INSERT OR IGNORE INTO revoked_invites (hash) VALUES (?)', revoke.tokenHash)
          // Only the device's own member may remove it.
          if (revoke !== undefined && 'device' in revoke && this.#devices.get(revoke.device)?.member === record.author) {
            this.#sql.exec('INSERT OR IGNORE INTO revoked_devices (id) VALUES (?)', revoke.device)
            this.#sql.exec('DELETE FROM devices WHERE id = ?', revoke.device)
            this.#devices.delete(revoke.device)
            this.#revoked.add(revoke.device)
          }
        }
      })
    } catch (error) {
      this.#failed = error
      throw error
    }
    return results.some((r) => r === 'gap' || r === 'missing-deps') ? 'declined' : 'ok'
  }

  #close(socket: Socket, reason: CloseReason | RedeemRefusal): void {
    if (this.#gone.has(socket)) return
    this.closed(socket)
    socket.close(CLOSE_CODE, reason)
  }
}
