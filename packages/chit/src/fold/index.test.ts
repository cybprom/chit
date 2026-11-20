import { describe, expect, it } from 'vitest'
import { seqOf } from '../clock.ts'
import { splitEqually } from '../money.ts'
import type { Body, Record } from '../record.ts'
import { RecordSet } from '../set.ts'
import { draftAdd, draftRemove } from './expenses.ts'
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
  draftAdd(id, { money: { amountMinor: 900, currency, paidBy, split: splitEqually(900, among) }, words: { description: id, date: '2026-11-20' } })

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
