import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { seqOf } from '../clock.ts'
import { type Payer, type Rate, splitByBasisPoints, splitEqually, splitExactly, type Split } from '../money.ts'
import { type Body, forFold, type Record } from '../record.ts'
import { RecordSet } from '../set.ts'
import { type Balances, foldBalances, uncounted } from './balances.ts'
import { draftAdd, draftRemove, foldExpenses, type Money } from './expenses.ts'
import type { GroupView, MemberView } from './members.ts'

const MEMBERS: MemberView[] = ['maya', 'nkem', 'sam', 'theo'].map((id) => ({ id, name: id }))
const GROUP: GroupView = { name: 'Lisbon', currency: 'EUR' }

class Ledger {
  readonly set = new RecordSet()
  #n = 0

  write(body: Body): void {
    const deps = this.set.vector()
    const dot = { replica: 'r', seq: seqOf(deps, 'r') + 1 }
    const record: Record = { dot, deps, author: 'maya', wall: 0, body }
    expect(this.set.ingest(record)).toBe('added')
  }

  add(amountMinor: number, paidBy: string | readonly Payer[], split: Split, currency = 'EUR', rate?: Rate): string {
    this.#n += 1
    const id = `e${this.#n}`
    const payers = typeof paidBy === 'string' ? [{ member: paidBy, amountMinor }] : paidBy
    const money: Money = { amountMinor, currency, payers, split, ...(rate && { rate }) }
    this.write(draftAdd(id, { money, words: { description: id, date: '2026-11-20' } }))
    return id
  }

  remove(id: string): void {
    this.write(draftRemove(this.records(), id))
  }

  records() {
    return this.set.records().map(forFold)
  }

  balances(members = MEMBERS, group: GroupView | null = GROUP): Balances {
    return foldBalances(foldExpenses(this.records()), members, group)
  }
}

const netOf = (b: Balances, member: string): number | undefined => b.net.find((row) => row.member === member)?.amountMinor

describe('net balances', () => {
  it('credits the payer the amount and debits every sharer their share', () => {
    const l = new Ledger()
    l.add(9000, 'maya', splitEqually(9000, ['maya', 'sam', 'theo']))
    expect(l.balances().net).toEqual([
      { member: 'maya', amountMinor: 6000 },
      { member: 'nkem', amountMinor: 0 },
      { member: 'sam', amountMinor: -3000 },
      { member: 'theo', amountMinor: -3000 },
    ])
  })

  it('does not count a removed expense', () => {
    const l = new Ledger()
    const id = l.add(9000, 'maya', splitEqually(9000, ['maya', 'sam', 'theo']))
    l.remove(id)
    expect(l.balances().net.every((row) => row.amountMinor === 0)).toBe(true)
  })

  it('does not count an expense naming someone who is not a member', () => {
    const l = new Ledger()
    l.add(9000, 'stranger', splitEqually(9000, ['maya', 'sam']))
    l.add(9000, 'maya', splitEqually(9000, ['maya', 'stranger']))
    expect(l.balances().net.every((row) => row.amountMinor === 0)).toBe(true)
  })

  it('does not count an expense with a payer who is not a member, even beside one who is', () => {
    const l = new Ledger()
    const id = l.add(
      9000,
      [
        { member: 'maya', amountMinor: 4500 },
        { member: 'stranger', amountMinor: 4500 },
      ],
      splitEqually(9000, ['maya', 'sam']),
    )
    expect(l.balances().net.every((row) => row.amountMinor === 0)).toBe(true)
    const e = foldExpenses(l.records()).find((x) => x.id === id)
    expect(e && uncounted(e, new Set(MEMBERS.map((m) => m.id)), GROUP)).toBe('unknown-member')
  })

  it('credits each payer what they paid and debits every sharer their share', () => {
    const l = new Ledger()
    l.add(
      9000,
      [
        { member: 'maya', amountMinor: 6000 },
        { member: 'nkem', amountMinor: 3000 },
      ],
      splitEqually(9000, ['maya', 'sam', 'theo']),
    )
    expect(l.balances().net).toEqual([
      { member: 'maya', amountMinor: 3000 },
      { member: 'nkem', amountMinor: 3000 },
      { member: 'sam', amountMinor: -3000 },
      { member: 'theo', amountMinor: -3000 },
    ])
  })

  it('does not count an expense in another currency than the group', () => {
    const l = new Ledger()
    l.add(9000, 'maya', splitEqually(9000, ['maya', 'sam']), 'GBP')
    expect(l.balances().net.every((row) => row.amountMinor === 0)).toBe(true)
  })

  it('counts nothing without a group', () => {
    const l = new Ledger()
    l.add(9000, 'maya', splitEqually(9000, ['maya', 'sam']))
    expect(l.balances(MEMBERS, null).net.every((row) => row.amountMinor === 0)).toBe(true)
  })
})

