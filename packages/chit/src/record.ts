import type { Dot, VersionVector } from './clock.ts'

export type MemberId = string

export type Body = { readonly type: string; readonly [field: string]: unknown }

export type Record = {
  readonly dot: Dot
  readonly deps: VersionVector
  readonly lamport: number
  readonly author: MemberId
  // Display only. Nothing orders or resolves by it (ADR-0002).
  readonly wall: number
  readonly body: Body
}

type Fields = { readonly [field: string]: unknown }

const isObject = (x: unknown): x is Fields => typeof x === 'object' && x !== null && !Array.isArray(x)

const hasExactly = (x: Fields, fields: readonly string[]): boolean =>
  Object.keys(x).length === fields.length && fields.every((field) => Object.hasOwn(x, field))

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1

const isName = (x: unknown): x is string => typeof x === 'string' && x.length > 0

// Envelope shape only. What a body means, and whether it is valid, is the fold's to decide (I11).
export function isRecord(x: unknown): x is Record {
  if (!isObject(x) || !hasExactly(x, ['dot', 'deps', 'lamport', 'author', 'wall', 'body'])) return false
  const { dot, deps, lamport, author, wall, body } = x
  if (!isObject(dot) || !hasExactly(dot, ['replica', 'seq']) || !isName(dot.replica) || !isCount(dot.seq)) return false
  if (!isObject(deps) || !Object.keys(deps).every((replica) => isName(replica) && isCount(deps[replica]))) return false
  // The author of seq n had seen exactly its own n - 1 (I2).
  const own = Object.hasOwn(deps, dot.replica) ? deps[dot.replica] : 0
  if (own !== dot.seq - 1) return false
  if (!isCount(lamport) || !isName(author)) return false
  if (typeof wall !== 'number' || !Number.isSafeInteger(wall)) return false
  return isObject(body) && isName(body.type)
}
