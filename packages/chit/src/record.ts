import type { Dot, VersionVector } from './clock.ts'

export type MemberId = string

export type Body = { readonly type: string; readonly [field: string]: unknown }

export type Record = {
  readonly dot: Dot
  readonly deps: VersionVector
  readonly author: MemberId
  // Display only. Nothing orders or resolves by it (ADR-0002).
  readonly wall: number
  readonly body: Body
}

// What a fold is given. It has no wall clock, so nothing it decides can read one (I5).
export type FoldRecord = {
  readonly dot: Dot
  readonly deps: VersionVector
  readonly author: MemberId
  readonly body: Body
}

export const forFold = ({ dot, deps, author, body }: Record): FoldRecord => ({ dot, deps, author, body })

export type Fields = { readonly [field: string]: unknown }

export const isObject = (x: unknown): x is Fields => typeof x === 'object' && x !== null && !Array.isArray(x)

export const hasExactly = (x: Fields, fields: readonly string[]): boolean =>
  Object.keys(x).length === fields.length && fields.every((field) => Object.hasOwn(x, field))

export const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1

export const isName = (x: unknown): x is string => typeof x === 'string' && x.length > 0

// Envelope shape only. What a body means, and whether its type is known, is the fold's to decide (I11).
export function isRecord(x: unknown): x is Record {
  if (!isObject(x) || !hasExactly(x, ['dot', 'deps', 'author', 'wall', 'body'])) return false
  const { dot, deps, author, wall, body } = x
  if (!isObject(dot) || !hasExactly(dot, ['replica', 'seq']) || !isName(dot.replica) || !isCount(dot.seq)) return false
  if (!isObject(deps) || !Object.keys(deps).every((replica) => isName(replica) && isCount(deps[replica]))) return false
  // The author of seq n had seen exactly its own n - 1 (I2).
  const own = Object.hasOwn(deps, dot.replica) ? deps[dot.replica] : 0
  if (own !== dot.seq - 1) return false
  if (!isName(author)) return false
  if (typeof wall !== 'number' || !Number.isSafeInteger(wall)) return false
  return isObject(body) && isName(body.type)
}

// Equality of JSON values, whatever order their keys were written in.
export function sameContent(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameContent(item, b[i]))
  }
  if (!isObject(a) || !isObject(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameContent(a[key], b[key]))
}