describe('an expense in another currency (ADR-0006)', () => {
  const half: Rate = { to: 'EUR', numerator: 3, denominator: 2 }

  it('converts the amount half to even and the payers and shares to sum exactly to it', () => {
    const l = new Ledger()
    // 1001 at 3/2 is 1501.5, so 1502. Shares 334, 334, 333 are 501.17, 501.17, 499.67 at
    // that rate; the one unit left over goes to the largest fraction: 501, 501, 500.
    l.add(1001, 'sam', splitEqually(1001, ['maya', 'sam', 'theo']), 'CHF', half)
    const b = l.balances()
    expect(b.net).toEqual([
      { member: 'maya', amountMinor: -501 },
      { member: 'nkem', amountMinor: 0 },
      { member: 'sam', amountMinor: 1001 },
      { member: 'theo', amountMinor: -500 },
    ])
    expect(b.pairwise).toEqual([
      { from: 'maya', to: 'sam', amountMinor: 501 },
      { from: 'theo', to: 'sam', amountMinor: 500 },
    ])
  })

  it('converts several payers so each receives exactly their converted payment', () => {
    const l = new Ledger()
    // 999 at 1/3 is 333: Maya's 500 becomes 167 (166.67), Sam's 499 becomes 166 (166.33).
    l.add(
      999,
      [
        { member: 'maya', amountMinor: 500 },
        { member: 'sam', amountMinor: 499 },
      ],
      splitExactly(999, [{ member: 'theo', amountMinor: 999 }]),
      'JPY',
      { to: 'EUR', numerator: 1, denominator: 3 },
    )
    expect(l.balances().pairwise).toEqual([
      { from: 'theo', to: 'maya', amountMinor: 167 },
      { from: 'theo', to: 'sam', amountMinor: 166 },
    ])
  })

  it('is counted, unlike one with no rate or a rate to another currency', () => {
    const l = new Ledger()
    l.add(1000, 'maya', splitEqually(1000, ['maya', 'sam']), 'CHF', half)
    l.add(1000, 'maya', splitEqually(1000, ['maya', 'sam']), 'CHF')
    l.add(1000, 'maya', splitEqually(1000, ['maya', 'sam']), 'CHF', { to: 'GBP', numerator: 1, denominator: 1 })
    const known = new Set(MEMBERS.map((m) => m.id))
    expect(foldExpenses(l.records()).map((e) => uncounted(e, known, GROUP))).toEqual([undefined, 'foreign-currency', 'foreign-currency'])
    expect(netOf(l.balances(), 'sam')).toBe(-750)
  })

  it("counts money in the group's currency at face value, whatever rate it carries", () => {
    const l = new Ledger()
    l.add(1000, 'maya', splitEqually(1000, ['maya', 'sam']), 'EUR', { to: 'GBP', numerator: 7, denominator: 1 })
    expect(netOf(l.balances(), 'sam')).toBe(-500)
  })

  it('follows the group currency: a rate to the old one no longer counts, money in the new one does', () => {
    const l = new Ledger()
    l.add(1000, 'maya', splitEqually(1000, ['maya', 'sam']), 'CHF', half)
    const gbp = { name: 'Lisbon', currency: 'GBP' }
    expect(netOf(l.balances(MEMBERS, gbp), 'sam')).toBe(0)
    expect(netOf(l.balances(MEMBERS, { name: 'Lisbon', currency: 'CHF' }), 'sam')).toBe(-500)
  })

  it('does not count one whose converted amount is not a safe integer', () => {
    const l = new Ledger()
    const big = Number.MAX_SAFE_INTEGER
    l.add(big, 'maya', splitExactly(big, [{ member: 'sam', amountMinor: big }]), 'CHF', { to: 'EUR', numerator: 2, denominator: 1 })
    const [e] = foldExpenses(l.records())
    expect(e && uncounted(e, new Set(MEMBERS.map((m) => m.id)), GROUP)).toBe('foreign-currency')
    expect(netOf(l.balances(), 'sam')).toBe(0)
  })

  it('counts one worth less than half a unit as nothing', () => {
    const l = new Ledger()
    l.add(1, 'maya', splitEqually(1, ['sam']), 'JPY', { to: 'EUR', numerator: 1, denominator: 3 })
    const [e] = foldExpenses(l.records())
    expect(e && uncounted(e, new Set(MEMBERS.map((m) => m.id)), GROUP)).toBeUndefined()
    expect(l.balances()).toEqual({ net: MEMBERS.map((m) => ({ member: m.id, amountMinor: 0 })), pairwise: [], inFlight: [] })
  })
})

