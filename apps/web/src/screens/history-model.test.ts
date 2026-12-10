import type { MemberId, PhoneView, View } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { meet, otherPhone, phoneOf, testGroup } from '../testing/group.ts'
import { historyScreen, joinLines, notThemSheet } from './history-model.ts'

const TODAY = '2026-11-26'
const never = () => false

// A phone bound to `member` through `by`'s invite, as the fold would show it.
const withPhone = (view: View, member: MemberId, by: MemberId, was: string | null, event = 'r-theo:1', removed: string | null = null, added = 0): View => ({
  ...view,
  people: view.people.map((p) =>
    p.member === member ? { ...p, phones: [...p.phones, { event, member, device: 'k', invite: { event: 'x:1', member, by, hash: 'h', revoked: null }, was, removed, added } satisfies PhoneView] } : p,
  ),
})

async function group() {
  const g = await testGroup('Ade O.', 'EUR', 'Ski house, Jan')
  await g.member('Priya S.')
  await g.member('Theo Brandt')
  await g.spend('Ade O.', 3000, ['Ade O.', 'Theo Brandt'], 'Fuel')
  return g
}

describe('a new phone in the history (04-join-7, ADR-0007)', () => {
  it('shows every device a line naming the member, the old name and whose invite, causally', async () => {
    const g = await group()
    const view = withPhone(g.replica.getSnapshot(), g.id('Theo Brandt'), g.id('Priya S.'), 'Theo B.')
    const s = historyScreen(view, g.me, TODAY, never, { dayOf: () => TODAY, thisPhone: never })
    expect(s.sections.map((x) => x.label)).toEqual(['Today', 'Sat 7 Mar'])
    expect(s.sections[0]?.joins).toMatchObject([{ title: 'A new phone joined as Theo Brandt', line: 'was Theo B. · joined from Priya’s invite while you were away', not: 'Not Theo?' }])
    expect(s.sections[0]?.rows).toEqual([])
  })

  it('on the member’s own other phones it says "you"; on the phone itself, no "Not you?"', async () => {
    const g = await group()
    const view = withPhone(g.replica.getSnapshot(), g.me, g.id('Priya S.'), null)
    expect(historyScreen(view, g.me, TODAY, never, { dayOf: () => TODAY, thisPhone: never }).sections[0]?.joins).toMatchObject([
      { title: 'A new phone joined as you', line: 'joined from Priya’s invite while you were away', not: 'Not you?' },
    ])
    expect(historyScreen(view, g.me, TODAY, never, { dayOf: () => TODAY, thisPhone: () => true }).sections[0]?.joins).toMatchObject([{ title: 'This phone joined as Ade O.', line: 'from Priya’s invite', not: null }])
  })

  it('says "your invite" for mine, sits under the day it was written, and skips the creator’s own phone', async () => {
    const g = await group()
    const view = withPhone(g.replica.getSnapshot(), g.id('Theo Brandt'), g.me, null)
    const s = historyScreen(view, g.me, TODAY, never, { dayOf: (event) => (event === 'r-theo:1' ? '2026-03-07' : undefined), thisPhone: never })
    expect(s.sections.map((x) => [x.label, x.joins.map((j) => j.line), x.rows.length])).toEqual([['Sat 7 Mar', ['joined from your invite while you were away'], 1]])
  })
})

describe('a join in the history’s order (owner, 2026-12-10)', () => {
  it('within a day, newest first among the expenses, by causal order', async () => {
    const g = await group()
    const fuel = g.replica.getSnapshot().expenses[0]?.added ?? 0
    const onFuelsDay = { dayOf: () => '2026-03-07', thisPhone: never }
    const kinds = (added: number) =>
      historyScreen(withPhone(g.replica.getSnapshot(), g.id('Theo Brandt'), g.me, null, 'r-theo:1', null, added), g.me, TODAY, never, onFuelsDay).sections.map((x) => x.entries.map((e) => ('join' in e ? 'join' : e.row.title)))
    expect(kinds(fuel - 1)).toEqual([['Fuel', 'join']])
    expect(kinds(fuel + 1)).toEqual([['join', 'Fuel']])
  })

  it('below a settlement whose payer had seen it, dropped as its rows are; above one that had not', async () => {
    const g = await group()
    const id = await g.replica.recordPayment({ from: g.id('Theo Brandt'), amountMinor: 1500 })
    const view = withPhone(g.replica.getSnapshot(), g.id('Theo Brandt'), g.me, null)
    const settled = (seen: boolean) => ({
      inside: (x: string) => [...g.replica.barrier(x), ...(seen ? ['r-theo:1'] : [])],
      after: (x: string) => g.replica.after(x),
      remainder: (x: string) => g.replica.remainder(x),
    })
    const joins = (seen: boolean) =>
      historyScreen(view, g.me, TODAY, never, { dayOf: () => TODAY, thisPhone: never }, settled(seen)).sections.flatMap((x) => x.joins.map((j) => [x.band, j.before ?? false]))
    expect(g.replica.barrier(id)).not.toContain('r-theo:1')
    expect(joins(false)).toEqual([[0, false]])
    expect(joins(true)).toEqual([[1, true]])
  })
})

