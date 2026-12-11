import { compareText } from './clock.ts'
import type { MemberId } from './record.ts'

export type Share = { readonly member: MemberId; readonly amountMinor: number }

export type Split = { readonly kind: 'equal' | 'exact' | 'percent'; readonly shares: readonly Share[] }

// One hundredth of a percent. A split's parts sum to 10 000.
export type Part = { readonly member: MemberId; readonly basisPoints: number }

// Who paid how much. Each paid at least one unit, and together exactly the amount.
export type Payer = { readonly member: MemberId; readonly amountMinor: number }

// One sharer's debt to one payer for one expense. `from` and `to` can be the same member.
export type Owed = { readonly from: MemberId; readonly to: MemberId; readonly amountMinor: number }

// Two positive integers: an amount times numerator over denominator.
export type Ratio = { readonly numerator: number; readonly denominator: number }

// Frozen into an expense in another currency (ADR-0006): amountMinor of the expense's
// currency is amountMinor * numerator / denominator minor units of `to`.
export type Rate = Ratio & { readonly to: string }

export type MoneyErrorReason = 'amount' | 'members' | 'shares' | 'sum' | 'basis-points' | 'rotation' | 'payers' | 'rate'

export class MoneyError extends Error {
  readonly reason: MoneyErrorReason

  constructor(reason: MoneyErrorReason) {
    super(`money: ${reason}`)
    this.name = 'MoneyError'
    this.reason = reason
  }
}

const WHOLE = 10_000

const isWhole = (x: number): boolean => Number.isSafeInteger(x) && x >= 0

const isAmount = (x: number): boolean => isWhole(x) && x >= 1

// The dividend is made a multiple of the divisor first, so the division is exact (I7).
const quotient = (x: number, by: number): number => (x - (x % by)) / by
const bigQuotient = (x: bigint, by: bigint): bigint => (x - (x % by)) / by

const byMember = <T extends { readonly member: MemberId }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => compareText(a.member, b.member))

const areDistinctMembers = (sorted: readonly { readonly member: MemberId }[]): boolean =>
  sorted.length > 0 && sorted.every((row, i) => row.member.length > 0 && row.member !== sorted[i - 1]?.member)

const sumsTo = (amountMinor: number, shares: readonly Share[]): boolean => {
  // Counting down cannot leave the safe range; adding up can.
  let left = amountMinor
  for (const share of shares) {
    if (share.amountMinor > left) return false
    left -= share.amountMinor
  }
  return left === 0
}

type Weight = { readonly member: MemberId; readonly weight: number }

// floor(x * y / by) and the remainder, for 0 <= x, y <= by, by long multiplication
// over y's bits. Every intermediate stays below `by`, so nothing leaves the safe range.
const mulDiv = (x: number, y: number, by: number): { q: number; r: number } => {
  const bits: number[] = []
  for (let n = y; n > 0; n = quotient(n, 2)) bits.push(n % 2)
  let q = 0
  let r = 0
  for (let i = bits.length - 1; i >= 0; i -= 1) {
    q += q
    if (r >= by - r) {
      r -= by - r
      q += 1
    } else r += r
    if (bits[i] === 1) {
      if (r >= by - x) {
        r -= by - x
        q += 1
      } else r += x
    }
  }
  return { q, r }
}

// Largest remainder: round every share down, then give the units left over to the
// largest fractions. A tie goes to whoever comes first counting from the member at
// index `rotation mod n`, wrapping round. `sorted` is in member order.
const allocate = (amountMinor: number, sorted: readonly Weight[], whole: number, rotation: number): Share[] => {
  if (!Number.isSafeInteger(rotation)) throw new MoneyError('rotation')
  const n = sorted.length
  const first = rotation % n
  // amount * weight can pass 2^53, so split the amount: (q * whole + r) * weight / whole.
  const q = quotient(amountMinor, whole)
  const r = amountMinor % whole
  const rows = sorted.map(({ member, weight }, i) => {
    const part = mulDiv(r, weight, whole)
    // first may be negative; adding n keeps the turn in 0..n-1.
    return { member, floor: q * weight + part.q, fraction: part.r, turn: (i - first + n) % n }
  })
  const leftOver = rows.reduce((left, row) => left - row.floor, amountMinor)
  const roundedUp = [...rows]
    .sort((a, b) => b.fraction - a.fraction || a.turn - b.turn)
    .slice(0, leftOver)
    .map((row) => row.member)
  return rows.map(({ member, floor }) => ({ member, amountMinor: roundedUp.includes(member) ? floor + 1 : floor }))
}