describe('conversion ties rotate by the version seq (ADR-0006)', () => {
  // What one expense debited each member: the change in net it made.
  const debits = (before: Balances, after: Balances): Map<string, number> =>
    new Map(after.net.map((row) => [row.member, (before.net.find((b) => b.member === row.member)?.amountMinor ?? 0) - row.amountMinor]))

  it('moves the extra converted unit over consecutive expenses with a tie', () => {
    const seen = { cases: 0 }
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 3 }),
        fc.integer({ min: 1, max: 5000 }),
        fc.integer({ min: 1, max: 999 }),
        fc.integer({ min: 2, max: 1000 }),
        fc.integer({ min: 2, max: 6 }),
        (n, k, numerator, denominator, count) => {
          // An equal split with no split tie, converted so the total does not divide by n.
          const among = ['maya', 'sam', 'theo'].slice(0, n)
          const amountMinor = n * k
          const rate: Rate = { to: 'EUR', numerator, denominator }
          const share = Number((BigInt(k) * BigInt(numerator)) % BigInt(denominator))
          fc.pre(share !== 0)
          const l = new Ledger()
          const extra: string[] = []
          for (let i = 0; i < count; i += 1) {
            const before = l.balances()
            l.add(amountMinor, 'nkem', splitEqually(amountMinor, among), 'CHF', rate)
            const d = debits(before, l.balances())
            const most = Math.max(...among.map((m) => d.get(m) ?? 0))
            const least = Math.min(...among.map((m) => d.get(m) ?? 0))
            if (most === least) return
            extra.push(among.filter((m) => d.get(m) === most).join(','))
          }
          seen.cases += 1
          for (let i = 1; i < extra.length; i += 1) expect(extra[i]).not.toBe(extra[i - 1])
        },
      ),
      { numRuns: 500, seed: 20261126 },
    )
    expect(seen.cases).toBeGreaterThan(200)
  })
})

