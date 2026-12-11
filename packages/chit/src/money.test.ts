import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { compareText } from './clock.ts'
import type { Owed, Part, Ratio, Share, Split } from './money.ts'
import { decimalOf, ratioOf } from './decimal.ts'
import { convert, divideShares, isPaidBy, isSplitOf, MoneyError, majorRate, minorRate, payersOf, scale, splitByBasisPoints, splitEqually, splitExactly } from './money.ts'

const RUNS = { numRuns: 1000 }
const MAX = Number.MAX_SAFE_INTEGER
// Above this, amount * basisPoints is no longer a safe integer.
const NAIVE_LIMIT = Math.floor(MAX / 10_000)

const amounts = (split: Split): number[] => split.shares.map((share) => share.amountMinor)
const total = (shares: readonly Share[]): bigint => shares.reduce((sum, share) => sum + BigInt(share.amountMinor), 0n)
const reasonOf = (run: () => unknown): string => {
  try {
    run()
  } catch (error) {
    if (error instanceof MoneyError) return error.reason
    throw error
  }
  return 'no error'
}

// ---------- generators ----------

const amount = fc.oneof(
  fc.integer({ min: 1, max: 100 }),
  fc.integer({ min: 1, max: 1_000_000 }),
  fc.integer({ min: NAIVE_LIMIT, max: MAX }),
  fc.constantFrom(1, MAX, MAX - 1),
)

const members = fc.uniqueArray(fc.oneof(fc.constantFrom('a', 'B', 'b', 'constructor', 'm10', 'm9'), fc.string({ minLength: 1, maxLength: 4 })), {
  minLength: 1,
  maxLength: 8,
})

const cut = (whole: number, cuts: readonly number[]): number[] => {
  const points = [0, ...[...cuts].sort((a, b) => a - b), whole]
  return points.slice(1).map((point, i) => point - (points[i] ?? 0))
}

// Coarse cuts make equal parts, and equal parts make ties in rounding.
const cutPoint = fc.oneof(fc.integer({ min: 0, max: 10_000 }), fc.constantFrom(0, 3333, 5000, 10_000))
const coarseCutPoint = fc.integer({ min: 0, max: 8 }).map((n) => n * 1250)

const parts: fc.Arbitrary<Part[]> = members.chain((ids) =>
  fc
    .oneof(...[cutPoint, coarseCutPoint].map((point) => fc.array(point, { minLength: ids.length - 1, maxLength: ids.length - 1 })))
    .map((cuts) => {
      const points = cut(10_000, cuts)
      return ids.map((member, i) => ({ member, basisPoints: points[i] ?? 0 }))
    }),
)

const exactShares = (whole: number): fc.Arbitrary<Share[]> =>
  members.chain((ids) =>
    fc.array(fc.integer({ min: 0, max: whole }), { minLength: ids.length - 1, maxLength: ids.length - 1 }).map((cuts) => {
      const sizes = cut(whole, cuts)
      return ids.map((member, i) => ({ member, amountMinor: sizes[i] ?? 0 }))
    }),
  )

const rotation = fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 16 }), fc.integer({ min: -16, max: -1 }), fc.maxSafeInteger())

type Case = { amountMinor: number; rotation: number; build: (order: <T>(xs: readonly T[]) => T[]) => Split; kind: Split['kind']; people: number }

const anySplit: fc.Arbitrary<Case> = fc.tuple(amount, rotation).chain(([amountMinor, turn]) =>
  fc.oneof(
    members.map((ids): Case => ({ amountMinor, rotation: turn, kind: 'equal', people: ids.length, build: (order) => splitEqually(amountMinor, order(ids), turn) })),
    parts.map((ps): Case => ({ amountMinor, rotation: turn, kind: 'percent', people: ps.length, build: (order) => splitByBasisPoints(amountMinor, order(ps), turn) })),
    exactShares(amountMinor).map((ss): Case => ({ amountMinor, rotation: 0, kind: 'exact', people: ss.length, build: (order) => splitExactly(amountMinor, order(ss)) })),
  ),
)

// Where a member stands in the queue for a leftover unit: 0 is first.
const turnOf = (index: number, people: number, turn: number): number => Number((((BigInt(index) - BigInt(turn)) % BigInt(people)) + BigInt(people)) % BigInt(people))

const asGiven = <T>(xs: readonly T[]): T[] => [...xs]
const reversed = <T>(xs: readonly T[]): T[] => [...xs].reverse()

// ---------- cases ----------