describe('removing the phone that joined (ADR-0022, DESIGN §10.3)', () => {
  it('says a removed phone was removed, by whom, and no longer asks "Not Theo?"', async () => {
    const g = await group()
    const theirs = withPhone(g.replica.getSnapshot(), g.id('Theo Brandt'), g.me, null, 'r-theo:1', 'r-theo:2')
    expect(historyScreen(theirs, g.me, TODAY, never, { dayOf: () => TODAY, thisPhone: never }).sections[0]?.joins).toMatchObject([
      { line: 'joined from your invite while you were away · Theo removed it', not: null },
    ])
    const mine = withPhone(g.replica.getSnapshot(), g.me, g.id('Priya S.'), null, 'r-x:1', 'r-me:4')
    expect(historyScreen(mine, g.me, TODAY, never, { dayOf: () => TODAY, thisPhone: never }).sections[0]?.joins).toMatchObject([{ line: 'joined from Priya’s invite while you were away · you removed it', not: null }])
  })

  it('offers the member themself to remove it; anyone else, to invite them again', async () => {
    const g = await group()
    const view = withPhone(withPhone(g.replica.getSnapshot(), g.me, g.id('Priya S.'), null, 'r-x:1'), g.id('Theo Brandt'), g.me, null)
    expect(notThemSheet(view, g.me, 'r-x:1')).toEqual({
      title: 'Not you?',
      body: 'If this wasn’t you, remove that phone. It stops syncing with Ski house, Jan at once; what it added before stays.',
      remove: 'Remove that phone',
      invite: null,
    })
    expect(notThemSheet(view, g.me, 'r-theo:1')).toEqual({
      title: 'Not Theo?',
      body: 'If this wasn’t Theo, only Theo can remove that phone. Invite Theo again: once the real Theo joins from the new link, they can remove it.',
      remove: null,
      invite: 'Invite Theo again',
    })
  })

  it('says so once the phone is removed', async () => {
    const g = await group()
    const view = withPhone(g.replica.getSnapshot(), g.me, g.id('Priya S.'), null, 'r-x:1', 'r-me:4')
    expect(notThemSheet(view, g.me, 'r-x:1')).toEqual({ title: 'Not you?', body: 'That phone was removed from Ski house, Jan.', remove: null, invite: null })
  })
})

describe('the join lines on the balance, when it has no Recent list (DESIGN §10.41)', () => {
  it('lists every join line, newest day first, and nothing for a group with none', async () => {
    const g = await group()
    expect(joinLines(g.replica.getSnapshot(), g.me, TODAY, { dayOf: () => TODAY, thisPhone: never })).toEqual([])
    const two = withPhone(withPhone(g.replica.getSnapshot(), g.id('Theo Brandt'), g.me, null, 'r-theo:1'), g.id('Priya S.'), g.me, null, 'r-priya:1')
    const days: Record<string, string> = { 'r-theo:1': '2026-11-20', 'r-priya:1': '2026-11-25' }
    expect(joinLines(two, g.me, TODAY, { dayOf: (e) => days[e], thisPhone: never }).map((l) => l.title)).toEqual(['A new phone joined as Priya S.', 'A new phone joined as Theo Brandt'])
  })
})

