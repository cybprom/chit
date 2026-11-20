// One group's relay: the core's server Session per socket, over a RecordSet rebuilt from
// SQLite. Ingest is the client's: shape, gap, deps held, one dot one record (I11, I17).
// Hibernation keeps sockets and drops this object; each session is rebuilt from what its
// socket's attachment says the client held (ADR-0017).
import { type CloseReason, compareText, type Output, type Record, RecordSet, type Received, Session, type VersionVector } from 'chit-ledger'
import type { Socket, Sql } from './sql.ts'

// Application close code; the reason is the session's CloseReason, which the client's
// driver reads to decide whether to retry (ADR-0009, third amendment).
export const CLOSE_CODE = 4000

// The platform allows 16 KiB per attachment. Half leaves room for device authentication.
export const ATTACHMENT_BUDGET = 8192

// `peer: null`: the hello has not arrived, so the session is still in its handshake.
type Attachment = { readonly peer: VersionVector | null }

const SCHEMA = [
  // id is append order, which is a causal order (ADR-0010 amendment). lamport is the
  // set's derived value, kept so a delta can be ordered without the set (ADR-0002).
  'CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, replica TEXT NOT NULL, seq INTEGER NOT NULL, lamport INTEGER NOT NULL, json TEXT NOT NULL, UNIQUE (replica, seq))',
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

const isAttachment = (x: unknown): x is Attachment =>
  typeof x === 'object' && x !== null && 'peer' in x && (x.peer === null || (typeof x.peer === 'object' && !Array.isArray(x.peer)))

export class GroupRelay {
  readonly #sql: Sql
  readonly #sockets: () => Iterable<Socket>
  readonly #chunk: number | undefined
  readonly #set = new RecordSet()
  #sessions: Map<Socket, Session> | undefined
  // A write that failed after the set took its records. The set is ahead of the disk, so
  // nothing more is served; the owner must start a new relay from SQLite.
  #failed: unknown

  constructor(sql: Sql, sockets: () => Iterable<Socket>, options: { readonly chunk?: number } = {}) {
    this.#sql = sql
    this.#sockets = sockets
    this.#chunk = options.chunk
    for (const statement of SCHEMA) sql.exec(statement)
    for (const row of sql.exec('SELECT json FROM records ORDER BY id')) {
      const record: Record = JSON.parse(String(row.json))
      if (this.#set.ingest(record) !== 'added') throw new Error(`records: ${record.dot.replica}:${record.dot.seq} breaks the closed set`)
    }
  }

  // A new socket, already accepted by the platform.
  accept(socket: Socket): void {
    this.#check()
    const sessions = this.#all()
    const session = new Session('server', this.#set, this.#options())
    sessions.set(socket, session)
    this.#run(socket, session, session.open())
  }

  message(socket: Socket, data: string | ArrayBuffer): void {
    this.#check()
    const session = this.#all().get(socket)
    if (session === undefined) return
    // A binary frame is not a frame of this protocol.
    this.#run(socket, session, typeof data === 'string' ? session.frame(data) : session.frame(''))
  }

  closed(socket: Socket): void {
    this.#sessions?.delete(socket)
  }

  #check(): void {
    if (this.#failed !== undefined) throw new Error('relay: storage failed; start a new relay', { cause: this.#failed })
  }

  #options(): { chunk?: number } {
    return this.#chunk === undefined ? {} : { chunk: this.#chunk }
  }

  // Sessions are rebuilt on the first event after waking, for every open socket at once,
  // because a write on one must be relayed to all.
  #all(): Map<Socket, Session> {
    if (this.#sessions !== undefined) return this.#sessions
    const sessions = new Map<Socket, Session>()
    this.#sessions = sessions
    for (const socket of this.#sockets()) {
      const saved = socket.deserializeAttachment()
      // Not attached yet: accept() is about to take it.
      if (!isAttachment(saved)) continue
      if (saved.peer === null) {
        sessions.set(socket, new Session('server', this.#set, this.#options()))
        continue
      }
      const session = Session.resume(this.#set, saved.peer, this.#options())
      sessions.set(socket, session)
      this.#run(socket, session, session.open())
    }
    return sessions
  }

  #run(socket: Socket, session: Session, out: readonly Output[]): void {
    for (const o of out) {
      if (o.kind === 'send') socket.send(o.text)
      else if (o.kind === 'receive') {
        const before = this.#set.size
        this.#run(socket, session, session.received(this.#store(o.records)))
        // Persist, acknowledge, then relay (ADR-0013). The platform holds outgoing frames
        // until the write is durable.
        if (this.#set.size > before) for (const [other, theirs] of this.#all()) if (other !== socket) this.#run(other, theirs, theirs.grew())
      } else {
        this.#close(socket, o.reason)
        return
      }
    }
    if (session.phase === 'closed') return
    const attachment: Attachment = { peer: session.phase === 'handshake' ? null : trimVector(session.peer(), ATTACHMENT_BUDGET) }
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
    this.#sessions?.delete(socket)
    socket.close(CLOSE_CODE, reason)
  }
}