describe('splitEqually', () => {
  it('divides evenly when it can', () => {
    expect(splitEqually(900, ['a', 'b', 'c'])).toEqual({
      kind: 'equal',
      shares: [
        { member: 'a', amountMinor: 300 },
        { member: 'b', amountMinor: 300 },
        { member: 'c', amountMinor: 300 },
      ],
    })
  })

  it('gives the remainder one unit at a time, lowest member id first', () => {
    expect(amounts(splitEqually(1000, ['c', 'a', 'b']))).toEqual([334, 333, 333])
    expect(amounts(splitEqually(1001, ['c', 'a', 'b']))).toEqual([334, 334, 333])
    expect(amounts(splitEqually(1, ['b', 'a']))).toEqual([1, 0])
  })

  it('orders shares by member id in code-unit order, whatever order it was given', () => {
    expect(splitEqually(100, ['b', 'a', 'B']).shares.map((share) => share.member)).toEqual(['B', 'a', 'b'])
  })

  it('gives one person everything', () => {
    expect(amounts(splitEqually(MAX, ['a']))).toEqual([MAX])
  })

  it('starts the remainder at the member the rotation names, wrapping round', () => {
    expect(amounts(splitEqually(1000, ['a', 'b', 'c'], 0))).toEqual([334, 333, 333])
    expect(amounts(splitEqually(1000, ['a', 'b', 'c'], 1))).toEqual([333, 334, 333])
    expect(amounts(splitEqually(1000, ['a', 'b', 'c'], 2))).toEqual([333, 333, 334])
    expect(amounts(splitEqually(1000, ['a', 'b', 'c'], 3))).toEqual([334, 333, 333])
    expect(amounts(splitEqually(1001, ['c', 'a', 'b'], 2))).toEqual([334, 333, 334])
    expect(amounts(splitEqually(1000, ['a', 'b', 'c'], MAX))).toEqual([333, 334, 333])
  })

  it('counts a negative rotation backwards', () => {
    expect(amounts(splitEqually(1000, ['a', 'b', 'c'], -1))).toEqual([333, 333, 334])
    expect(amounts(splitEqually(1000, ['a', 'b', 'c'], -3))).toEqual([334, 333, 333])
  })

  it('refuses a rotation that is not a whole number', () => {
    for (const bad of [0.5, Number.NaN, Number.POSITIVE_INFINITY, MAX + 1]) {
      expect(reasonOf(() => splitEqually(1000, ['a', 'b', 'c'], bad))).toBe('rotation')
    }
  })

  it('refuses nobody, and the same member twice', () => {
    expect(reasonOf(() => splitEqually(100, []))).toBe('members')
    expect(reasonOf(() => splitEqually(100, ['a', 'a']))).toBe('members')
    expect(reasonOf(() => splitEqually(100, ['a', '']))).toBe('members')
  })

  it('refuses an amount that is not a positive whole number of minor units', () => {
    for (const bad of [0, -100, 10.5, Number.NaN, Number.POSITIVE_INFINITY, MAX + 1]) {
      expect(reasonOf(() => splitEqually(bad, ['a', 'b']))).toBe('amount')
    }
  })
})

describe('splitExactly', () => {
  it('keeps the shares it was given, ordered by member id', () => {
    expect(
      splitExactly(1000, [
        { member: 'b', amountMinor: 250 },
        { member: 'a', amountMinor: 750 },
      ]),
    ).toEqual({
      kind: 'exact',
      shares: [
        { member: 'a', amountMinor: 750 },
        { member: 'b', amountMinor: 250 },
      ],
    })
  })

  it('keeps a share of nothing', () => {
    const split = splitExactly(1000, [
      { member: 'a', amountMinor: 1000 },
      { member: 'b', amountMinor: 0 },
    ])
    expect(amounts(split)).toEqual([1000, 0])
  })

  it('refuses shares that do not sum to the amount', () => {
    const shares = (b: number): Share[] => [
      { member: 'a', amountMinor: 750 },
      { member: 'b', amountMinor: b },
    ]
    expect(reasonOf(() => splitExactly(1000, shares(249)))).toBe('sum')
    expect(reasonOf(() => splitExactly(1000, shares(251)))).toBe('sum')
  })

  it('does not lose a unit to rounding when shares overshoot a large amount', () => {
    const shares: Share[] = [
      { member: 'a', amountMinor: MAX },
      { member: 'b', amountMinor: 1 },
    ]
    expect(reasonOf(() => splitExactly(MAX, shares))).toBe('sum')
  })

  it('refuses a share that is negative or not whole', () => {
    const withB = (b: number): Share[] => [
      { member: 'a', amountMinor: 1000 - b },
      { member: 'b', amountMinor: b },
    ]
    expect(reasonOf(() => splitExactly(1000, withB(-1)))).toBe('shares')
    expect(reasonOf(() => splitExactly(1000, withB(0.5)))).toBe('shares')
    expect(reasonOf(() => splitExactly(1000, withB(Number.NaN)))).toBe('shares')
  })

  it('refuses nobody, and the same member twice', () => {
    expect(reasonOf(() => splitExactly(1000, []))).toBe('members')
    expect(
      reasonOf(() =>
        splitExactly(1000, [
          { member: 'a', amountMinor: 500 },
          { member: 'a', amountMinor: 500 },
        ]),
      ),
    ).toBe('members')
  })

  it('refuses an amount that is not a positive whole number of minor units', () => {
    expect(reasonOf(() => splitExactly(0, [{ member: 'a', amountMinor: 0 }]))).toBe('amount')
    expect(reasonOf(() => splitExactly(10.5, [{ member: 'a', amountMinor: 10.5 }]))).toBe('amount')
  })
})