export function splitEqually(amountMinor: number, members: readonly MemberId[], rotation = 0): Split {
  if (!isAmount(amountMinor)) throw new MoneyError('amount')
  const sorted = byMember(members.map((member) => ({ member, weight: 1 })))
  if (!areDistinctMembers(sorted)) throw new MoneyError('members')
  return { kind: 'equal', shares: allocate(amountMinor, sorted, sorted.length, rotation) }
}

export function splitExactly(amountMinor: number, shares: readonly Share[]): Split {
  if (!isAmount(amountMinor)) throw new MoneyError('amount')
  const sorted = byMember(shares.map(({ member, amountMinor }) => ({ member, amountMinor })))
  if (!areDistinctMembers(sorted)) throw new MoneyError('members')
  if (!sorted.every((share) => isWhole(share.amountMinor))) throw new MoneyError('shares')
  if (!sumsTo(amountMinor, sorted)) throw new MoneyError('sum')
  return { kind: 'exact', shares: sorted }
}

export function splitByBasisPoints(amountMinor: number, parts: readonly Part[], rotation = 0): Split {
  if (!isAmount(amountMinor)) throw new MoneyError('amount')
  const sorted = byMember(parts.map(({ member, basisPoints }) => ({ member, weight: basisPoints })))
  if (!areDistinctMembers(sorted)) throw new MoneyError('members')
  const valid = sorted.every((part) => isWhole(part.weight) && part.weight <= WHOLE)
  if (!valid || sorted.reduce((sum, part) => sum + part.weight, 0) !== WHOLE) throw new MoneyError('basis-points')
  return { kind: 'percent', shares: allocate(amountMinor, sorted, WHOLE, rotation) }
}

// For the fold, which ignores a version this fails for (I6). Order is not checked.
export function isSplitOf(amountMinor: number, shares: readonly Share[]): boolean {
  return isAmount(amountMinor) && areDistinctMembers(byMember(shares)) && shares.every((share) => isWhole(share.amountMinor)) && sumsTo(amountMinor, shares)
}

export function payersOf(amountMinor: number, payers: readonly Payer[]): Payer[] {
  if (!isAmount(amountMinor)) throw new MoneyError('amount')
  const sorted = byMember(payers.map(({ member, amountMinor }) => ({ member, amountMinor })))
  if (!areDistinctMembers(sorted)) throw new MoneyError('members')
  if (!sorted.every((payer) => isAmount(payer.amountMinor))) throw new MoneyError('payers')
  if (!sumsTo(amountMinor, sorted)) throw new MoneyError('sum')
  return sorted
}

// For the fold, which ignores a version this fails for. Order is not checked.
export function isPaidBy(amountMinor: number, payers: readonly Payer[]): boolean {
  return isAmount(amountMinor) && areDistinctMembers(byMember(payers)) && payers.every((payer) => isAmount(payer.amountMinor)) && sumsTo(amountMinor, payers)
}

