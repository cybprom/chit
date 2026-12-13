// The sync protocol as a pure state machine: frames in, frames and effects out (ADR-0009).
// No timers, no sockets, no storage. A driver performs the effects and keeps time.
import { type Dot, dominates, type ReplicaId, seqOf, type VersionVector } from './clock.ts'
import { hasExactly, isCount, isName, isObject, isRecord, type Record } from './record.ts'

// 2 added the ping and presence frames (ADR-0013); 3 the digest in hello (ADR-0009, fourth
// amendment). A server still serves 1, sends presence only to a peer that said 2 or later,
// and checks a digest only when a hello carries one.
export const PROTOCOL = 3
export const MIN_PROTOCOL = 1
export const CHUNK = 256

export type Frame =
  | { readonly t: 'ready'; readonly vector: VersionVector }
  // `common`: what both sides hold, as the client saw it; `digest`: its records' fingerprint.
  | { readonly t: 'hello'; readonly protocol: number; readonly vector: VersionVector; readonly common?: VersionVector; readonly digest?: string }
  | { readonly t: 'records'; readonly records: readonly Record[] }
  | { readonly t: 'ack'; readonly vector: VersionVector }

export type Role = 'client' | 'server'

export type Phase = 'handshake' | 'catching-up' | 'live' | 'closed'

// 'protocol', 'mismatch', 'unauthorized' and 'revoked' end syncing until something changes;
// the others are retried. Only the server says 'unauthorized' (ADR-0018) and 'revoked', for a
// removed phone (ADR-0022).
export type CloseReason = 'protocol' | 'malformed' | 'mismatch' | 'declined' | 'stalled' | 'unauthorized' | 'revoked'

// Closes a client does not retry: the same attempt cannot succeed.
export const FINAL: readonly CloseReason[] = ['protocol', 'mismatch', 'unauthorized', 'revoked']

// What storing a received chunk came to. 'declined': some record's past was missing.
export type Received = 'ok' | 'declined' | 'mismatch' | 'malformed'

export type Output =
  | { readonly kind: 'send'; readonly text: string; readonly records: number }
  // Store these, then call received(). Acknowledged only after (ADR-0013).
  | { readonly kind: 'receive'; readonly records: readonly Record[] }
  | { readonly kind: 'close'; readonly reason: CloseReason }

// What a session reads from the side it speaks for. A RecordSet is one.
export interface Source {
  vector(): VersionVector
  delta(vector: VersionVector): Record[]
  // As RecordSet.digest.
  digest(vector: VersionVector): string
}

const isVector = (x: unknown): x is VersionVector => isObject(x) && Object.keys(x).every((replica) => isName(replica) && isCount(x[replica]))

const isDigest = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)

const meet = (a: VersionVector, b: VersionVector): VersionVector =>
  Object.fromEntries(
    Object.keys(a).flatMap((replica) => {
      const seq = Math.min(seqOf(a, replica), seqOf(b, replica))
      return seq > 0 ? [[replica, seq]] : []
    }),
  )

export function parseFrame(text: string): Frame | undefined {
  let x: unknown
  try {
    x = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isObject(x)) return undefined
  switch (x.t) {
    case 'ready':
    case 'ack':
      return hasExactly(x, ['t', 'vector']) && isVector(x.vector) ? { t: x.t, vector: x.vector } : undefined
    case 'hello': {
      if (!Number.isSafeInteger(x.protocol) || typeof x.protocol !== 'number' || !isVector(x.vector)) return undefined
      if (hasExactly(x, ['t', 'protocol', 'vector'])) return { t: 'hello', protocol: x.protocol, vector: x.vector }
      return hasExactly(x, ['t', 'protocol', 'vector', 'common', 'digest']) && isVector(x.common) && isDigest(x.digest)
        ? { t: 'hello', protocol: x.protocol, vector: x.vector, common: x.common, digest: x.digest }
        : undefined
    }
    case 'records':
      return hasExactly(x, ['t', 'records']) && Array.isArray(x.records) && x.records.every(isRecord) ? { t: 'records', records: x.records } : undefined
    default:
      return undefined
  }
}

const send = (frame: Frame): Output => ({ kind: 'send', text: JSON.stringify(frame), records: frame.t === 'records' ? frame.records.length : 0 })

const withDot = (vector: VersionVector, { replica, seq }: Dot): VersionVector =>
  seq <= seqOf(vector, replica) ? vector : { ...vector, [replica]: seq }

const max = (a: VersionVector, b: VersionVector): VersionVector =>
  Object.keys(b).reduce((out, replica) => withDot(out, { replica, seq: seqOf(b, replica) }), a)

// Records in `a` that `b` lacks. Exact, because a vector describes its set exactly (I2).
const lacking = (a: VersionVector, b: VersionVector): number =>
  Object.keys(a).reduce((sum, replica) => sum + Math.max(0, seqOf(a, replica) - seqOf(b, replica)), 0)

// Records this session has to move, both ways, and how many have: stored here, or
// acknowledged by the peer. Records written after the session began are not counted.
export type Progress = { readonly done: number; readonly total: number }

export class Session {
  readonly role: Role
  readonly #source: Source
  readonly #chunk: number
  readonly #replica: ReplicaId | undefined
  #phase: Phase = 'handshake'
  // A lower bound on what the peer holds: it only grows, so a stale ack is harmless.
  #peer: VersionVector | undefined
  // Client: the server has heard the hello. Server: always, once it has.
  #confirmed = false
  // What the peer will hold once the chunk in flight is acknowledged. One at a time.
  #inflight: VersionVector | undefined
  #storing = 0
  #resumed = false
  #peerProtocol: number | undefined
  // Both sides' vectors when the peer's first became known, for progress().
  #start: { readonly mine: VersionVector; readonly theirs: VersionVector } | undefined

