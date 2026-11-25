import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { compareText } from '../clock.ts'
import type { Balance, Debt } from './balances.ts'
import { EXACT_LIMIT, SIMPLIFY_VERSION, simplify } from './simplify.ts'

const net = (pairs: Record<string, number>): Balance[] => Object.entries(pairs).map(([member, amountMinor]) => ({ member, amountMinor }))

// Every plan must leave each member at exactly zero once its transfers are applied.
function residue(positions: readonly Balance[], transfers: readonly Debt[]): Map<string, number> {
  const left = new Map(positions.map((b) => [b.member, b.amountMinor]))
  for (const t of transfers) {
    left.set(t.from, (left.get(t.from) ?? 0) + t.amountMinor)
    left.set(t.to, (left.get(t.to) ?? 0) - t.amountMinor)
  }
  return left
}

const settles = (positions: readonly Balance[], transfers: readonly Debt[]): boolean => [...residue(positions, transfers).values()].every((v) => v === 0)

// Oracle: the fewest transfers is n minus the most parts a partition of the non-zero
// positions can have with every part summing to zero (each connected component of a
// settling graph sums to zero and needs at least size-1 edges). Enumerates every set
// partition, so only for small n.
function oracle(positions: readonly Balance[]): number {
  const values = positions.map((b) => b.amountMinor).filter((v) => v !== 0)
  let best = 0
  const parts: number[] = []
  const walk = (i: number): void => {
    if (i === values.length) {
      if (parts.every((s) => s === 0)) best = Math.max(best, parts.length)
      return
    }
    const v = values[i] ?? 0
    for (let p = 0; p < parts.length; p++) {
      parts[p] = (parts[p] ?? 0) + v
      walk(i + 1)
      parts[p] = (parts[p] ?? 0) - v
    }
    parts.push(v)
    walk(i + 1)
    parts.pop()
  }
  walk(0)
  return values.length - best
}

// Positions that sum to zero: n-1 random, the last balancing them. Ids are distinct.
const positionsArb = (min: number, max: number, range = 20) =>
  fc
    .uniqueArray(fc.stringMatching(/^[a-z]{1,3}$/), { minLength: min, maxLength: max })
    .chain((ids) => fc.tuple(fc.constant(ids), fc.array(fc.integer({ min: -range, max: range }), { minLength: ids.length, maxLength: ids.length })))
    .filter(([ids]) => ids.length > 0)
    .map(([ids, amounts]) => {
      const head = amounts.slice(0, -1)
      const last = -head.reduce((s, v) => s + v, 0)
      return ids.map((member, i) => ({ member, amountMinor: i < head.length ? (head[i] ?? 0) : last }))
    })

