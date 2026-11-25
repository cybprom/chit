import type { ExpenseEvent, ExpenseView, MemberId } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { type TestGroup, testGroup } from '../testing/group.ts'
import type { Segment } from '../ui/Words.tsx'
import { type HistoryContext, historyLine, type Line, whatHappened } from './history.ts'

const text = (parts: readonly Segment[]): string => parts.map((p) => (typeof p === 'string' ? p : p.figure)).join('')
const texts = (lines: readonly Line[]): string[] => lines.map((l) => text(l.parts))

async function lisbon() {
  const g = await testGroup()
  await g.member('Maya O.')
  await g.member('Theo B.')
  return g
}

const ctxOf = (g: TestGroup, unsent: (event: string) => boolean = () => false): HistoryContext => {
  const members = g.replica.getSnapshot().members
  return {
    me: g.me,
    name: (id: MemberId) => (id === g.me ? 'You' : (members.find((m) => m.id === id)?.name.split(' ')[0] ?? '')),
    order: [g.me, ...members.filter((m) => m.id !== g.me).map((m) => m.id)],
    digits: 2,
    unsent,
  }
}

const only = (g: TestGroup): ExpenseView => {
  const [e] = g.replica.getSnapshot().expenses
  if (e === undefined) throw new Error('no expense')
  return e
}

const inputOf = (g: TestGroup, amountMinor: number, description = 'Dinner', date = '2026-03-07') => ({
  amountMinor,
  payers: [{ member: g.me, amountMinor }],
  split: { kind: 'equal' as const, members: [g.me, g.id('Maya O.'), g.id('Theo B.')] },
  description,
  date,
})

// Another person's event, for copy that only reads the view.
const by = (e: ExpenseView, i: number, author: MemberId, over: Partial<ExpenseEvent> = {}): ExpenseView => ({
  ...e,
  history: e.history.map((event, j) => (j === i ? { ...event, author, ...over } : event)),
})