describe('pairwise balances', () => {
  it('says who owes whom, netted in both directions', () => {
    const l = new Ledger()
    l.add(9000, 'maya', splitEqually(9000, ['maya', 'sam', 'theo']))
    l.add(2000, 'sam', splitExactly(2000, [{ member: 'maya', amountMinor: 2000 }]))
    expect(l.balances().pairwise).toEqual([
      { from: 'sam', to: 'maya', amountMinor: 1000 },
      { from: 'theo', to: 'maya', amountMinor: 3000 },
    ])
  })

  it('leaves out a pair that is square', () => {
    const l = new Ledger()
    l.add(2000, 'maya', splitExactly(2000, [{ member: 'sam', amountMinor: 2000 }]))
    l.add(2000, 'sam', splitExactly(2000, [{ member: 'maya', amountMinor: 2000 }]))
    expect(l.balances().pairwise).toEqual([])
  })

  it('divides each share across several payers in proportion to what they paid', () => {
    const l = new Ledger()
    l.add(
      9000,
      [
        { member: 'maya', amountMinor: 6000 },
        { member: 'nkem', amountMinor: 3000 },
      ],
      splitEqually(9000, ['maya', 'sam', 'theo']),
    )
    expect(l.balances().pairwise).toEqual([
      { from: 'maya', to: 'nkem', amountMinor: 1000 },
      { from: 'sam', to: 'maya', amountMinor: 2000 },
      { from: 'sam', to: 'nkem', amountMinor: 1000 },
      { from: 'theo', to: 'maya', amountMinor: 2000 },
      { from: 'theo', to: 'nkem', amountMinor: 1000 },
    ])
  })

  // 0.03, Maya paid 0.01 and Nkem 0.02, Maya, Nkem and Sam owe 0.01 each. Maya is square
  // by net, so no row may say she owes anyone.
  it('agrees with net balances when shares do not divide across payers', () => {
    const l = new Ledger()
    l.add(
      3,
      [
        { member: 'maya', amountMinor: 1 },
        { member: 'nkem', amountMinor: 2 },
      ],
      splitEqually(3, ['maya', 'nkem', 'sam']),
    )
    const b = l.balances()
    expect(netOf(b, 'maya')).toBe(0)
    expect(b.pairwise).toEqual([{ from: 'sam', to: 'nkem', amountMinor: 1 }])
  })

  it('lets you owe one person while being owed overall', () => {
    const l = new Ledger()
    l.add(3000, 'theo', splitExactly(3000, [{ member: 'maya', amountMinor: 3000 }]))
    l.add(9000, 'maya', splitEqually(9000, ['maya', 'sam', 'nkem']))
    const b = l.balances()
    expect(netOf(b, 'maya')).toBe(3000)
    expect(b.pairwise).toContainEqual({ from: 'maya', to: 'theo', amountMinor: 3000 })
  })
})

// ---------- properties ----------

// A stranger is rare: an expense naming one is not counted, so it moves nothing.
const member = fc.oneof({ weight: 12, arbitrary: fc.constantFrom(...MEMBERS.map((m) => m.id)) }, { weight: 1, arbitrary: fc.constant('stranger') })

const splitArb = (amountMinor: number) =>
  fc.oneof(
    fc
      .uniqueArray(member, { minLength: 1, maxLength: 5 })
      .chain((among) => fc.integer({ min: 0, max: 20 }).map((rotation) => splitEqually(amountMinor, among, rotation))),
    fc.uniqueArray(member, { minLength: 1, maxLength: 5 }).chain((among) =>
      fc.array(fc.nat({ max: 10_000 }), { minLength: among.length, maxLength: among.length }).map((weights) => {
        const total = weights.reduce((sum, w) => sum + w, 0)
        if (total === 0) return splitEqually(amountMinor, among)
        // Integer basis points summing to 10 000; the last part takes the remainder.
        const parts = among.map((m, i) => ({ member: m, basisPoints: Math.floor(((weights[i] ?? 0) * 10_000) / total) }))
        const used = parts.reduce((sum, p) => sum + p.basisPoints, 0)
        const last = parts[parts.length - 1]
        if (last) last.basisPoints += 10_000 - used
        return splitByBasisPoints(amountMinor, parts)
      }),
    ),
  )