describe('splitByBasisPoints', () => {
  const of = (amountMinor: number, points: { [member: string]: number }, turn?: number): number[] =>
    amounts(
      splitByBasisPoints(
        amountMinor,
        Object.entries(points).map(([member, basisPoints]) => ({ member, basisPoints })),
        turn,
      ),
    )

  it('takes percentages as basis points', () => {
    expect(of(1000, { a: 5000, b: 2500, c: 2500 })).toEqual([500, 250, 250])
    expect(splitByBasisPoints(1000, [{ member: 'a', basisPoints: 10_000 }]).kind).toBe('percent')
  })

  it('gives each leftover unit to whoever was rounded down the most', () => {
    // 33.33% of 100 is 33.33; 66.67% is 66.67.
    expect(of(100, { a: 3333, b: 6667 })).toEqual([33, 67])
    // 0.5, 0.25, 0.25 of one unit.
    expect(of(1, { a: 2500, b: 5000, c: 2500 })).toEqual([0, 1, 0])
  })

  it('breaks a tie in rounding by member id', () => {
    expect(of(1, { b: 5000, a: 5000 })).toEqual([1, 0])
    expect(of(2, { c: 5000, b: 2500, a: 2500 })).toEqual([1, 0, 1])
  })

  it('breaks a tie starting from the member the rotation names', () => {
    expect(of(1, { a: 5000, b: 5000 }, 1)).toEqual([0, 1])
    expect(of(2, { a: 2500, b: 2500, c: 5000 }, 1)).toEqual([0, 1, 1])
    expect(of(2, { a: 2500, b: 2500, c: 5000 }, 2)).toEqual([1, 0, 1])
  })

  it('does not let the rotation outrank a larger fraction', () => {
    expect(of(100, { a: 6667, b: 3333 }, 1)).toEqual([67, 33])
    expect(of(1, { a: 0, b: 3333, c: 6667 }, 0)).toEqual([0, 0, 1])
  })

  it('refuses a rotation that is not a whole number', () => {
    expect(reasonOf(() => of(1000, { a: 5000, b: 5000 }, 0.5))).toBe('rotation')
    expect(reasonOf(() => of(1000, { a: 5000, b: 5000 }, Number.NaN))).toBe('rotation')
  })

  it('never charges someone at zero percent', () => {
    expect(of(1, { a: 0, b: 3333, c: 6667 })).toEqual([0, 0, 1])
    expect(of(101, { a: 0, b: 5000, c: 5000 })).toEqual([0, 51, 50])
  })

  it('is exact where amount times basis points is beyond a safe integer', () => {
    // MAX = 9007199254740991
    expect(of(MAX, { a: 5000, b: 5000 })).toEqual([4503599627370496, 4503599627370495])
    expect(of(MAX, { a: 1, b: 9999 })).toEqual([900719925474, 9006298534815517])
  })

  it('refuses basis points that do not sum to 10 000', () => {
    expect(reasonOf(() => of(1000, { a: 5000, b: 4999 }))).toBe('basis-points')
    expect(reasonOf(() => of(1000, { a: 5000, b: 5001 }))).toBe('basis-points')
  })

  it('refuses basis points that are negative or not whole', () => {
    expect(reasonOf(() => of(1000, { a: -1, b: 10_001 }))).toBe('basis-points')
    expect(reasonOf(() => of(1000, { a: 3333.5, b: 6666.5 }))).toBe('basis-points')
    expect(reasonOf(() => of(1000, { a: Number.NaN, b: 5000 }))).toBe('basis-points')
  })

  it('refuses nobody, the same member twice, and a bad amount', () => {
    expect(reasonOf(() => of(1000, {}))).toBe('members')
    expect(
      reasonOf(() =>
        splitByBasisPoints(1000, [
          { member: 'a', basisPoints: 5000 },
          { member: 'a', basisPoints: 5000 },
        ]),
      ),
    ).toBe('members')
    expect(reasonOf(() => of(0, { a: 10_000 }))).toBe('amount')
    expect(reasonOf(() => of(10.5, { a: 10_000 }))).toBe('amount')
  })
})

describe('isSplitOf', () => {
  const shares: Share[] = [
    { member: 'a', amountMinor: 600 },
    { member: 'b', amountMinor: 400 },
  ]

  it('holds when shares sum to the amount', () => {
    expect(isSplitOf(1000, shares)).toBe(true)
  })

  it('fails when they do not, or the amount is not money', () => {
    expect(isSplitOf(999, shares)).toBe(false)
    expect(isSplitOf(1001, shares)).toBe(false)
    expect(isSplitOf(0, [{ member: 'a', amountMinor: 0 }])).toBe(false)
    expect(isSplitOf(10.5, [{ member: 'a', amountMinor: 10.5 }])).toBe(false)
  })

  it('fails for nobody, a repeated member, an empty id, or a share that is not a whole non-negative number', () => {
    expect(isSplitOf(1000, [])).toBe(false)
    expect(
      isSplitOf(1000, [
        { member: 'a', amountMinor: 600 },
        { member: 'a', amountMinor: 400 },
      ]),
    ).toBe(false)
    expect(
      isSplitOf(1000, [
        { member: 'a', amountMinor: 300 },
        { member: 'b', amountMinor: 400 },
        { member: 'a', amountMinor: 300 },
      ]),
    ).toBe(false)
    expect(isSplitOf(1000, [{ member: '', amountMinor: 1000 }])).toBe(false)
    expect(
      isSplitOf(1000, [
        { member: 'a', amountMinor: 1001 },
        { member: 'b', amountMinor: -1 },
      ]),
    ).toBe(false)
    expect(
      isSplitOf(1000, [
        { member: 'a', amountMinor: 999.5 },
        { member: 'b', amountMinor: 0.5 },
      ]),
    ).toBe(false)
  })

  it('does not require an order', () => {
    expect(isSplitOf(1000, reversed(shares))).toBe(true)
  })
})

// ---------- properties ----------

describe('any split', () => {
  it('has shares that sum exactly to the amount (I6)', () => {
    fc.assert(
      fc.property(anySplit, ({ amountMinor, build }) => {
        const split = build(asGiven)
        expect(total(split.shares)).toBe(BigInt(amountMinor))
        expect(isSplitOf(amountMinor, split.shares)).toBe(true)
      }),
      RUNS,
    )
  })

  it('has only whole, non-negative shares, one per member (I7)', () => {
    fc.assert(
      fc.property(anySplit, ({ build, people }) => {
        const { shares } = build(asGiven)
        expect(shares).toHaveLength(people)
        for (const share of shares) {
          expect(Number.isSafeInteger(share.amountMinor)).toBe(true)
          expect(share.amountMinor).toBeGreaterThanOrEqual(0)
        }
      }),
      RUNS,
    )
  })

  it('does not depend on the order it was given, and comes out ordered by member id', () => {
    fc.assert(
      fc.property(anySplit, ({ build }) => {
        const split = build(asGiven)
        expect(build(reversed)).toEqual(split)
        const ids = split.shares.map((share) => share.member)
        expect(ids).toEqual([...ids].sort(compareText))
      }),
      RUNS,
    )
  })

  it('stops summing when one unit moves', () => {
    fc.assert(
      fc.property(anySplit, fc.boolean(), ({ amountMinor, build }, up) => {
        const [first, ...rest] = build(asGiven).shares
        if (first === undefined) throw new Error('unreachable')
        const moved = first.amountMinor + (up ? 1 : -1)
        expect(isSplitOf(amountMinor, [{ ...first, amountMinor: moved }, ...rest])).toBe(false)
      }),
      RUNS,
    )
  })
})