describe('what happened (07-expense-*)', () => {
  it('tells an add, a remove and a put-back, the last line saying what counts now', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4250))
    await g.replica.removeExpense(id)
    expect(texts(whatHappened(only(g), ctxOf(g)))).toEqual(['You added this.', 'You removed it. It no longer counts.'])
    await g.replica.restoreExpense(id, inputOf(g, 4250))
    // 07-expense-6: once put back, the removal no longer says it does not count.
    expect(texts(whatHappened(only(g), ctxOf(g)))).toEqual(['You added this.', 'You removed it.', 'You put it back. It counts again, exactly as before.'])
  })

  it('says only that it counts again when it came back different', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4250))
    await g.replica.removeExpense(id)
    await g.replica.restoreExpense(id, inputOf(g, 4000))
    expect(texts(whatHappened(only(g), ctxOf(g))).at(-1)).toBe('You put it back. It counts again.')
  })

  it('names the amount it changed from and to as figures, and where the extra cent went', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 100))
    await g.replica.editExpense(id, inputOf(g, 200))
    const [, changed] = whatHappened(only(g), ctxOf(g))
    expect(changed?.parts.slice(0, 4)).toEqual(['You changed ', 'the amount from ', { figure: '1.00' }, ' to '])
    expect(text(changed?.parts ?? [])).toMatch(/^You changed the amount from 1\.00 to 2\.00\. The extra cents moved to (you|Maya|Theo) and (Maya|Theo)\.$/)
  })

  it('says someone else changed it after seeing it (07-expense-2)', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4250))
    await g.replica.editExpense(id, inputOf(g, 4250, 'Fondue night'))
    const lines = whatHappened(by(only(g), 1, g.id('Maya O.')), ctxOf(g))
    expect(texts(lines)).toEqual(['You added this.', 'Maya changed what it was for, from “Dinner” to “Fondue night”, after seeing it.'])
    expect(lines.map((l) => l.author)).toEqual([g.me, g.id('Maya O.')])
  })

  it('never puts a causal clause on a line about the date, and never names the date (assertion 16)', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4250))
    await g.replica.editExpense(id, inputOf(g, 4250, 'Dinner', '2026-03-05'))
    const e = only(g)
    const theo = e.history[0]?.id ?? ''
    expect(texts(whatHappened(by(e, 1, g.id('Maya O.')), ctxOf(g))).at(-1)).toBe('Maya changed the date.')
    expect(texts(whatHappened(by(e, 1, g.id('Maya O.'), { unseen: [theo] }), ctxOf(g))).at(-1)).toBe('Maya changed the date.')
  })

  it('says whose change a removal had not seen', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4200))
    await g.replica.editExpense(id, inputOf(g, 5100))
    await g.replica.removeExpense(id)
    let e = only(g)
    const [, edit, removal] = e.history
    e = by(by(e, 1, g.id('Theo B.'), { unseen: [removal?.id ?? ''] }), 2, g.id('Maya O.'), { unseen: [edit?.id ?? ''] })
    expect(texts(whatHappened(e, ctxOf(g))).slice(1)).toEqual([
      'Theo changed the amount from 42.00 to 51.00, without seeing Maya’s change.',
      'Maya removed it, without seeing Theo’s change. It no longer counts.',
    ])
  })

  it('tells a resolution by whose version was kept, with no dark-card words (assertion 07)', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4250))
    await g.replica.editExpense(id, inputOf(g, 5000))
    const e = only(g)
    const [added, edit] = e.history
    if (added === undefined || edit === undefined) throw new Error('no history')
    const maya = g.id('Maya O.')
    const resolved = (author: MemberId, kept: string[], money = edit.money): ExpenseView => ({
      ...e,
      history: [added, { ...edit, author: maya }, { ...edit, id: 'x:9', kind: 'resolved', author, kept, money, words: money ? edit.words : null }],
    })
    const last = (view: ExpenseView) => texts(whatHappened(view, ctxOf(g))).at(-1)
    expect(last(resolved(g.me, [edit.id]))).toBe('You chose Maya’s version.')
    expect(last(resolved(maya, [edit.id]))).toBe('Maya chose their own version.')
    expect(last(resolved(maya, [edit.id], null))).toBe('Maya chose to remove it.')
    expect(last(resolved(maya, []))).toBe('Maya chose a version.')
  })

  it('adds a line under each of my events still on this phone, and only those', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4200))
    await g.replica.editExpense(id, inputOf(g, 5100))
    const [added] = only(g).history
    const lines = texts(whatHappened(only(g), ctxOf(g, (event) => event !== added?.id)))
    expect(lines).toEqual(['You added this.', 'You changed the amount from 42.00 to 51.00.', 'Not sent yet. It reaches everyone when your phone finds signal.'])
  })

  it('never says a clock time (assertion 15)', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4250))
    await g.replica.editExpense(id, inputOf(g, 5000, 'Late dinner', '2026-03-01'))
    await g.replica.removeExpense(id)
    for (const line of texts(whatHappened(only(g), ctxOf(g, () => true)))) expect(line).not.toMatch(/\d{1,2}:\d{2}|\b(am|pm)\b|ago/i)
  })
})

describe('the group history line (05-history-2)', () => {
  it('says who paid and how many shared', async () => {
    const g = await lisbon()
    await g.replica.addExpense(inputOf(g, 4250))
    expect(historyLine(only(g), ctxOf(g))).toBe('You paid · split three ways')
  })

  it('says what is not sent yet, and who added it when someone else paid', async () => {
    const g = await lisbon()
    await g.replica.addExpense(inputOf(g, 4250))
    expect(historyLine(only(g), ctxOf(g, () => true))).toBe('You paid · not sent yet')
    const maya = g.id('Maya O.')
    const e = only(g)
    const mayaPaid: ExpenseView = e.status === 'live' ? { ...e, money: { ...e.money, payers: [{ member: maya, amountMinor: 4250 }] } } : e
    expect(historyLine(mayaPaid, ctxOf(g, () => true))).toBe('Maya paid · you added it, not sent yet')
  })

  it('says who removed a removed expense, and that a contested one waits for a choice', async () => {
    const g = await lisbon()
    const id = await g.replica.addExpense(inputOf(g, 4250))
    await g.replica.removeExpense(id)
    expect(historyLine(only(g), ctxOf(g))).toBe('You paid · you removed it')
    const contested = { ...only(g), contested: ['money' as const], sides: [{}, {}] as unknown as ExpenseView['sides'] }
    expect(historyLine(contested, ctxOf(g))).toBe('You paid · two versions, until someone chooses')
  })

  it('says an uncounted expense does not count yet (DESIGN §10.16)', async () => {
    const g = await lisbon()
    await g.replica.addExpense(inputOf(g, 4250))
    expect(historyLine({ ...only(g), uncounted: 'unknown-member' }, ctxOf(g))).toBe('You paid · doesn’t count yet')
  })
})
