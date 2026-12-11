import { describe, expect, it } from 'vitest'
import { seqOf } from '../clock.ts'
import { splitEqually } from '../money.ts'
import type { Body, Record } from '../record.ts'
import { RecordSet } from '../set.ts'
import { draftAdd, draftEdit, draftRemove } from './expenses.ts'
import { fold, type View } from './index.ts'

class Peer {
  readonly set = new RecordSet()

  constructor(readonly replica: string) {}

  write(body: Body): void {
    const deps = this.set.vector()
    const dot = { replica: this.replica, seq: seqOf(deps, this.replica) + 1 }
    const record: Record = { dot, deps, author: 'maya', wall: 0, body }
    expect(this.set.ingest(record)).toBe('added')
  }

  view(): View {
    return fold(this.set)
  }
}

const expense = (id: string, paidBy: string, among: readonly string[], currency = 'EUR'): Body =>
  draftAdd(id, { money: { amountMinor: 900, currency, payers: [{ member: paidBy, amountMinor: 900 }], split: splitEqually(900, among) }, words: { description: id, date: '2026-11-20' } })

// A group in EUR with Maya and Sam.
const group = (): Peer => {
  const p = new Peer('r-a')
  p.write({ type: 'group.meta', name: 'Lisbon', currency: 'EUR' })
  p.write({ type: 'member.add', memberId: 'maya', name: 'Maya' })
  p.write({ type: 'member.add', memberId: 'sam', name: 'Sam' })
  return p
}

const find = (view: View, id: string) => view.expenses.find((e) => e.id === id)
const netOf = (view: View, member: string) => view.balances.net.find((row) => row.member === member)?.amountMinor

describe('an expense that counts for nothing says why', () => {
  it('is counted, with no reason, when it is in the group currency among members', () => {
    const p = group()
    p.write(expense('e1', 'maya', ['maya', 'sam']))
    const view = p.view()
    expect(find(view, 'e1')?.uncounted).toBeUndefined()
    expect(netOf(view, 'maya')).toBe(450)
  })

  it('names a foreign currency', () => {
    const p = group()
    p.write(expense('e1', 'maya', ['maya', 'sam'], 'GBP'))
    const view = p.view()
    expect(find(view, 'e1')?.uncounted).toBe('foreign-currency')
    expect(netOf(view, 'maya')).toBe(0)
  })

  it('names an unknown member, as payer or as sharer', () => {
    const p = group()
    p.write(expense('e1', 'theo', ['maya', 'sam']))
    p.write(expense('e2', 'maya', ['maya', 'theo']))
    const view = p.view()
    expect(find(view, 'e1')?.uncounted).toBe('unknown-member')
    expect(find(view, 'e2')?.uncounted).toBe('unknown-member')
    expect(view.balances.net.every((row) => row.amountMinor === 0)).toBe(true)
  })

  it('gives no reason for a removed expense, which counts for nothing anyway', () => {
    const p = group()
    p.write(expense('e1', 'theo', ['maya', 'sam']))
    p.write(draftRemove(p.set.records(), 'e1'))
    expect(find(p.view(), 'e1')?.uncounted).toBeUndefined()
  })

  it('starts counting once the missing member.add arrives', () => {
    const a = group()
    const b = new Peer('r-b')
    b.set.merge(a.set)
    b.write({ type: 'member.add', memberId: 'theo', name: 'Theo' })
    // Written by someone who had not seen Theo added.
    a.write(expense('e1', 'theo', ['maya', 'sam', 'theo']))
    expect(find(a.view(), 'e1')?.uncounted).toBe('unknown-member')
    a.set.merge(b.set)
    const view = a.view()
    expect(find(view, 'e1')?.uncounted).toBeUndefined()
    expect(netOf(view, 'theo')).toBe(600)
  })
})