describe('an equal split', () => {
  it('differs by at most one unit, the larger shares going to those first in the rotation', () => {
    fc.assert(
      fc.property(amount, members, rotation, (amountMinor, ids, turn) => {
        const given = amounts(splitEqually(amountMinor, ids, turn))
        const low = BigInt(amountMinor) / BigInt(ids.length)
        const extra = Number(BigInt(amountMinor) % BigInt(ids.length))
        expect(given).toEqual(ids.map((_, i) => Number(low) + (turnOf(i, ids.length, turn) < extra ? 1 : 0)))
      }),
      RUNS,
    )
  })

  it('with the default rotation gives the larger shares to the lowest member ids', () => {
    fc.assert(
      fc.property(amount, members, (amountMinor, ids) => {
        const given = amounts(splitEqually(amountMinor, ids))
        expect(given).toEqual(amounts(splitEqually(amountMinor, ids, 0)))
        expect(given).toEqual([...given].sort((a, b) => b - a))
      }),
      RUNS,
    )
  })

  it('over n consecutive rotations gives a remainder of one to each member exactly once', () => {
    const manyMembers = members.filter((ids) => ids.length >= 2)
    fc.assert(
      fc.property(manyMembers, fc.integer({ min: 0, max: 1_000_000 }), fc.oneof(rotation, fc.integer({ min: MAX - 4, max: MAX - 3 })), (ids, each, start) => {
        const n = ids.length
        const first = Math.min(start, MAX - n)
        const sorted = [...ids].sort(compareText)
        const lucky = sorted.map((_, i) => {
          const split = splitEqually(each * n + 1, ids, first + i)
          const extra = split.shares.filter((share) => share.amountMinor === each + 1)
          expect(extra).toHaveLength(1)
          expect(split.shares.filter((share) => share.amountMinor === each)).toHaveLength(n - 1)
          return extra[0]?.member
        })
        expect([...lucky].sort()).toEqual([...sorted].sort())
      }),
      RUNS,
    )
  })
})

describe('a percentage split', () => {
  it('gives each member their exact share rounded down or up, never further', () => {
    fc.assert(
      fc.property(amount, parts, rotation, (amountMinor, ps, turn) => {
        const split = splitByBasisPoints(amountMinor, ps, turn)
        for (const share of split.shares) {
          const points = ps.find((part) => part.member === share.member)?.basisPoints ?? -1
          const exact = BigInt(amountMinor) * BigInt(points)
          const floor = exact / 10_000n
          const given = BigInt(share.amountMinor)
          if (exact % 10_000n === 0n) expect(given).toBe(floor)
          else expect([floor, floor + 1n]).toContain(given)
        }
      }),
      RUNS,
    )
  })

  it('rounds up exactly the largest fractions, ties to whoever is first in the rotation', () => {
    fc.assert(
      fc.property(amount, parts, rotation, (amountMinor, ps, turn) => {
        const split = splitByBasisPoints(amountMinor, ps, turn)
        const rows = split.shares.map((share, i) => {
          const points = ps.find((part) => part.member === share.member)?.basisPoints ?? -1
          const exact = BigInt(amountMinor) * BigInt(points)
          return { turn: turnOf(i, ps.length, turn), fraction: exact % 10_000n, up: BigInt(share.amountMinor) - exact / 10_000n }
        })
        const ranked = [...rows].sort((a, b) => (a.fraction > b.fraction ? -1 : a.fraction < b.fraction ? 1 : a.turn - b.turn))
        const ups = rows.filter((row) => row.up === 1n).length
        expect(ranked.map((row) => row.up)).toEqual(ranked.map((_, i) => (i < ups ? 1n : 0n)))
      }),
      RUNS,
    )
  })
})

// A property is only as good as what it was fed: count it.
describe('the generators', () => {
  const cases = fc.sample(anySplit, { numRuns: 1000, seed: 42 })
  const share = (hit: (c: Case) => boolean): number => cases.filter(hit).length / cases.length

  it('produce every kind of split, several people, and amounts that do not divide', () => {
    for (const kind of ['equal', 'exact', 'percent'] as const) expect(share((c) => c.kind === kind)).toBeGreaterThan(0.25)
    expect(share((c) => c.people >= 3)).toBeGreaterThan(0.5)
    expect(share((c) => c.kind === 'equal' && c.amountMinor % c.people !== 0)).toBeGreaterThan(0.1)
    expect(share((c) => c.amountMinor > NAIVE_LIMIT)).toBeGreaterThan(0.2)
    expect(share((c) => c.amountMinor <= 100)).toBeGreaterThan(0.2)
    expect(share((c) => c.kind !== 'exact' && c.rotation % c.people !== 0)).toBeGreaterThan(0.2)
    expect(share((c) => c.rotation < 0)).toBeGreaterThan(0.1)
  })

  it('produce percentage splits with leftovers, ties and zeros', () => {
    const drawn = fc.sample(fc.tuple(amount, parts), { numRuns: 1000, seed: 42 })
    const rate = (hit: (amountMinor: number, ps: Part[]) => boolean): number => drawn.filter(([a, ps]) => hit(a, ps)).length / drawn.length
    const fractions = (a: number, ps: Part[]): bigint[] => ps.map((part) => (BigInt(a) * BigInt(part.basisPoints)) % 10_000n)
    expect(rate((a, ps) => fractions(a, ps).some((f) => f !== 0n))).toBeGreaterThan(0.4)
    expect(rate((a, ps) => new Set(fractions(a, ps).filter((f) => f !== 0n)).size < fractions(a, ps).filter((f) => f !== 0n).length)).toBeGreaterThan(0.05)
    expect(rate((_, ps) => ps.some((part) => part.basisPoints === 0))).toBeGreaterThan(0.05)
  })
})

