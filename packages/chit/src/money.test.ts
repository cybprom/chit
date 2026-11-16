import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { compareText } from './clock.ts'
import type { Part, Share, Split } from './money.ts'
import { isSplitOf, MoneyError, splitByBasisPoints, splitEqually, splitExactly } from './money.ts'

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

type Case = { amountMinor: number; build: (order: <T>(xs: readonly T[]) => T[]) => Split; kind: Split['kind']; people: number }

const anySplit: fc.Arbitrary<Case> = amount.chain((amountMinor) =>
  fc.oneof(
    members.map((ids): Case => ({ amountMinor, kind: 'equal', people: ids.length, build: (order) => splitEqually(amountMinor, order(ids)) })),
    parts.map((ps): Case => ({ amountMinor, kind: 'percent', people: ps.length, build: (order) => splitByBasisPoints(amountMinor, order(ps)) })),
    exactShares(amountMinor).map((ss): Case => ({ amountMinor, kind: 'exact', people: ss.length, build: (order) => splitExactly(amountMinor, order(ss)) })),
  ),
)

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
  const of = (amountMinor: number, points: { [member: string]: number }): number[] =>
    amounts(
      splitByBasisPoints(
        amountMinor,
        Object.entries(points).map(([member, basisPoints]) => ({ member, basisPoints })),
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
  it('differs by at most one unit, the larger shares going to the lowest member ids', () => {
    fc.assert(
      fc.property(amount, members, (amountMinor, ids) => {
        const given = amounts(splitEqually(amountMinor, ids))
        const low = BigInt(amountMinor) / BigInt(ids.length)
        const extra = Number(BigInt(amountMinor) % BigInt(ids.length))
        expect(given).toEqual(ids.map((_, i) => Number(low) + (i < extra ? 1 : 0)))
      }),
      RUNS,
    )
  })
})

describe('a percentage split', () => {
  it('gives each member their exact share rounded down or up, never further', () => {
    fc.assert(
      fc.property(amount, parts, (amountMinor, ps) => {
        const split = splitByBasisPoints(amountMinor, ps)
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

  it('rounds up exactly the largest fractions, ties to the lowest member id', () => {
    fc.assert(
      fc.property(amount, parts, (amountMinor, ps) => {
        const split = splitByBasisPoints(amountMinor, ps)
        const rows = split.shares.map((share) => {
          const points = ps.find((part) => part.member === share.member)?.basisPoints ?? -1
          const exact = BigInt(amountMinor) * BigInt(points)
          return { member: share.member, fraction: exact % 10_000n, up: BigInt(share.amountMinor) - exact / 10_000n }
        })
        const ranked = [...rows].sort((a, b) => (a.fraction > b.fraction ? -1 : a.fraction < b.fraction ? 1 : compareText(a.member, b.member)))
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
