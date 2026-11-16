export type ReplicaId = string

export type Dot = { readonly replica: ReplicaId; readonly seq: number }

// replica -> highest seq seen. Entries are positive; a replica never seen is absent.
export type VersionVector = { readonly [replica: ReplicaId]: number }

export type Stamped = { readonly dot: Dot; readonly deps: VersionVector }

// Code-unit order: the same on every device, unlike localeCompare.
export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

export const compareDots = (a: Dot, b: Dot): number => compareText(a.replica, b.replica) || a.seq - b.seq

// Own properties only: a replica id may be "constructor".
export const seqOf = (vector: VersionVector, replica: ReplicaId): number => (Object.hasOwn(vector, replica) ? (vector[replica] ?? 0) : 0)

export const covers = (vector: VersionVector, dot: Dot): boolean => dot.seq <= seqOf(vector, dot.replica)

export const dominates = (a: VersionVector, b: VersionVector): boolean => Object.keys(b).every((replica) => seqOf(b, replica) <= seqOf(a, replica))

export const inPast = (dot: Dot, of: Stamped): boolean => covers(of.deps, dot)

export const concurrent = (a: Stamped, b: Stamped): boolean => !inPast(a.dot, b) && !inPast(b.dot, a)
