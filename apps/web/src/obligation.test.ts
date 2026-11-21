import { describe, expect, it } from 'vitest'
import { balanceObligation } from './obligation.ts'
import { testGroup } from './testing/group.ts'

const ME = 'Aleks R.'

describe('balanceObligation: the balance screen’s one next action (assertion 01)', () => {
  it('is nothing in a group with no expenses', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toBeNull()
  })

  it('is nothing when money is only owed to me (assertion 05)', async () => {
    const g = await testGroup(ME)
    await g.member('Inés R.')
    await g.spend(ME, 20780, [ME, 'Inés R.'])
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toBeNull()
  })

  it('is nothing for debts between other people', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.member('Maya O.')
    await g.spend('Theo B.', 1000, ['Theo B.', 'Maya O.'])
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toBeNull()
  })

  it('names one person and the amount, so the button repeats the row (assertion 04)', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    expect(obligation?.words).toBe('PAY THEO 18.00')
    expect(obligation?.region).toEqual([g.id('Theo B.')])
  })

  it('counts people, and totals, for two or three debts: one region of rows', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Priya N.', 'Jonas K.']) await g.member(name)
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend('Priya N.', 12840, [ME, 'Priya N.'])
    const two = balanceObligation(g.replica.getSnapshot(), g.me)
    expect(two?.words).toBe('PAY 2 PEOPLE 82.20')
    // Largest first, as the rows are drawn.
    expect(two?.region).toEqual([g.id('Priya N.'), g.id('Theo B.')])
    await g.spend('Jonas K.', 200, [ME, 'Jonas K.'])
    expect(balanceObligation(g.replica.getSnapshot(), g.me)?.region).toHaveLength(3)
  })

  it('moves up to one summary row at four debts (assertion 03)', async () => {
    const g = await testGroup(ME)
    const others = ['Theo B.', 'Priya N.', 'Jonas K.', 'Nkem A.']
    for (const name of others) await g.member(name)
    for (const name of others) await g.spend(name, 1000, [ME, name])
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    expect(obligation?.region).toBe('summary')
    expect(obligation?.words).toBe('SETTLE 4 DEBTS 20.00')
  })

  it('nets two people’s expenses against each other before deciding', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toBeNull()
  })
})