// One payer as often as several; several payers cut the amount at distinct points.
const payersArb = (amountMinor: number): fc.Arbitrary<Payer[]> =>
  fc.oneof(
    member.map((m) => [{ member: m, amountMinor }]),
    fc.uniqueArray(member, { minLength: 2, maxLength: 4 }).chain((who) =>
      // Deduplicated, not unique: a tiny amount has fewer cut points than payers.
      fc.array(fc.integer({ min: 1, max: Math.max(1, amountMinor - 1) }), { minLength: who.length - 1, maxLength: who.length - 1 }).map((cuts) => {
        const bounds = [0, ...[...new Set(cuts)].filter((c) => c < amountMinor).sort((a, b) => a - b), amountMinor]
        return bounds.slice(1).map((end, i) => ({ member: who[i] ?? 'stranger', amountMinor: end - (bounds[i] ?? 0) }))
      }),
    ),
  )

// Mostly the group's currency; some converted at a rate to it; a few uncounted.
type Priced = [string, Rate | undefined]
const currencyArb: fc.Arbitrary<Priced> = fc.oneof(
  { weight: 8, arbitrary: fc.constant<Priced>(['EUR', undefined]) },
  { weight: 1, arbitrary: fc.constant<Priced>(['GBP', undefined]) },
  {
    weight: 6,
    arbitrary: fc
      .tuple(fc.constantFrom('CHF', 'JPY', 'KWD'), fc.integer({ min: 1, max: 100_000 }), fc.constantFrom(1, 2, 3, 100, 1000, 10_000, 99_991))
      .map(([currency, numerator, denominator]): [string, Rate] => [currency, { to: 'EUR', numerator, denominator }]),
  },
  { weight: 1, arbitrary: fc.constant<Priced>(['CHF', { to: 'GBP', numerator: 1, denominator: 1 }]) },
)

const op = fc.oneof(
  {
    weight: 5,
    arbitrary: fc
      .integer({ min: 1, max: 1_000_000 })
      .chain((amountMinor) => fc.tuple(fc.constant(amountMinor), payersArb(amountMinor), splitArb(amountMinor), currencyArb))
      .map(([a, payers, split, [currency, rate]]) => ({ kind: 'add' as const, t: [a, payers, split, currency, rate] as Added })),
  },
  { weight: 1, arbitrary: fc.nat().map((i) => ({ kind: 'remove' as const, i })) },
)

type Added = [number, Payer[], Split, string, Rate | undefined]
type Op = { kind: 'add'; t: Added } | { kind: 'remove'; i: number }

