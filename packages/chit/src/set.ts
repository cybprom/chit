import { hex, sha256 } from './auth.ts'
import { compareText, type Dot, type ReplicaId, seqOf, type VersionVector } from './clock.ts'
import { recordHash } from './digest.ts'
import { type Record, sameContent } from './record.ts'

// 'gap' and 'missing-deps' are "not yet": nothing changed, offer the record again later.
// 'mismatch' is a held dot with different content: a protocol error, never retried
// (ADR-0009 amendments).
export type IngestResult = 'added' | 'held' | 'gap' | 'missing-deps' | 'mismatch'

// lamport is derived at ingest, never carried by the record (ADR-0002, second amendment).
// hash: the record's, kept once asked for.
type Entry = { readonly record: Record; readonly lamport: number; hash?: Uint8Array }

const deltaOrder = (a: Entry, b: Entry): number =>
  a.lamport - b.lamport || compareText(a.record.dot.replica, b.record.dot.replica) || a.record.dot.seq - b.record.dot.seq

const classify = (record: Record, length: (replica: ReplicaId) => number, at: (replica: ReplicaId, seq: number) => Record | undefined): IngestResult => {
  const { replica, seq } = record.dot
  const have = length(replica)
  if (seq <= have) return sameContent(at(replica, seq), record) ? 'held' : 'mismatch'
  if (seq !== have + 1) return 'gap'
  return Object.keys(record.deps).every((other) => seqOf(record.deps, other) <= length(other)) ? 'added' : 'missing-deps'
}

// Grow-only and causally closed (I1, I2, I17). There is no way to remove or replace a record.
export class RecordSet {
  // Per replica, the record with seq n is at index n - 1.
  readonly #byReplica = new Map<ReplicaId, Entry[]>()
  #size = 0

  get size(): number {
    return this.#size
  }

  vector(): VersionVector {
    const replicas = [...this.#byReplica.keys()].sort(compareText)
    return Object.fromEntries(replicas.map((replica) => [replica, this.#byReplica.get(replica)?.length ?? 0]))
  }

  get(dot: Dot): Record | undefined {
    return this.#entry(dot.replica, dot.seq)?.record
  }

  has(dot: Dot): boolean {
    return this.#entry(dot.replica, dot.seq) !== undefined
  }

  // One more than the highest lamport in the record's causal past.
  lamportOf(dot: Dot): number | undefined {
    return this.#entry(dot.replica, dot.seq)?.lamport
  }

  // Trusts the envelope's shape: check untrusted input with isRecord first.
  ingest(record: Record): IngestResult {
    const result = classify(record, this.#length, (replica, seq) => this.#entry(replica, seq)?.record)
    if (result !== 'added') return result
    const { replica, seq } = record.dot
    const held = this.#byReplica.get(replica)
    // The set is closed, so the highest lamport in the past is at the deps' frontier. The
    // record's own previous seq counts whether or not deps names it.
    const seen = Object.keys(record.deps).map((other) => this.#entry(other, seqOf(record.deps, other))?.lamport ?? 0)
    const entry = { record, lamport: 1 + Math.max(this.#entry(replica, seq - 1)?.lamport ?? 0, ...seen) }
    if (held === undefined) this.#byReplica.set(replica, [entry])
    else held.push(entry)
    this.#size += 1
    return 'added'
  }

  // What ingesting the records in turn would return, changing nothing. Lets a caller
  // store a chunk before the set takes it (ADR-0010, amendment).
  preview(records: readonly Record[]): IngestResult[] {
    const extra = new Map<ReplicaId, Record[]>()
    const length = (replica: ReplicaId): number => this.#length(replica) + (extra.get(replica)?.length ?? 0)
    const at = (replica: ReplicaId, seq: number): Record | undefined => {
      const base = this.#length(replica)
      return seq <= base ? this.#entry(replica, seq)?.record : extra.get(replica)?.[seq - base - 1]
    }
    return records.map((record) => {
      const result = classify(record, length, at)
      if (result === 'added') extra.set(record.dot.replica, [...(extra.get(record.dot.replica) ?? []), record])
      return result
    })
  }

  // The records a holder of `vector` lacks, in (lamport, replica, seq) order: every record
  // follows its whole causal past, so the receiver stays closed wherever the delta is cut.
  delta(vector: VersionVector): Record[] {
    const missing: Entry[] = []
    for (const [replica, held] of this.#byReplica) missing.push(...held.slice(seqOf(vector, replica)))
    return missing.sort(deltaOrder).map((entry) => entry.record)
  }

  // SHA-256 over each covered record's hash, in dot order. Two sets that hold the same
  // records under the dots `vector` names agree, whatever order they arrived in (ADR-0009,
  // fourth amendment). Throws for a vector naming a record not held.
  digest(vector: VersionVector): string {
    const replicas = Object.keys(vector).sort(compareText)
    const count = replicas.reduce((sum, replica) => sum + seqOf(vector, replica), 0)
    const joined = new Uint8Array(count * 32)
    let at = 0
    for (const replica of replicas) {
      const held = this.#byReplica.get(replica) ?? []
      const upto = seqOf(vector, replica)
      if (upto > held.length) throw new Error(`digest: ${replica}:${upto} is not held`)
      for (const entry of held.slice(0, upto)) {
        entry.hash ??= recordHash(entry.record)
        joined.set(entry.hash, at)
        at += 32
      }
    }
    return hex(sha256(joined))
  }

  records(): Record[] {
    return this.delta({})
  }

  merge(other: RecordSet): void {
    for (const record of other.delta(this.vector())) {
      const result = this.ingest(record)
      if (result !== 'added') throw new Error(`merge: ${record.dot.replica}:${record.dot.seq} ${result}`)
    }
  }

  readonly #length = (replica: ReplicaId): number => this.#byReplica.get(replica)?.length ?? 0

  #entry(replica: ReplicaId, seq: number): Entry | undefined {
    return this.#byReplica.get(replica)?.[seq - 1]
  }
}
