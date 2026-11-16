import { compareText, type Dot, type ReplicaId, seqOf, type VersionVector } from './clock.ts'
import { type Record, sameContent } from './record.ts'

// 'gap' and 'missing-deps' are "not yet": nothing changed, offer the record again later.
// 'mismatch' is a held dot with different content: a protocol error, never retried
// (ADR-0009 amendments).
export type IngestResult = 'added' | 'held' | 'gap' | 'missing-deps' | 'mismatch'

// lamport is derived at ingest, never carried by the record (ADR-0002, second amendment).
type Entry = { readonly record: Record; readonly lamport: number }

const deltaOrder = (a: Entry, b: Entry): number =>
  a.lamport - b.lamport || compareText(a.record.dot.replica, b.record.dot.replica) || a.record.dot.seq - b.record.dot.seq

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
    const { replica, seq } = record.dot
    const held = this.#byReplica.get(replica)
    const have = held?.length ?? 0
    if (seq <= have) return sameContent(held?.[seq - 1]?.record, record) ? 'held' : 'mismatch'
    if (seq !== have + 1) return 'gap'
    const replicas = Object.keys(record.deps)
    if (!replicas.every((other) => seqOf(record.deps, other) <= (this.#byReplica.get(other)?.length ?? 0))) return 'missing-deps'
    // The set is closed, so the highest lamport in the past is at the deps' frontier. The
    // record's own previous seq counts whether or not deps names it.
    const seen = replicas.map((other) => this.#entry(other, seqOf(record.deps, other))?.lamport ?? 0)
    const entry = { record, lamport: 1 + Math.max(held?.[have - 1]?.lamport ?? 0, ...seen) }
    if (held === undefined) this.#byReplica.set(replica, [entry])
    else held.push(entry)
    this.#size += 1
    return 'added'
  }

  // The records a holder of `vector` lacks, in (lamport, replica, seq) order: every record
  // follows its whole causal past, so the receiver stays closed wherever the delta is cut.
  delta(vector: VersionVector): Record[] {
    const missing: Entry[] = []
    for (const [replica, held] of this.#byReplica) missing.push(...held.slice(seqOf(vector, replica)))
    return missing.sort(deltaOrder).map((entry) => entry.record)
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

  #entry(replica: ReplicaId, seq: number): Entry | undefined {
    return this.#byReplica.get(replica)?.[seq - 1]
  }
}