  // `replica`: the one a client writes as. Its hello's digest covers only that replica's
  // records, where a reused replica id shows; without it, everything both sides hold.
  constructor(role: Role, source: Source, options: { readonly chunk?: number; readonly replica?: ReplicaId } = {}) {
    this.role = role
    this.#source = source
    this.#chunk = options.chunk ?? CHUNK
    this.#replica = options.replica
  }

  // A server session whose object slept while its socket stayed open. `peer` need only be
  // a lower bound on what the client holds: anything below the truth costs a resend,
  // which ingest skips as held (ADR-0017). open() sends what the bound says is missing.
  static resume(source: Source, peer: VersionVector, options: { readonly chunk?: number } = {}): Session {
    const session = new Session('server', source, options)
    session.#peer = peer
    session.#start = { mine: source.vector(), theirs: peer }
    session.#confirmed = true
    session.#resumed = true
    return session
  }

  get phase(): Phase {
    return this.#phase
  }

  // The protocol the client's hello named. Server only.
  peerProtocol(): number | undefined {
    return this.#peerProtocol
  }

  peer(): VersionVector {
    return this.#peer ?? {}
  }

  progress(): Progress | undefined {
    if (this.#start === undefined) return undefined
    const { mine, theirs } = this.#start
    const total = lacking(theirs, mine) + lacking(mine, theirs)
    const left = lacking(theirs, this.#source.vector()) + lacking(mine, this.peer())
    return { done: total - left, total }
  }

  // True while this side is owed a frame. A driver that sees no frame for long enough
  // closes with 'stalled'.
  awaiting(): boolean {
    if (this.#phase === 'closed') return false
    if (this.#peer === undefined || !this.#confirmed) return true
    if (this.#inflight !== undefined || this.#storing > 0) return true
    return !dominates(this.#source.vector(), this.#peer)
  }

  open(): Output[] {
    if (this.#resumed) return this.#settle(this.#pump())
    return this.role === 'server' && this.#phase !== 'closed' ? [send({ t: 'ready', vector: this.#source.vector() })] : []
  }

  frame(text: string): Output[] {
    if (this.#phase === 'closed') return []
    const frame = parseFrame(text)
    if (frame === undefined) return this.#close('malformed')
    return this.#settle(this.#take(frame))
  }

  received(result: Received): Output[] {
    if (this.#phase === 'closed') return []
    this.#storing = Math.max(0, this.#storing - 1)
    if (result !== 'ok') return this.#close(result)
    return this.#settle([send({ t: 'ack', vector: this.#source.vector() }), ...this.#pump()])
  }

  // The source holds something new.
  grew(): Output[] {
    if (this.#phase === 'closed' || this.#peer === undefined) return []
    return this.#settle(this.#pump())
  }

  #take(frame: Frame): Output[] {
    switch (frame.t) {
      case 'ready': {
        if (this.role !== 'client') return this.#close('malformed')
        if (this.#peer !== undefined) return []
        this.#peer = frame.vector
        this.#start = { mine: this.#source.vector(), theirs: frame.vector }
        const vector = this.#source.vector()
        const both = meet(vector, frame.vector)
        const own = this.#replica === undefined ? 0 : seqOf(both, this.#replica)
        const common = this.#replica === undefined ? both : own > 0 ? { [this.#replica]: own } : {}
        return [send({ t: 'hello', protocol: PROTOCOL, vector, common, digest: this.#source.digest(common) }), ...this.#pump()]
      }
      case 'hello':
        if (this.role !== 'server') return this.#close('malformed')
        if (this.#peer !== undefined) return []
        if (frame.protocol < MIN_PROTOCOL) return this.#close('protocol')
        if (frame.common !== undefined) {
          // Neither side can hold what the other's vector lacks in common.
          if (!dominates(frame.vector, frame.common) || !dominates(this.#source.vector(), frame.common)) return this.#close('malformed')
          if (this.#source.digest(frame.common) !== frame.digest) return this.#close('mismatch')
        }
        this.#peerProtocol = frame.protocol
        this.#peer = frame.vector
        this.#start = { mine: this.#source.vector(), theirs: frame.vector }
        this.#confirmed = true
        return [send({ t: 'ack', vector: this.#source.vector() }), ...this.#pump()]
      case 'ack':
        if (this.#peer === undefined) return this.#close('malformed')
        this.#peer = max(this.#peer, frame.vector)
        this.#confirmed = true
        if (this.#inflight !== undefined && dominates(this.#peer, this.#inflight)) this.#inflight = undefined
        return this.#pump()
      case 'records': {
        if (this.#peer === undefined) return this.#close('malformed')
        let peer = this.#peer
        for (const record of frame.records) peer = withDot(peer, record.dot)
        this.#peer = peer
        this.#storing += 1
        return [{ kind: 'receive', records: frame.records }]
      }
    }
  }

  #pump(): Output[] {
    if (this.#inflight !== undefined || this.#peer === undefined) return []
    const chunk = this.#source.delta(this.#peer).slice(0, this.#chunk)
    if (chunk.length === 0) return []
    this.#inflight = chunk.reduce((vector, record) => withDot(vector, record.dot), this.#peer)
    return [send({ t: 'records', records: chunk })]
  }

  #settle(out: Output[]): Output[] {
    if (this.#phase === 'handshake' && this.#peer !== undefined && this.#confirmed) this.#phase = 'catching-up'
    if (this.#phase === 'catching-up' && !this.awaiting()) this.#phase = 'live'
    return out
  }

  #close(reason: CloseReason): Output[] {
    this.#phase = 'closed'
    return [{ kind: 'close', reason }]
  }
}
