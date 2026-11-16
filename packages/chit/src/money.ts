import { compareText } from './clock.ts'
import type { MemberId } from './record.ts'

export type Share = { readonly member: MemberId; readonly amountMinor: number }

export type Split = { readonly kind: 'equal' | 'exact' | 'percent'; readonly shares: readonly Share[] }

// One hundredth of a percent. A split's parts sum to 10 000.
export type Part = { readonly member: MemberId; readonly basisPoints: number }

export type MoneyErrorReason = 'amount' | 'members' | 'shares' | 'sum' | 'basis-points' | 'rotation'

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
  const rows = sorted.map(({ member, weight }, i) => ({
    member,
    floor: q * weight + quotient(r * weight, whole),
    fraction: (r * weight) % whole,
    // first may be negative; adding n keeps the turn in 0..n-1.
    turn: (i - first + n) % n,
  }))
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
