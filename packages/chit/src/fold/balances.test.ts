import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { seqOf } from '../clock.ts'
import { type Payer, splitByBasisPoints, splitEqually, splitExactly, type Split } from '../money.ts'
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

  add(amountMinor: number, paidBy: string | readonly Payer[], split: Split, currency = 'EUR'): string {
    this.#n += 1
    const id = `e${this.#n}`
    const payers = typeof paidBy === 'string' ? [{ member: paidBy, amountMinor }] : paidBy
    const money: Money = { amountMinor, currency, payers, split }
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

const op = fc.oneof(
  {
    weight: 5,
    arbitrary: fc
      .integer({ min: 1, max: 1_000_000 })
      .chain((amountMinor) => fc.tuple(fc.constant(amountMinor), payersArb(amountMinor), splitArb(amountMinor), fc.constantFrom('EUR', 'EUR', 'EUR', 'EUR', 'EUR', 'GBP')))
      .map((t) => ({ kind: 'add' as const, t })),
  },
  { weight: 1, arbitrary: fc.nat().map((i) => ({ kind: 'remove' as const, i })) },
)

type Op = { kind: 'add'; t: [number, Payer[], Split, string] } | { kind: 'remove'; i: number }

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
        const adds = ops.flatMap((o) => (o.kind === 'add' && o.t[1].length > 1 && o.t[1].every((p) => p.member !== 'stranger') && o.t[3] === 'EUR' ? [o.t] : []))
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
