import type { MemberId, PhoneView, View } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { testGroup } from '../testing/group.ts'
import { historyScreen } from './history-model.ts'

const TODAY = '2026-11-26'
const never = () => false

// A phone bound to `member` through `by`'s invite, as the fold would show it.
const withPhone = (view: View, member: MemberId, by: MemberId, was: string | null, event = 'r-theo:1'): View => ({
  ...view,
  people: view.people.map((p) => (p.member === member ? { ...p, phones: [...p.phones, { event, member, device: 'k', invite: { event: 'x:1', member, by }, was } satisfies PhoneView] } : p)),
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
