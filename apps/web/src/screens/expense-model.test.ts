import type { ExpenseInput, View } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { type TestGroup, testGroup, withContested } from '../testing/group.ts'
import type { Segment } from '../ui/Words.tsx'
import { expenseScreen } from './expense-model.ts'
import { historyScreen } from './history-model.ts'

const TODAY = '2026-03-08'
const text = (parts: readonly Segment[]): string => parts.map((p) => (typeof p === 'string' ? p : p.figure)).join('')
const never = () => false

// Nine people, as 07-expense-* draws them: Fondue night, 42.50, paid by me, split nine ways.
async function skiHouse() {
  const g = await testGroup('Ade K.', 'EUR', 'Ski house, Jan')
  for (const name of ['Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Jonas W.', 'Sam P.', 'Nkem A.', 'Hanna L.']) await g.member(name)
  const everyone = g.replica.getSnapshot().members.map((m) => m.id)
  const input = (amountMinor: number, over: Partial<ExpenseInput> = {}): ExpenseInput => ({
    amountMinor,
    payers: [{ member: g.me, amountMinor }],
    split: { kind: 'equal', members: everyone },
    description: 'Fondue night',
    date: '2026-03-07',
    ...over,
  })
  const id = await g.replica.addExpense(input(4250))
  return { g, id, input }
}

const screenOf = (g: TestGroup, id: string, view: View = g.replica.getSnapshot(), unsent: (event: string) => boolean = never) => {
  const e = view.expenses.find((x) => x.id === id)
  if (e === undefined) throw new Error('no expense')
  const screen = expenseScreen(view, g.me, e, TODAY, unsent)
  if (screen === null) throw new Error('nothing to show')
  return screen
}

describe('expense detail (07-expense-2)', () => {
  it('shows the expense, its details and what happened, with Edit and Remove', async () => {
    const { g, id } = await skiHouse()
    const s = screenOf(g, id)
    expect(s).toMatchObject({ group: 'Ski house, Jan', title: 'Fondue night', removed: false, glyph: '€', amount: '42.50', spoken: '42.50 euros', removedNote: null, when: 'Yesterday', split: 'Equally, all nine', share: '4.72', contested: null })
    expect(s.actions).toEqual({ kind: 'live', edit: true })
    expect(text(s.paidBy.words)).toBe('You')
    // Two people get the extra cent; which two rotates with the write (assertion 22).
    expect(s.extra?.label).toBe('Extra cents')
    expect(s.extra?.value).toMatch(/^\S+ and \S+, a cent each$/)
    expect(s.lines.map((l) => text(l.parts))).toEqual(['You added this.'])
    expect(s.lines[0]?.face.initial).toBe('Y')
  })

  it('after an edit shows the new amount and says what changed (07-expense-4)', async () => {
    const { g, id, input } = await skiHouse()
    await g.replica.editExpense(id, input(4600))
    const s = screenOf(g, id)
    expect(s.amount).toBe('46.00')
    expect(s.share).toMatch(/^5\.1[12]$/)
    expect(s.extra?.label).toBe('Extra cent')
    expect(text(s.lines.at(-1)?.parts ?? [])).toMatch(/^You changed the amount from 42\.50 to 46\.00\. The extra cent moved to \S+\.$/)
  })

  it('removed: what it was, in --ink-secondary, a note saying who removed it, and Put it back (07-expense-5)', async () => {
    const { g, id } = await skiHouse()
    await g.replica.removeExpense(id)
    const s = screenOf(g, id)
    expect(s).toMatchObject({ title: 'Fondue night', removed: true, amount: '42.50', share: '0.00', extra: { label: 'Extra cent', value: 'None' } })
    expect(s.removedNote).toBe('Removed by you. It no longer counts for anyone.')
    expect(s.actions).toEqual({ kind: 'removed', restore: true })
    expect(text(s.lines.at(-1)?.parts ?? [])).toBe('You removed it. It no longer counts.')
  })

  it('contested: the dark card and no Edit or Remove; resolved: no card (assertion 07)', async () => {
    const { g, id } = await skiHouse()
    const contested = screenOf(g, id, withContested(g.replica.getSnapshot()))
    expect(contested.contested?.action).toBe('Choose a version')
    expect(contested.actions).toBeNull()
    expect(screenOf(g, id).contested).toBeNull()
  })

  // 08-not-counted-unknown-person, without the name: the record carries only an id, and adding
  // that member is not in v1 (owner, 2026-12-07). Only another client writes one; Edit stays.
  it('names someone not in the group: says it counts for nothing and how Edit fixes it', async () => {
    const { g, id } = await skiHouse()
    const view = g.replica.getSnapshot()
    // Someone else's share goes to the stranger; mine stays, and still counts for nothing.
    const stranger = (shares: readonly { member: string; amountMinor: number }[]) => {
      const other = shares.findIndex((s) => s.member !== g.me)
      return shares.map((s, i) => (i === other ? { ...s, member: 'f00d' } : s))
    }
    const shared: View = {
      ...view,
      expenses: view.expenses.map((e) => (e.id !== id || e.money === null ? e : { ...e, uncounted: 'unknown-member', money: { ...e.money, split: { ...e.money.split, shares: stranger(e.money.split.shares) } } })),
    }
    const s = screenOf(g, id, shared)
    expect(s.uncounted).toBe('This counts for nothing yet: it is split with someone who isn’t in this group. Edit it to leave them out.')
    expect(s.actions).toEqual({ kind: 'live', edit: true })
    expect(s.share).toBe('0.00')

    const paid: View = {
      ...view,
      expenses: view.expenses.map((e) => (e.id !== id || e.money === null ? e : { ...e, uncounted: 'unknown-member', money: { ...e.money, payers: [{ member: 'f00d', amountMinor: e.money.amountMinor }] } })),
    }
    expect(screenOf(g, id, paid).uncounted).toBe('This counts for nothing yet: it was paid by someone who isn’t in this group. Edit it to change who paid.')
    expect(screenOf(g, id).uncounted).toBeNull()
  })

  it('names the payers with what each paid when several paid', async () => {
    const { g, input } = await skiHouse()
    const theo = g.id('Theo B.')
    const id = await g.replica.addExpense(input(5000, { payers: [{ member: g.me, amountMinor: 2000 }, { member: theo, amountMinor: 3000 }], description: 'Taxi' }))
    const s = screenOf(g, id)
    expect(s.paidBy.faces).toHaveLength(2)
    expect(text(s.paidBy.words)).toMatch(/^(You 20\.00, Theo 30\.00|Theo 30\.00, You 20\.00)$/)
  })

  it('in another currency: the group-currency figure is the value, the amount typed and its rate a line under it; it can be edited (DESIGN §10.14)', async () => {
    const { g, input } = await skiHouse()
    const id = await g.replica.addExpense(input(4502, { currency: 'CHF', rate: { numerator: 1065, denominator: 1000 }, description: 'Raclette' }))
    const s = screenOf(g, id)
    // 45.02 × 1.065 = 47.9463: €47.95, the frame's figure.
    expect(s).toMatchObject({ glyph: '€', amount: '47.95', spoken: '47.95 euros', actions: { kind: 'live', edit: true } })
    expect(s?.original).toEqual(['CHF ', { figure: '45.02' }, ' at 1 CHF = ', { figure: '1.065' }, ' EUR'])
  })

  it('in another currency whose rate is to a currency the group no longer uses: shown as typed, and not written back', async () => {
    const { g, input } = await skiHouse()
    const id = await g.replica.addExpense(input(4502, { currency: 'CHF', rate: { numerator: 1065, denominator: 1000 }, description: 'Raclette' }))
    const view = g.replica.getSnapshot()
    const moved = { ...view, group: view.group === null ? null : { ...view.group, currency: 'GBP' } }
    const e = moved.expenses.find((x) => x.id === id)
    const s = e === undefined ? null : expenseScreen(moved, g.me, e, TODAY, never)
    expect(s).toMatchObject({ amount: '45.02', original: null, actions: { kind: 'live', edit: false } })
  })
})