describe('balance properties', () => {
  const run = (ops: readonly Op[]): { l: Ledger; counted: number } => {
    const l = new Ledger()
    const live: string[] = []
    for (const o of ops) {
      if (o.kind === 'add') live.push(l.add(...o.t))
      else if (live.length > 0) {
        const [id] = live.splice(o.i % live.length, 1)
        if (id) l.remove(id)
      }
    }
    return { l, counted: live.length }
  }

  it('net balances sum to zero (I8)', () => {
    const sizes = { counted: 0, nonzero: 0 }
    fc.assert(
      fc.property(fc.array(op, { minLength: 1, maxLength: 30 }), (ops) => {
        const { l, counted } = run(ops)
        const b = l.balances()
        sizes.counted += counted
        if (b.net.some((row) => row.amountMinor !== 0)) sizes.nonzero += 1
        expect(b.net.reduce((sum, row) => sum + row.amountMinor, 0)).toBe(0)
        expect(b.net.map((row) => row.member)).toEqual(MEMBERS.map((m) => m.id))
      }),
      { numRuns: 200, seed: 20261120 },
    )
    // The property is only worth something if most runs move money.
    expect(sizes.nonzero).toBeGreaterThan(150)
  })

  it('pairwise rows add up to each member net balance, and only positive rows appear', () => {
    const seen = { runs: 0, severalPayers: 0, uneven: 0 }
    fc.assert(
      fc.property(fc.array(op, { minLength: 1, maxLength: 30 }), (ops) => {
        const adds = ops.flatMap((o) => (o.kind === 'add' && o.t[1].length > 1 && o.t[1].every((p) => p.member !== 'stranger') && (o.t[3] === 'EUR' || o.t[4]?.to === 'EUR') ? [o.t] : []))
        seen.runs += 1
        if (adds.length > 0) seen.severalPayers += 1
        if (adds.some(([a, payers, split]) => split.shares.some((s) => payers.some((p) => (s.amountMinor * p.amountMinor) % a !== 0)))) seen.uneven += 1
        const b = run(ops).l.balances()
        for (const row of b.net) {
          const owed = b.pairwise.filter((d) => d.to === row.member).reduce((s, d) => s + d.amountMinor, 0)
          const owes = b.pairwise.filter((d) => d.from === row.member).reduce((s, d) => s + d.amountMinor, 0)
          expect(owed - owes).toBe(row.amountMinor)
        }
        expect(b.pairwise.every((d) => d.amountMinor > 0 && d.from !== d.to)).toBe(true)
        const pairs = b.pairwise.map((d) => [d.from, d.to].sort().join('|'))
        expect(new Set(pairs).size).toBe(pairs.length)
      }),
      { numRuns: 200, seed: 20261121 },
    )
    // Counted expenses with several payers whose shares do not divide: the case that matters.
    expect(seen.severalPayers / seen.runs).toBeGreaterThan(0.6)
    expect(seen.uneven / seen.runs).toBeGreaterThan(0.5)
  })

  it('converted, each net balance is within three units per converted expense of the exact value', () => {
    const seen = { runs: 0, converted: 0 }
    fc.assert(
      fc.property(fc.array(op, { minLength: 5, maxLength: 30 }), (ops) => {
        const { l } = run(ops)
        const known = new Set(MEMBERS.map((m) => m.id))
        const live = foldExpenses(l.records()).filter((e) => e.status === 'live' && uncounted(e, known, GROUP) === undefined)
        const foreign = live.filter((e) => e.money?.currency !== 'EUR')
        seen.runs += 1
        if (foreign.length > 0) seen.converted += 1
        // Exact nets as fractions over the product of the rates' denominators, in BigInt.
        const scale = foreign.reduce((d, e) => d * BigInt(e.money?.rate?.denominator ?? 1), 1n)
        for (const { member, amountMinor } of l.balances().net) {
          let exact = 0n
          for (const e of live) {
            if (e.money === null) continue
            const paid = e.money.payers.filter((p) => p.member === member).reduce((s, p) => s + p.amountMinor, 0)
            const owed = e.money.split.shares.filter((x) => x.member === member).reduce((s, x) => s + x.amountMinor, 0)
            const rate = e.money.currency === 'EUR' ? { numerator: 1, denominator: 1 } : e.money.rate
            if (rate === undefined) throw new Error('counted without a rate')
            exact += (BigInt(paid - owed) * BigInt(rate.numerator) * scale) / BigInt(rate.denominator)
          }
          const diff = BigInt(amountMinor) * scale - exact
          expect(diff < 0n ? -diff : diff).toBeLessThanOrEqual(3n * BigInt(foreign.length) * scale)
        }
      }),
      { numRuns: 200, seed: 20261125 },
    )
    expect(seen.converted / seen.runs).toBeGreaterThan(0.6)
  })

  it('does not depend on the order expenses are listed or members given', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 20 }), (ops) => {
        const { l } = run(ops)
        const expenses = foldExpenses(l.records())
        const a = foldBalances(expenses, MEMBERS, GROUP)
        const b = foldBalances([...expenses].reverse(), [...MEMBERS].reverse(), GROUP)
        expect(JSON.stringify(b)).toBe(JSON.stringify(a))
      }),
      { numRuns: 100, seed: 20261122 },
    )
  })
})