// ---------- payers ----------

const payersArb = (amountMinor: number) =>
  members.chain((ids) => {
    const who = ids.slice(0, 4)
    return fc.array(fc.oneof(fc.nat({ max: 1_000_000 }), fc.maxSafeNat()), { minLength: who.length - 1, maxLength: who.length - 1 }).map((cuts) => {
      // Distinct cut points in 1..amount-1 give every payer at least one unit.
      const points = [...new Set(cuts.map((c) => 1 + (c % Math.max(1, amountMinor - 1))))].filter((p) => p < amountMinor).sort((a, b) => a - b)
      const bounds = [0, ...points, amountMinor]
      return bounds.slice(1).map((end, i) => ({ member: who[i] ?? 'x', amountMinor: end - (bounds[i] ?? 0) }))
    })
  })

const shared = anySplit.chain((c) => fc.tuple(fc.constant(c.amountMinor), fc.constant(c.build(asGiven)), payersArb(c.amountMinor)))

describe('payers', () => {
  it('are refused when there are none, a member twice, an amount below one, or a sum that is not the amount', () => {
    expect(reasonOf(() => payersOf(100, []))).toBe('members')
    expect(reasonOf(() => payersOf(100, [{ member: 'maya', amountMinor: 50 }, { member: 'maya', amountMinor: 50 }]))).toBe('members')
    expect(reasonOf(() => payersOf(100, [{ member: 'maya', amountMinor: 100 }, { member: 'sam', amountMinor: 0 }]))).toBe('payers')
    expect(reasonOf(() => payersOf(100, [{ member: 'maya', amountMinor: 60.5 }, { member: 'sam', amountMinor: 39.5 }]))).toBe('payers')
    expect(reasonOf(() => payersOf(100, [{ member: 'maya', amountMinor: 60 }, { member: 'sam', amountMinor: 39 }]))).toBe('sum')
    expect(reasonOf(() => payersOf(100, [{ member: 'maya', amountMinor: 60 }, { member: 'sam', amountMinor: 41 }]))).toBe('sum')
    expect(reasonOf(() => payersOf(0, [{ member: 'maya', amountMinor: 0 }]))).toBe('amount')
  })

  it('come back in member order, and the fold check agrees with the constructor', () => {
    expect(payersOf(100, [{ member: 'sam', amountMinor: 40 }, { member: 'maya', amountMinor: 60 }])).toEqual([
      { member: 'maya', amountMinor: 60 },
      { member: 'sam', amountMinor: 40 },
    ])
    expect(isPaidBy(100, [{ member: 'sam', amountMinor: 40 }, { member: 'maya', amountMinor: 60 }])).toBe(true)
    expect(isPaidBy(100, [{ member: 'sam', amountMinor: 40 }, { member: 'maya', amountMinor: 59 }])).toBe(false)
    expect(isPaidBy(100, [{ member: 'sam', amountMinor: 0 }, { member: 'maya', amountMinor: 100 }])).toBe(false)
    expect(isPaidBy(100, [])).toBe(false)
  })
})