describe('group history (05-history-2)', () => {
  it('groups every expense under its own date, newest day first, and removed ones too', async () => {
    const { g, input } = await skiHouse()
    await g.replica.addExpense(input(1100, { description: 'Taxi to Alfama', date: '2026-03-08' }))
    const boat = await g.replica.addExpense(input(12000, { description: 'Boat ticket', date: '2026-03-07' }))
    await g.replica.addExpense(input(2560, { description: 'Tram passes', date: '2026-02-12' }))
    await g.replica.removeExpense(boat)
    const s = historyScreen(g.replica.getSnapshot(), g.me, TODAY, never)
    expect(s.sections.map((x) => x.label)).toEqual(['Today', 'Yesterday', 'Thu 12 Feb'])
    expect(s.sections.map((x) => x.rows.map((r) => r.title))).toEqual([['Taxi to Alfama'], ['Boat ticket', 'Fondue night'], ['Tram passes']])
    const boatRow = s.sections[1]?.rows[0]
    expect(boatRow).toMatchObject({ removed: true, line: 'You paid · you removed it', amount: '120.00' })
    expect(s.sections[1]?.rows[1]).toMatchObject({ removed: false, line: 'You paid · split nine ways' })
  })

  it('puts sync state on the row line and the date only in the section label (assertion 16)', async () => {
    const { g } = await skiHouse()
    const s = historyScreen(g.replica.getSnapshot(), g.me, TODAY, () => true)
    const [section] = s.sections
    expect(section?.label).toBe('Yesterday')
    expect(section?.rows[0]?.line).toBe('You paid · not sent yet')
    expect(section?.rows[0]?.line).not.toMatch(/Yesterday|Today|Mar|\d/)
  })
})