describe('an expense carries where it was added in causal order, for lists only', () => {
  it('is later for an expense written having seen another', () => {
    const p = group()
    p.write(expense('zz', 'maya', ['maya', 'sam']))
    p.write(expense('aa', 'maya', ['maya', 'sam']))
    const view = p.view()
    expect(find(view, 'aa')?.added ?? 0).toBeGreaterThan(find(view, 'zz')?.added ?? Infinity)
  })

  it('does not move when the expense is changed or removed later', () => {
    const p = group()
    p.write(expense('e1', 'maya', ['maya', 'sam']))
    const before = find(p.view(), 'e1')?.added
    p.write(expense('e2', 'maya', ['maya', 'sam']))
    p.write(draftEdit(p.set.records(), 'e1', { money: { amountMinor: 300, currency: 'EUR', payers: [{ member: 'maya', amountMinor: 300 }], split: splitEqually(300, ['maya', 'sam']) }, words: { description: 'e1', date: '2026-11-20' } }))
    expect(find(p.view(), 'e1')?.added).toBe(before)
    p.write(draftRemove(p.set.records(), 'e1'))
    expect(find(p.view(), 'e1')?.added).toBe(before)
  })

  it('is the same on a peer that received the records in another order', () => {
    const a = group()
    const b = new Peer('r-b')
    b.set.merge(a.set)
    a.write(expense('e1', 'maya', ['maya', 'sam']))
    b.write(expense('e2', 'sam', ['maya', 'sam']))
    const ab = new RecordSet()
    ab.merge(a.set)
    ab.merge(b.set)
    const ba = new RecordSet()
    ba.merge(b.set)
    ba.merge(a.set)
    expect(fold(ab).expenses.map((e) => [e.id, e.added])).toEqual(fold(ba).expenses.map((e) => [e.id, e.added]))
  })
})

describe('the view carries the settlement plan (ADR-0005)', () => {
  it('routes around a chain and counts the direct way from pairwise', () => {
    const p = group()
    p.write({ type: 'member.add', memberId: 'theo', name: 'Theo' })
    // Sam owes Maya 450, Theo owes Sam 450: two direct debts, one transfer in the plan.
    p.write(expense('e1', 'maya', ['maya', 'sam']))
    p.write(expense('e2', 'sam', ['sam', 'theo']))
    const { plan, balances } = p.view()
    expect(balances.pairwise).toHaveLength(2)
    expect(plan.direct).toBe(2)
    expect(plan.transfers).toEqual([{ from: 'theo', to: 'maya', amountMinor: 450 }])
    expect(plan.exact).toBe(true)
  })

  it('is empty in a new group', () => {
    expect(group().view().plan).toEqual({ version: 1, transfers: [], direct: 0, exact: true })
  })
})

describe('a payment carries where it was written in causal order, for lists only', () => {
  const claim = (paymentId: string): Body => ({ type: 'payment.claim', paymentId, from: 'maya', to: 'sam', amountMinor: 300, note: '' })
  const findPayment = (view: View, id: string) => view.payments.find((p) => p.id === id)

  it('is later for a payment written having seen an expense, and does not move when answered', () => {
    const p = group()
    p.write(expense('e1', 'sam', ['maya', 'sam']))
    p.write(claim('p1'))
    const view = p.view()
    const added = findPayment(view, 'p1')?.added ?? 0
    expect(added).toBeGreaterThan(find(view, 'e1')?.added ?? Infinity)
    p.write({ type: 'payment.retract', paymentId: 'p1' })
    expect(findPayment(p.view(), 'p1')?.status).toBe('void')
    expect(findPayment(p.view(), 'p1')?.added).toBe(added)
  })

  it('is the same on a peer that received the records in another order', () => {
    const a = group()
    const b = new Peer('r-b')
    b.set.merge(a.set)
    a.write(claim('p1'))
    b.write(claim('p2'))
    const ab = new RecordSet()
    ab.merge(a.set)
    ab.merge(b.set)
    const ba = new RecordSet()
    ba.merge(b.set)
    ba.merge(a.set)
    expect(fold(ab).payments.map((x) => [x.id, x.added])).toEqual(fold(ba).payments.map((x) => [x.id, x.added]))
  })
})

describe('an expense carries its amount in the group currency, as the balances count it (ADR-0006)', () => {
  const inChf = (id: string, rate?: { to: string; numerator: number; denominator: number }): Body =>
    draftAdd(id, {
      money: { amountMinor: 4502, currency: 'CHF', payers: [{ member: 'maya', amountMinor: 4502 }], split: splitEqually(4502, ['maya', 'sam']), ...(rate === undefined ? {} : { rate }) },
      words: { description: id, date: '2026-11-20' },
    })

  it('converted at its frozen rate; at face value in the group currency; undefined when it does not count', () => {
    const p = group()
    p.write(expense('eur', 'maya', ['maya', 'sam']))
    p.write(inChf('chf', { to: 'EUR', numerator: 5327, denominator: 5000 }))
    p.write(inChf('gbp-rate', { to: 'GBP', numerator: 1, denominator: 1 }))
    const view = p.view()
    expect(find(view, 'eur')?.converted).toBe(900)
    // 4502 × 1.0654 = 4796.43…
    expect(find(view, 'chf')?.converted).toBe(4796)
    expect(find(view, 'gbp-rate')?.converted).toBeUndefined()
    expect(netOf(view, 'sam')).toBe(-450 - 2398)
  })
})