describe('dividing shares across payers', () => {
  const sumBy = (rows: readonly Owed[], pick: (r: Owed) => string): Map<string, number> => {
    const m = new Map<string, number>()
    for (const r of rows) m.set(pick(r), (m.get(pick(r)) ?? 0) + r.amountMinor)
    return m
  }

  it('with one payer, each sharer owes that payer their whole share', () => {
    const shares = splitEqually(9000, ['maya', 'sam', 'theo']).shares
    expect(divideShares(shares, [{ member: 'maya', amountMinor: 9000 }])).toEqual([
      { from: 'maya', to: 'maya', amountMinor: 3000 },
      { from: 'sam', to: 'maya', amountMinor: 3000 },
      { from: 'theo', to: 'maya', amountMinor: 3000 },
    ])
  })

  it('divides in proportion to what each paid when it divides exactly', () => {
    const shares = splitEqually(9000, ['maya', 'sam', 'theo']).shares
    const rows = divideShares(shares, payersOf(9000, [{ member: 'maya', amountMinor: 6000 }, { member: 'sam', amountMinor: 3000 }]))
    expect(rows).toEqual([
      { from: 'maya', to: 'maya', amountMinor: 2000 },
      { from: 'maya', to: 'sam', amountMinor: 1000 },
      { from: 'sam', to: 'maya', amountMinor: 2000 },
      { from: 'sam', to: 'sam', amountMinor: 1000 },
      { from: 'theo', to: 'maya', amountMinor: 2000 },
      { from: 'theo', to: 'sam', amountMinor: 1000 },
    ])
  })

  // 0.03, X paid 0.01 and Y 0.02, X, Y and Z owe 0.01 each. Dividing each share on its own
  // would send every unit to Y, and X would owe Y though X is square.
  it('keeps what each payer receives equal to what they paid when shares do not divide', () => {
    const shares = splitEqually(3, ['x', 'y', 'z']).shares
    const rows = divideShares(shares, payersOf(3, [{ member: 'x', amountMinor: 1 }, { member: 'y', amountMinor: 2 }]))
    expect(rows).toEqual([
      { from: 'x', to: 'y', amountMinor: 1 },
      { from: 'y', to: 'x', amountMinor: 1 },
      { from: 'z', to: 'y', amountMinor: 1 },
    ])
  })

  it('breaks a tie between payers by member id', () => {
    const rows = divideShares([{ member: 'sam', amountMinor: 1 }, { member: 'theo', amountMinor: 1 }], payersOf(2, [{ member: 'nkem', amountMinor: 1 }, { member: 'maya', amountMinor: 1 }]))
    expect(rows).toEqual([
      { from: 'sam', to: 'maya', amountMinor: 1 },
      { from: 'theo', to: 'nkem', amountMinor: 1 },
    ])
  })

  it('gives each sharer exactly their share and each payer exactly what they paid, whole units only', () => {
    const counts = { runs: 0, severalPayers: 0, uneven: 0 }
    fc.assert(
      fc.property(
        shared,
        ([a, split, payers]) => {
          const rows = divideShares(split.shares, payers)
          counts.runs += 1
          if (payers.length > 1) counts.severalPayers += 1
          if (payers.length > 1 && split.shares.some((s) => payers.some((p) => (BigInt(s.amountMinor) * BigInt(p.amountMinor)) % BigInt(a) !== 0n))) counts.uneven += 1
          expect(rows.every((r) => Number.isSafeInteger(r.amountMinor) && r.amountMinor > 0)).toBe(true)
          const bySharer = sumBy(rows, (r) => r.from)
          for (const s of split.shares) expect(bySharer.get(s.member) ?? 0).toBe(s.amountMinor)
          const byPayer = sumBy(rows, (r) => r.to)
          for (const p of payers) expect(byPayer.get(p.member) ?? 0).toBe(p.amountMinor)
        },
      ),
      RUNS,
    )
    expect(counts.severalPayers / counts.runs).toBeGreaterThan(0.5)
    expect(counts.uneven / counts.runs).toBeGreaterThan(0.3)
  })

  // Measured worst: 1.95 units with up to 8 sharers, 2.6 with 24 (ADR-0016, amendment 2026-11-23).
  it('stays within three units of strict proportion for every sharer and payer', () => {
    fc.assert(
      fc.property(
        shared.filter(([a]) => a <= 1_000_000),
        ([a, split, payers]) => {
          for (const r of divideShares(split.shares, payers)) {
            const s = split.shares.find((x) => x.member === r.from)?.amountMinor ?? 0
            const p = payers.find((x) => x.member === r.to)?.amountMinor ?? 0
            const exact = BigInt(s) * BigInt(p)
            const diff = BigInt(r.amountMinor) * BigInt(a) - exact
            expect(diff < 0n ? -diff : diff).toBeLessThan(3n * BigInt(a))
          }
        },
      ),
      RUNS,
    )
  })

  it('does not depend on the order shares or payers are given', () => {
    fc.assert(
      fc.property(
        shared,
        ([, split, payers]) => {
          expect(divideShares([...split.shares].reverse(), [...payers].reverse())).toEqual(divideShares(split.shares, payers))
        },
      ),
      RUNS,
    )
  })
})

// ---------- conversion (ADR-0006) ----------

const big = (x: number): bigint => BigInt(x)

// The nearest whole number to a * n / d, ties to even, found by comparing distances
// rather than by the quotient and remainder `convert` uses.
const nearest = (a: number, { numerator, denominator }: Ratio): bigint => {
  const exact = big(a) * big(numerator)
  const d = big(denominator)
  const low = exact / d
  const below = exact - low * d
  const above = (low + 1n) * d - exact
  if (below < above) return low
  if (above < below) return low + 1n
  return low % 2n === 0n ? low : low + 1n
}

const ratio: fc.Arbitrary<Ratio> = fc.oneof(
  fc.record({ numerator: fc.integer({ min: 1, max: 1000 }), denominator: fc.integer({ min: 1, max: 1000 }) }),
  fc.record({ numerator: fc.integer({ min: 1, max: 2_000_000 }), denominator: fc.constantFrom(1, 2, 4, 10, 100, 10_000, 1_000_000) }),
  fc.record({ numerator: fc.integer({ min: 1, max: MAX }), denominator: fc.integer({ min: 1, max: MAX }) }),
  // Exact halves, so ties to even are exercised.
  fc.record({ numerator: fc.integer({ min: 1, max: 1000 }).map((n) => 2 * n - 1), denominator: fc.constant(2) }),
)

