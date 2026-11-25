// Settlement plan: the fewest transfers that settle every net position (ADR-0005).
import { compareText } from '../clock.ts'
import type { MemberId } from '../record.ts'
import type { Balance, Debt } from './balances.ts'

// Bump when any output for the same input could change (ADR-0005).
export const SIMPLIFY_VERSION = 1
// Exact search up to this many non-zero positions; greedy above. Changing it needs ADR-0005.
export const EXACT_LIMIT = 12

// `direct`: member pairs with a non-zero pairwise balance, the count screen 08 compares
// against. `exact`: false when the group was past EXACT_LIMIT and greedy ran instead.
export type Plan = { readonly version: number; readonly transfers: readonly Debt[]; readonly direct: number; readonly exact: boolean }

type Position = { readonly member: MemberId; amountMinor: number }

export function simplify(net: readonly Balance[], pairwise: readonly Debt[]): Plan {
  const sorted = [...net].sort((a, b) => compareText(a.member, b.member))
  let total = 0
  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i]
    if (b === undefined) continue
    if (!Number.isSafeInteger(b.amountMinor)) throw new RangeError(`position for ${b.member} is not an integer`)
    if (i > 0 && sorted[i - 1]?.member === b.member) throw new RangeError(`member ${b.member} appears twice`)
    total += b.amountMinor
  }
  if (total !== 0) throw new RangeError('positions do not sum to zero')

  const live = sorted.filter((b) => b.amountMinor !== 0)
  const exact = live.length <= EXACT_LIMIT
  const parts = exact ? partition(live.map((b) => b.amountMinor)).map((mask) => live.filter((_, i) => (mask >> i) & 1)) : [live]
  const transfers = parts.flatMap(settle).sort((a, b) => compareText(a.from, b.from) || compareText(a.to, b.to))
  return { version: SIMPLIFY_VERSION, transfers, direct: directCount(pairwise), exact }
}

// The most zero-sum parts, as bitmasks over `values`. A part of k settles in k-1 transfers,
// so the most parts is the fewest transfers. `most[m]` is the most zero-sum prefixes over
// any ordering of m, which for a zero-sum m is the most parts it splits into.
function partition(values: readonly number[]): number[] {
  const n = values.length
  const size = 1 << n
  const sum = new Array<number>(size).fill(0)
  const most = new Array<number>(size).fill(0)
  for (let m = 1; m < size; m++) {
    const low = m & -m
    sum[m] = (sum[m ^ low] ?? 0) + (values[31 - Math.clz32(low)] ?? 0)
    let best = 0
    for (let rest = m; rest !== 0; rest &= rest - 1) best = Math.max(best, most[m ^ (rest & -rest)] ?? 0)
    most[m] = best + (sum[m] === 0 ? 1 : 0)
  }

  // Take, for the lowest remaining position, the smallest-valued zero-sum part holding it
  // that keeps the count maximal. Fixed order, so every device picks the same partition.
  const parts: number[] = []
  let remaining = size - 1
  while (remaining !== 0) {
    const low = remaining & -remaining
    const target = (most[remaining] ?? 0) - 1
    let chosen = remaining
    // (s - remaining) & remaining steps through the submasks of remaining in ascending order.
    for (let s = low; ; s = (s - remaining) & remaining) {
      if (s & low && sum[s] === 0 && most[remaining ^ s] === target) {
        chosen = s
        break
      }
      if (s === remaining) break
    }
    parts.push(chosen)
    remaining ^= chosen
  }
  return parts
}

// Largest debtor pays largest creditor until both sides are empty; ties by member id,
// which `members` is already sorted by.
function settle(members: readonly Balance[]): Debt[] {
  const debtors: Position[] = members.filter((b) => b.amountMinor < 0).map((b) => ({ member: b.member, amountMinor: -b.amountMinor }))
  const creditors: Position[] = members.filter((b) => b.amountMinor > 0).map((b) => ({ member: b.member, amountMinor: b.amountMinor }))
  const largest = (xs: Position[]): Position | undefined => xs.reduce<Position | undefined>((best, x) => (x.amountMinor > 0 && (best === undefined || x.amountMinor > best.amountMinor) ? x : best), undefined)
  const out: Debt[] = []
  for (;;) {
    const d = largest(debtors)
    const c = largest(creditors)
    if (d === undefined || c === undefined) return out
    const amountMinor = Math.min(d.amountMinor, c.amountMinor)
    out.push({ from: d.member, to: c.member, amountMinor })
    d.amountMinor -= amountMinor
    c.amountMinor -= amountMinor
  }
}

function directCount(pairwise: readonly Debt[]): number {
  const pairs = new Map<string, number>()
  for (const d of pairwise) {
    if (d.from === d.to) continue
    const [low, high, sign] = compareText(d.from, d.to) < 0 ? [d.from, d.to, 1] : [d.to, d.from, -1]
    const k = `${low}\u0000${high}`
    pairs.set(k, (pairs.get(k) ?? 0) + sign * d.amountMinor)
  }
  let count = 0
  for (const v of pairs.values()) if (v !== 0) count += 1
  return count
}