describe('the settlement barrier in the history (09-settle-4, DESIGN §10.18, assertion 18)', () => {
  // Theo owes Ade 15.00 for Fuel; Theo says he sent it, and Ade confirms on Ade's phone.
  async function settled() {
    const g = await group()
    const theo = await otherPhone(phoneOf(g), g.id('Theo Brandt'), 950)
    const id = await theo.replica.claimPayment({ to: g.me, amountMinor: 1500 })
    let [mine, his] = await meet(phoneOf(g), theo)
    return { g, id, mine, his, next: async () => ([mine, his] = await meet(mine, his)) }
  }
  const screenOf = (phone: Awaited<ReturnType<typeof settled>>['mine'], me: MemberId) =>
    historyScreen(phone.replica.getSnapshot(), me, TODAY, never, { dayOf: () => TODAY, thisPhone: never }, { inside: (id) => phone.replica.barrier(id), after: (id) => phone.replica.after(id), remainder: (id) => phone.replica.remainder(id) })

  it('a confirmed payment draws its line; what it settled sits below it, in --ink-secondary', async () => {
    const { g, id, mine } = await settled()
    await mine.replica.confirmPayment(id)
    const s = screenOf(mine, g.me)
    expect(s.lines).toEqual([{ payment: id, title: ['You and Theo settled'], line: ['Theo sent you ', { figure: '15.00' }, ' and you said it arrived'], asked: false, settled: ['Theo sent you ', { figure: '15.00' }, ' and you said it arrived'] }])
    expect(s.sections.map((x) => [x.band, x.rows.map((r) => [r.title, r.before])])).toEqual([[1, [['Fuel', true]]]])
  })

  it('an expense written after seeing it settle sits above the line, plain; one written without seeing it says why', async () => {
    const { g, id, mine, his } = await settled()
    // Theo, without having seen the confirm, adds a taxi; Ade confirms, then adds lunch.
    const theoId = g.id('Theo Brandt')
    await his.replica.addExpense({ amountMinor: 2000, payers: [{ member: theoId, amountMinor: 2000 }], split: { kind: 'equal', members: [g.me, theoId] }, description: 'Taxi', date: '2026-03-06' })
    await mine.replica.confirmPayment(id)
    await mine.replica.addExpense({ amountMinor: 1000, payers: [{ member: g.me, amountMinor: 1000 }], split: { kind: 'equal', members: [g.me, theoId] }, description: 'Lunch', date: '2026-03-08' })
    const [both] = await meet(mine, his)
    const s = screenOf(both, g.me)
    const rows = s.sections.flatMap((x) => x.rows.map((r) => [x.band, r.title, r.before, r.late]))
    expect(rows).toEqual([
      [0, 'Lunch', false, null],
      [0, 'Taxi', false, 'Theo added it before seeing the settlement, so it starts the next round rather than reopening it.'],
      [1, 'Fuel', true, null],
    ])
    // The date never shares the causal sentence (assertion 16).
    expect(rows[1]?.[3]).not.toMatch(/\d|Mar|Today/)
  })

  it('on the payer’s phone the sentence says it from their side; nothing is drawn for a claim in flight', async () => {
    const { g, id, mine, his, next } = await settled()
    expect(screenOf(his, g.id('Theo Brandt')).lines).toEqual([])
    await mine.replica.confirmPayment(id)
    const [, theo] = await next()
    expect(screenOf(theo, g.id('Theo Brandt')).lines).toEqual([{ payment: id, title: ['You and Ade settled'], line: ['You sent Ade ', { figure: '15.00' }, ' and Ade said it arrived'], asked: false, settled: ['You sent Ade ', { figure: '15.00' }, ' and Ade said it arrived'] }])
  })

  it('a record draws the line too, in its own words', async () => {
    const g = await group()
    const id = await g.replica.recordPayment({ from: g.id('Theo Brandt'), amountMinor: 1500 })
    const s = historyScreen(g.replica.getSnapshot(), g.me, TODAY, never, { dayOf: () => TODAY, thisPhone: never }, { inside: (x) => g.replica.barrier(x), after: (x) => g.replica.after(x), remainder: (x) => g.replica.remainder(x) })
    expect(s.lines).toEqual([{ payment: id, title: ['You and Theo settled'], line: ['You said Theo paid you ', { figure: '15.00' }], asked: false, settled: ['You said Theo paid you ', { figure: '15.00' }] }])
    const theo = await otherPhone(phoneOf(g), g.id('Theo Brandt'), 960)
    expect(screenOf(theo, g.id('Theo Brandt')).lines[0]?.line).toEqual(['Ade said you paid ', { figure: '15.00' }])
  })

  it('a payment that does not clear the balance says what it paid and what is still between you', async () => {
    const g = await group()
    const theo = await otherPhone(phoneOf(g), g.id('Theo Brandt'), 960)
    const id = await theo.replica.claimPayment({ to: g.me, amountMinor: 1000 })
    const [mine, his] = await meet(phoneOf(g), theo)
    await mine.replica.confirmPayment(id)
    expect(screenOf(mine, g.me).lines[0]?.title).toEqual(['Theo paid you ', { figure: '10.00' }, ' · ', { figure: '5.00' }, ' still between you'])
    const [, back] = await meet(mine, his)
    expect(screenOf(back, g.id('Theo Brandt')).lines[0]?.title).toEqual(['You paid Ade ', { figure: '10.00' }, ' · ', { figure: '5.00' }, ' still between you'])
  })

  it('payments I am not part of are quiet rows with no line of their own', async () => {
    const g = await group()
    await g.spend('Priya S.', 4000, ['Priya S.', 'Theo Brandt'], 'Sauna')
    const theo = await otherPhone(phoneOf(g), g.id('Theo Brandt'), 970)
    const id = await theo.replica.claimPayment({ to: g.id('Priya S.'), amountMinor: 2000 })
    const priya = await otherPhone(theo, g.id('Priya S.'), 971)
    await priya.replica.confirmPayment(id)
    const [mine] = await meet(phoneOf(g), priya)
    const s = screenOf(mine, g.me)
    expect(s.lines).toEqual([])
    const row = s.sections.flatMap((x) => x.rows).find((r) => r.id === id)
    expect(row).toMatchObject({ title: 'Theo paid Priya', amount: '20.00', line: null, payment: true, before: false })
  })
})