describe('convert', () => {
  it('rounds half to even', () => {
    expect([1, 3, 5, 7, 9].map((a) => convert(a, { numerator: 1, denominator: 2 }))).toEqual([0, 2, 2, 4, 4])
    expect(convert(1, { numerator: 1, denominator: 3 })).toBe(0)
    expect(convert(2, { numerator: 1, denominator: 3 })).toBe(1)
    expect(convert(4550, { numerator: 5327, denominator: 5000 })).toBe(4848)
    expect(convert(250, { numerator: 3, denominator: 100 })).toBe(8)
    expect(convert(150, { numerator: 3, denominator: 100 })).toBe(4)
  })

  it('stays exact where amount times numerator passes 2^53', () => {
    expect(convert(MAX, { numerator: 1, denominator: 1 })).toBe(MAX)
    expect(convert(MAX, { numerator: MAX, denominator: MAX })).toBe(MAX)
    expect(convert(MAX - 1, { numerator: 3, denominator: 6 })).toBe((MAX - 1) / 2)
    expect(convert(MAX, { numerator: MAX - 1, denominator: MAX })).toBe(MAX - 1)
  })

  it('gives undefined when the result is not a safe integer', () => {
    expect(convert(MAX, { numerator: 2, denominator: 1 })).toBeUndefined()
    expect(convert(MAX, { numerator: MAX, denominator: MAX - 1 })).toBeUndefined()
  })

  it('gives undefined for a rate that is not two positive safe integers, or an amount that is not whole', () => {
    for (const [numerator, denominator] of [
      [0, 1],
      [1, 0],
      [-1, 1],
      [1, -1],
      [1.5, 1],
      [1, 2.5],
      [MAX + 1, 1],
      [Number.NaN, 1],
      [1, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(convert(100, { numerator, denominator })).toBeUndefined()
    }
    expect(convert(-1, { numerator: 1, denominator: 1 })).toBeUndefined()
    expect(convert(1.5, { numerator: 1, denominator: 1 })).toBeUndefined()
    expect(convert(0, { numerator: 3, denominator: 2 })).toBe(0)
  })

  it('is the nearest whole number, ties to even', () => {
    fc.assert(
      fc.property(amount, ratio, (a, r) => {
        const want = nearest(a, r)
        expect(convert(a, r)).toBe(want <= big(MAX) ? Number(want) : undefined)
      }),
      RUNS,
    )
  })
})

describe('scale', () => {
  it('converts each share and gives the units left over to the largest fractions', () => {
    // 1000 -> 333: exact 99.9, 133.2, 99.9 -> 99, 133, 99 and one left over; a tie.
    const shares = [
      { member: 'b', amountMinor: 300 },
      { member: 'a', amountMinor: 400 },
      { member: 'c', amountMinor: 300 },
    ]
    expect(scale(shares, 1000, 333)).toEqual([
      { member: 'a', amountMinor: 133 },
      { member: 'b', amountMinor: 100 },
      { member: 'c', amountMinor: 100 },
    ])
    expect(scale([{ member: 'a', amountMinor: 7 }], 7, 0)).toEqual([{ member: 'a', amountMinor: 0 }])
    expect(scale([{ member: 'a', amountMinor: 0 }, { member: 'b', amountMinor: 5 }], 5, 9)).toEqual([
      { member: 'a', amountMinor: 0 },
      { member: 'b', amountMinor: 9 },
    ])
  })

  it('breaks a tie counting from the member at index rotation mod n, as splits do', () => {
    const shares = splitEqually(300, ['c', 'a', 'b']).shares
    const extra = (rotation: number) => scale(shares, 300, 100, rotation).find((row) => row.amountMinor === 34)?.member
    expect([0, 1, 2, 3, -1].map(extra)).toEqual(['a', 'b', 'c', 'a', 'c'])
    expect(reasonOf(() => scale(shares, 300, 100, 1.5))).toBe('rotation')
  })

  it('never lets the rotation outrank a larger fraction', () => {
    // 334, 333, 333 to 100: fractions .334, .333, .333; the extra unit goes to a whatever the rotation.
    const shares = splitEqually(1000, ['a', 'b', 'c']).shares
    for (const rotation of [0, 1, 2]) expect(scale(shares, 1000, 334, rotation)).toEqual(scale(shares, 1000, 334, 0))
  })

  it('refuses rows that do not sum to the amount they convert from', () => {
    expect(reasonOf(() => scale([{ member: 'a', amountMinor: 4 }], 5, 9))).toBe('sum')
    expect(reasonOf(() => scale([], 0, 0))).toBe('sum')
    expect(reasonOf(() => scale([{ member: 'a', amountMinor: 5 }], 5, -1))).toBe('amount')
  })

  const scaled = amount.chain((from) => fc.tuple(fc.constant(from), exactShares(from), fc.oneof(amount, fc.integer({ min: 0, max: 3 }))))

  it('sums exactly to the converted amount, each row within one unit of strict proportion', () => {
    fc.assert(
      fc.property(scaled, ([from, shares, to]) => {
        const out = scale(shares, from, to)
        expect(total(out)).toBe(big(to))
        for (const row of out) {
          const s = shares.find((x) => x.member === row.member)?.amountMinor ?? -1
          const floor = (big(s) * big(to)) / big(from)
          expect(big(row.amountMinor) - floor).toBeGreaterThanOrEqual(0n)
          expect(big(row.amountMinor) - floor).toBeLessThanOrEqual(1n)
        }
      }),
      RUNS,
    )
  })

  it('converted shares sum exactly to the converted amount', () => {
    fc.assert(
      fc.property(anySplit, ratio, ({ amountMinor, build }, r) => {
        const to = convert(amountMinor, r)
        fc.pre(to !== undefined)
        expect(total(scale(build(asGiven).shares, amountMinor, to ?? 0))).toBe(big(to ?? 0))
      }),
      RUNS,
    )
  })

  it('does not depend on the order rows are given', () => {
    fc.assert(
      fc.property(scaled, ([from, shares, to]) => {
        expect(scale(reversed(shares), from, to)).toEqual(scale(shares, from, to))
      }),
      RUNS,
    )
  })
})

describe('minorRate', () => {
  it('turns a rate between major units into one between minor units, in lowest terms', () => {
    // 1 CHF = 1.0654 EUR
    expect(minorRate({ numerator: 10_654, denominator: 10_000 }, 2, 2)).toEqual({ numerator: 5327, denominator: 5000 })
    // 1 JPY = 0.0061 EUR: one yen is 0.61 cents.
    expect(minorRate({ numerator: 61, denominator: 10_000 }, 0, 2)).toEqual({ numerator: 61, denominator: 100 })
    // 1 KWD = 2.9 EUR: one fils is 0.29 cents.
    expect(minorRate({ numerator: 29, denominator: 10 }, 3, 2)).toEqual({ numerator: 29, denominator: 100 })
    // 1 EUR = 163.9 JPY: one cent is 1.639 yen.
    expect(minorRate({ numerator: 1639, denominator: 10 }, 2, 0)).toEqual({ numerator: 1639, denominator: 1000 })
    expect(minorRate({ numerator: 6, denominator: 4 }, 4, 4)).toEqual({ numerator: 3, denominator: 2 })
  })

  it('refuses a rate or exponent it cannot represent', () => {
    expect(reasonOf(() => minorRate({ numerator: 0, denominator: 1 }, 2, 2))).toBe('rate')
    expect(reasonOf(() => minorRate({ numerator: 1, denominator: 0 }, 2, 2))).toBe('rate')
    expect(reasonOf(() => minorRate({ numerator: 1.5, denominator: 1 }, 2, 2))).toBe('rate')
    expect(reasonOf(() => minorRate({ numerator: 1, denominator: 1 }, -1, 2))).toBe('rate')
    expect(reasonOf(() => minorRate({ numerator: 1, denominator: 1 }, 2, 1.5))).toBe('rate')
    expect(reasonOf(() => minorRate({ numerator: MAX, denominator: 1 }, 0, 4))).toBe('rate')
    expect(reasonOf(() => minorRate({ numerator: 1, denominator: MAX }, 4, 0))).toBe('rate')
  })

  it('converts a minor amount as the major rate would, to the nearest minor unit', () => {
    const exponent = fc.constantFrom(0, 2, 3, 4)
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000_000 }), ratio.filter((r) => r.numerator <= 1e9 && r.denominator <= 1e9), exponent, exponent, (a, r, from, to) => {
        const m = minorRate(r, from, to)
        // a minor units of `from` is a / 10^from major units, worth a * n / d / 10^from of `to`, which is a * n * 10^to / (d * 10^from) minor units.
        const want = nearest(a, { numerator: Number(big(r.numerator) * 10n ** big(to)), denominator: Number(big(r.denominator) * 10n ** big(from)) })
        expect(convert(a, m)).toBe(want <= big(MAX) ? Number(want) : undefined)
      }),
      RUNS,
    )
  })
})