// Sharers in member order each divide their share across the payers in proportion to
// what each payer is still owed, so every payer receives exactly what they paid
// (ADR-0016, amendment 2026-11-23). Shares and payers must sum to the same amount.
export function divideShares(shares: readonly Share[], payers: readonly Payer[]): Owed[] {
  let owed = byMember(payers).map(({ member, amountMinor }) => ({ member, weight: amountMinor }))
  let left = owed.reduce((sum, p) => sum + p.weight, 0)
  const rows: Owed[] = []
  for (const share of byMember(shares)) {
    if (share.amountMinor === 0) continue
    const parts = allocate(share.amountMinor, owed, left, 0)
    for (const part of parts) if (part.amountMinor > 0) rows.push({ from: share.member, to: part.member, amountMinor: part.amountMinor })
    owed = owed.map((p, i) => ({ member: p.member, weight: p.weight - (parts[i]?.amountMinor ?? 0) })).filter((p) => p.weight > 0)
    left -= share.amountMinor
  }
  return rows
}

// ---------- conversion (ADR-0006) ----------

// No bigint literals: they do not survive the lowering the Hermes check uses.
const ZERO = BigInt(0)
const ONE = BigInt(1)
const TWO = BigInt(2)
const TEN = BigInt(10)
const SAFE = BigInt(Number.MAX_SAFE_INTEGER)

export const isRatio = (r: Ratio): boolean => isAmount(r.numerator) && isAmount(r.denominator)

// amountMinor * rate, to the nearest unit, ties to even. Undefined if not a safe integer.
export function convert(amountMinor: number, rate: Ratio): number | undefined {
  if (!isWhole(amountMinor) || !isRatio(rate)) return undefined
  const exact = BigInt(amountMinor) * BigInt(rate.numerator)
  const by = BigInt(rate.denominator)
  const r = exact % by
  const q = bigQuotient(exact, by)
  const up = TWO * r > by || (TWO * r === by && q % TWO === ONE)
  const out = up ? q + ONE : q
  return out <= SAFE ? Number(out) : undefined
}

// Rows summing to `from`, converted to sum exactly to `to` by largest remainder, ties
// rotated as splits are. For payers and shares of a converted expense.
export function scale(rows: readonly Share[], from: number, to: number, rotation = 0): Share[] {
  if (!isWhole(to)) throw new MoneyError('amount')
  const sorted = byMember(rows)
  if (!isAmount(from) || !sumsTo(from, sorted)) throw new MoneyError('sum')
  return allocate(
    to,
    sorted.map(({ member, amountMinor }) => ({ member, weight: amountMinor })),
    from,
    rotation,
  )
}

const powerOfTen = (exponent: number): bigint => {
  let out = ONE
  for (let i = 0; i < exponent; i += 1) out *= TEN
  return out
}

const gcd = (a: bigint, b: bigint): bigint => (b === ZERO ? a : gcd(b, a % b))

// A rate between major units as a rate between minor units, in lowest terms: one minor
// unit of a currency with exponent `from` is worth rate * 10^to / 10^from minor units of `to`.
export function minorRate(rate: Ratio, from: number, to: number): Ratio {
  if (!isRatio(rate) || !isWhole(from) || !isWhole(to)) throw new MoneyError('rate')
  const n = BigInt(rate.numerator) * powerOfTen(to)
  const d = BigInt(rate.denominator) * powerOfTen(from)
  const g = gcd(n, d)
  const numerator = bigQuotient(n, g)
  const denominator = bigQuotient(d, g)
  if (numerator > SAFE || denominator > SAFE) throw new MoneyError('rate')
  return { numerator: Number(numerator), denominator: Number(denominator) }
}

// The inverse of minorRate: a rate between minor units as the rate between major units a
// person reads, in lowest terms. For pre-filling an edit (ADR-0006).
export function majorRate(rate: Ratio, from: number, to: number): Ratio {
  if (!isRatio(rate) || !isWhole(from) || !isWhole(to)) throw new MoneyError('rate')
  const n = BigInt(rate.numerator) * powerOfTen(from)
  const d = BigInt(rate.denominator) * powerOfTen(to)
  const g = gcd(n, d)
  const numerator = bigQuotient(n, g)
  const denominator = bigQuotient(d, g)
  if (numerator > SAFE || denominator > SAFE) throw new MoneyError('rate')
  return { numerator: Number(numerator), denominator: Number(denominator) }
}
