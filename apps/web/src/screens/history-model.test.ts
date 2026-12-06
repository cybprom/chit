import type { MemberId, PhoneView, View } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { testGroup } from '../testing/group.ts'
import { historyScreen, joinLines, notThemSheet } from './history-model.ts'

const TODAY = '2026-11-26'
const never = () => false

// A phone bound to `member` through `by`'s invite, as the fold would show it.
const withPhone = (view: View, member: MemberId, by: MemberId, was: string | null, event = 'r-theo:1', removed: string | null = null): View => ({
  ...view,
  people: view.people.map((p) =>
    p.member === member ? { ...p, phones: [...p.phones, { event, member, device: 'k', invite: { event: 'x:1', member, by, hash: 'h', revoked: null }, was, removed } satisfies PhoneView] } : p,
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