describe('majorRate: a stored rate back into the one a person reads', () => {
  it('undoes minorRate, in lowest terms', () => {
    expect(majorRate({ numerator: 5327, denominator: 5000 }, 2, 2)).toEqual({ numerator: 5327, denominator: 5000 })
    expect(majorRate({ numerator: 61, denominator: 100 }, 0, 2)).toEqual({ numerator: 61, denominator: 10_000 })
    expect(majorRate({ numerator: 29, denominator: 100 }, 3, 2)).toEqual({ numerator: 29, denominator: 10 })
    expect(majorRate({ numerator: 1639, denominator: 1000 }, 2, 0)).toEqual({ numerator: 1639, denominator: 10 })
  })

  it('is the inverse of minorRate for any rate and exponents', () => {
    const exponent = fc.constantFrom(0, 2, 3, 4)
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1e6 }), fc.integer({ min: 1, max: 1e6 }), exponent, exponent, (numerator, denominator, from, to) => {
        const g = (a: number, b: number): number => (b === 0 ? a : g(b, a % b))
        const k = g(numerator, denominator)
        expect(majorRate(minorRate({ numerator, denominator }, from, to), from, to)).toEqual({ numerator: numerator / k, denominator: denominator / k })
      }),
    )
  })

  it('refuses what minorRate refuses', () => {
    expect(reasonOf(() => majorRate({ numerator: 0, denominator: 1 }, 2, 2))).toBe('rate')
    expect(reasonOf(() => majorRate({ numerator: 1, denominator: 1 }, 2, -1))).toBe('rate')
    expect(reasonOf(() => majorRate({ numerator: MAX, denominator: 1 }, 4, 0))).toBe('rate')
  })
})

describe('decimals and ratios, exactly: a rate typed or fetched, and a rate shown', () => {
  it('reads a decimal as an exact ratio in lowest terms; refuses anything else', () => {
    expect(ratioOf('1.0654')).toEqual({ numerator: 5327, denominator: 5000 })
    expect(ratioOf('1650')).toEqual({ numerator: 1650, denominator: 1 })
    expect(ratioOf('0.0061')).toEqual({ numerator: 61, denominator: 10_000 })
    expect(ratioOf(' 1,650.5 ')).toEqual({ numerator: 3301, denominator: 2 })
    expect(ratioOf('.5')).toEqual({ numerator: 1, denominator: 2 })
    expect(ratioOf('1.2e-7')).toEqual({ numerator: 3, denominator: 25_000_000 })
    for (const bad of ['', '0', '0.000', '-1', 'abc', '1.2.3', '1e400', 'Infinity', '1.5x']) expect([bad, ratioOf(bad)]).toEqual([bad, undefined])
  })

  it('writes a ratio as a decimal to six significant digits, rounded half-even, trailing zeros dropped, integer digits kept', () => {
    expect(decimalOf({ numerator: 2_469_135, denominator: 2 })).toBe('1234568')
    expect(decimalOf({ numerator: 553, denominator: 1_000_000 })).toBe('0.000553')
    expect(decimalOf({ numerator: 5327, denominator: 5000 })).toBe('1.0654')
    expect(decimalOf({ numerator: 1650, denominator: 1 })).toBe('1650')
    expect(decimalOf({ numerator: 1, denominator: 3 })).toBe('0.333333')
    expect(decimalOf({ numerator: 2, denominator: 3 })).toBe('0.666667')
    expect(decimalOf({ numerator: 1, denominator: 3 }, 2)).toBe('0.33')
    expect(decimalOf({ numerator: 3, denominator: 25_000_000 })).toBe('0.00000012')
    expect(decimalOf({ numerator: 1, denominator: 8 }, 2)).toBe('0.12')
    expect(decimalOf({ numerator: 3, denominator: 8 }, 2)).toBe('0.38')
  })

  it('round-trips any decimal of up to six significant digits, wherever its point', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 999_999 }), fc.integer({ min: 0, max: 12 }), (units, places) => {
        const digits = String(units).padStart(places + 1, '0')
        const text = places === 0 ? digits : `${digits.slice(0, -places)}.${digits.slice(-places)}`
        const r = ratioOf(text)
        expect(r === undefined ? undefined : ratioOf(decimalOf(r))).toEqual(r)
      }),
    )
  })
})
