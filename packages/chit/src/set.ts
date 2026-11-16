import { compareText, type Dot, type ReplicaId, seqOf, type VersionVector } from './clock.ts'
import type { Record } from './record.ts'

// 'gap' and 'missing-deps' are "not yet": nothing changed, offer the record again later
// (ADR-0009 amendment).
export type IngestResult = 'added' | 'held' | 'gap' | 'missing-deps'

const deltaOrder = (a: Record, b: Record): number =>
  a.lamport - b.lamport || compareText(a.dot.replica, b.dot.replica) || a.dot.seq - b.dot.seq

// Grow-only and causally closed (I1, I2, I17). There is no way to remove or replace a record.
export class RecordSet {
  // Per replica, the record with seq n is at index n - 1.
  readonly #byReplica = new Map<ReplicaId, Record[]>()
  #size = 0
  #lamport = 0

  get size(): number {
    return this.#size
  }

  // The highest lamport held. A new record takes one more.
  get lamport(): number {
    return this.#lamport
  }

  vector(): VersionVector {
    const replicas = [...this.#byReplica.keys()].sort(compareText)
    return Object.fromEntries(replicas.map((replica) => [replica, this.#byReplica.get(replica)?.length ?? 0]))
  }

  get(dot: Dot): Record | undefined {
    return this.#byReplica.get(dot.replica)?.[dot.seq - 1]
  }

  has(dot: Dot): boolean {
    return this.get(dot) !== undefined
  }

  // Trusts the envelope's shape: check untrusted input with isRecord first.
  ingest(record: Record): IngestResult {
    const { replica, seq } = record.dot
    const held = this.#byReplica.get(replica)
    const have = held?.length ?? 0
    if (seq <= have) return 'held'
    if (seq !== have + 1) return 'gap'
    if (!this.#holds(record.deps)) return 'missing-deps'
    if (held === undefined) this.#byReplica.set(replica, [record])
    else held.push(record)
    this.#size += 1
    this.#lamport = Math.max(this.#lamport, record.lamport)
    return 'added'
  }

  #holds(deps: VersionVector): boolean {
    return Object.keys(deps).every((replica) => seqOf(deps, replica) <= (this.#byReplica.get(replica)?.length ?? 0))
  }

  // The records a holder of `vector` lacks, in (lamport, replica, seq) order: every record
  // follows its whole causal past, so the receiver stays closed wherever the delta is cut.
  delta(vector: VersionVector): Record[] {
    const missing: Record[] = []
    for (const [replica, held] of this.#byReplica) missing.push(...held.slice(seqOf(vector, replica)))
    return missing.sort(deltaOrder)
  }

  records(): Record[] {
    return this.delta({})
  }

  merge(other: RecordSet): void {
    for (const record of other.delta(this.vector())) {
      const result = this.ingest(record)
      if (result === 'gap' || result === 'missing-deps') throw new Error(`merge declined ${replicaSeq(record.dot)}: ${result}`)
    }
  }
}

const replicaSeq = (dot: Dot): string => `${dot.replica}:${dot.seq}`