describe('simplify (ADR-0005)', () => {
  it('carries the algorithm version and the exact threshold', () => {
    expect(SIMPLIFY_VERSION).toBe(1)
    expect(EXACT_LIMIT).toBe(12)
  })

  it('has nothing to do when everyone is square', () => {
    const plan = simplify(net({ a: 0, b: 0 }), [])
    expect(plan.transfers).toEqual([])
    expect(plan.exact).toBe(true)
    expect(plan.direct).toBe(0)
  })

  it('settles two people with one transfer, debtor to creditor', () => {
    expect(simplify(net({ maya: -500, sam: 500 }), []).transfers).toEqual([{ from: 'maya', to: 'sam', amountMinor: 500 }])
  })

  it('finds independent pairs instead of a chain', () => {
    // Greedy over all four would chain d->a, then c->a and c->b: three transfers.
    const plan = simplify(net({ a: 60, b: 40, c: -45, d: -55 }), [])
    expect(plan.transfers).toHaveLength(3)
    const pairs = simplify(net({ a: 60, b: 40, c: -40, d: -60 }), [])
    expect(pairs.transfers).toEqual([
      { from: 'c', to: 'b', amountMinor: 40 },
      { from: 'd', to: 'a', amountMinor: 60 },
    ])
  })

  it('beats greedy where greedy is not minimal', () => {
    // Greedy over everyone: e->c 4, a->d 3, b->c 1, b->d 1. Exact: {d,e} and {a,b,c}.
    const positions = net({ a: -3, b: -2, c: 5, d: 4, e: -4 })
    expect(simplify(positions, []).transfers).toEqual([
      { from: 'a', to: 'c', amountMinor: 3 },
      { from: 'b', to: 'c', amountMinor: 2 },
      { from: 'e', to: 'd', amountMinor: 4 },
    ])
    expect(oracle(positions)).toBe(3)
  })

  it('breaks ties by ascending bitmask over ids sorted bytewise', () => {
    // {a,c},{b,d} and {a,d},{b,c} both settle in two; the part holding a and the lowest
    // other id is found first.
    expect(simplify(net({ d: 1, c: 1, b: -1, a: -1 }), []).transfers).toEqual([
      { from: 'a', to: 'c', amountMinor: 1 },
      { from: 'b', to: 'd', amountMinor: 1 },
    ])
  })

  it('takes the part holding the lowest id first, even when a smaller mask lacks it', () => {
    // {b,c} is the smallest zero-sum mask, but a's part is chosen first: {a,b,d,f}, {c,e}.
    expect(simplify(net({ a: 2, b: 1, c: -1, d: 2, e: 1, f: -5 }), []).transfers).toEqual([
      { from: 'c', to: 'e', amountMinor: 1 },
      { from: 'f', to: 'a', amountMinor: 2 },
      { from: 'f', to: 'b', amountMinor: 1 },
      { from: 'f', to: 'd', amountMinor: 2 },
    ])
  })

  it('within a part matches the largest debtor with the largest creditor, ties by id', () => {
    // One part (no zero-sum proper subset): a:-5 b:-3 c:+4 d:+4.
    // a(-5)->c(+4) by id tie: 4; a(-1)->d: 1; b(-3)->d(+3): 3.
    expect(simplify(net({ a: -5, b: -3, c: 4, d: 4 }), []).transfers).toEqual([
      { from: 'a', to: 'c', amountMinor: 4 },
      { from: 'a', to: 'd', amountMinor: 1 },
      { from: 'b', to: 'd', amountMinor: 3 },
    ])
  })

  it('counts the direct way as member pairs with a non-zero pairwise balance', () => {
    const pairwise: Debt[] = [
      { from: 'a', to: 'b', amountMinor: 5 },
      { from: 'a', to: 'c', amountMinor: 3 },
      { from: 'c', to: 'b', amountMinor: 0 },
      { from: 'b', to: 'a', amountMinor: 5 },
    ]
    // a-b nets to zero in both directions; a-c remains; c-b is zero.
    expect(simplify(net({ a: -3, b: 0, c: 3 }), pairwise).direct).toBe(1)
  })

  it('is exact at 12 non-zero positions and greedy at 13', () => {
    const twelve = net(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`m${String(i).padStart(2, '0')}`, i % 2 === 0 ? 1 : -1])))
    expect(simplify(twelve, []).exact).toBe(true)
    const thirteen = net({ ...Object.fromEntries(twelve.map((b) => [b.member, b.amountMinor])), m12: 0, m13: 2, m14: -2 })
    expect(thirteen.filter((b) => b.amountMinor !== 0)).toHaveLength(14)
    const plan = simplify(thirteen, [])
    expect(plan.exact).toBe(false)
    expect(settles(thirteen, plan.transfers)).toBe(true)
  })

  it('ignores zero positions when counting toward the threshold', () => {
    const many = net({ ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`z${String(i).padStart(2, '0')}`, 0])), a: 3, b: -3 })
    expect(simplify(many, []).exact).toBe(true)
  })

  it('rejects positions that do not sum to zero or repeat a member', () => {
    expect(() => simplify(net({ a: 1, b: 0 }), [])).toThrow(RangeError)
    expect(() =>
      simplify(
        [
          { member: 'a', amountMinor: 1 },
          { member: 'a', amountMinor: -1 },
        ],
        [],
      ),
    ).toThrow(RangeError)
    expect(() => simplify(net({ a: 0.5, b: -0.5 }), [])).toThrow(RangeError)
  })

  it('returns transfers sorted by payer then payee, each positive', () => {
    const plan = simplify(net({ a: 9, b: -2, c: -3, d: -4 }), [])
    expect(plan.transfers.every((t) => t.amountMinor > 0)).toBe(true)
    const sorted = [...plan.transfers].sort((x, y) => compareText(x.from, y.from) || compareText(x.to, y.to))
    expect(plan.transfers).toEqual(sorted)
  })
})

describe('simplify properties', () => {
  it('every plan settles every position exactly', () => {
    fc.assert(
      fc.property(positionsArb(1, 20, 10_000), (positions) => {
        expect(settles(positions, simplify(positions, []).transfers)).toBe(true)
      }),
      { numRuns: 500 },
    )
  })

  it('matches the brute-force minimum up to 8 non-zero positions', () => {
    fc.assert(
      fc.property(positionsArb(1, 8, 4), (positions) => {
        expect(simplify(positions, []).transfers).toHaveLength(oracle(positions))
      }),
      { numRuns: 1_000 },
    )
  })

  it('matches the brute-force minimum at 9 to 10 with many zero-sum subsets', () => {
    fc.assert(
      fc.property(positionsArb(9, 10, 2), (positions) => {
        expect(simplify(positions, []).transfers).toHaveLength(oracle(positions))
      }),
      { numRuns: 60 },
    )
  })

  it('never uses more than n-1 transfers, exact or greedy', () => {
    fc.assert(
      fc.property(positionsArb(1, 30, 50), (positions) => {
        const n = positions.filter((b) => b.amountMinor !== 0).length
        expect(simplify(positions, []).transfers.length).toBeLessThanOrEqual(Math.max(0, n - 1))
      }),
      { numRuns: 300 },
    )
  })

  it('is identical for any permutation of the input (I9)', () => {
    fc.assert(
      fc.property(
        positionsArb(1, 16, 6).chain((p) => fc.tuple(fc.constant(p), fc.shuffledSubarray(p, { minLength: p.length, maxLength: p.length }))),
        ([positions, shuffled]) => {
          expect(simplify(shuffled, [])).toEqual(simplify(positions, []))
        },
      ),
      { numRuns: 500 },
    )
  })

  it('generator reaches the shapes the properties rely on', () => {
    const samples = fc.sample(positionsArb(1, 8, 4), 2_000)
    const nonZero = samples.map((p) => p.filter((b) => b.amountMinor !== 0).length)
    const beatsChain = samples.filter((p) => oracle(p) < Math.max(0, p.filter((b) => b.amountMinor !== 0).length - 1)).length
    // Sizes across the range, and a good share of cases where splitting into parts matters.
    expect(new Set(nonZero).size).toBeGreaterThanOrEqual(8)
    expect(beatsChain / samples.length).toBeGreaterThan(0.15)
    const tens = fc.sample(positionsArb(9, 10, 2), 60).filter((p) => p.filter((b) => b.amountMinor !== 0).length >= 7)
    expect(tens.length).toBeGreaterThan(40)
  })
})
