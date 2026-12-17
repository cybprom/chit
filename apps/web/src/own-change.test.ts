import { describe, expect, it } from 'vitest'
import { forgetOwnChange, ownChange, ownWrite, showingScreen } from './own-change.ts'
import { balanceTotal } from './screens/balance-model.ts'
import { otherPhone, phoneOf, testGroup } from './testing/group.ts'

// A new group each time: the notes are kept by group for the length of a visit.
let seed = 100
async function group() {
  const g = await testGroup('Aleks R.', 'EUR', 'Lisbon, March', seed++)
  await g.member('Theo B.')
  await g.spend('Aleks R.', 3600, ['Aleks R.', 'Theo B.'])
  return g
}

describe('the change this person just made (ADR-0025 rule 2)', () => {
  it('keeps what the balance said before it, until a balance has shown it', async () => {
    const g = await group()
    await ownWrite(g.replica, () => g.spend('Aleks R.', 1000, ['Aleks R.', 'Theo B.']))
    expect(ownChange(g.replica.group, 'balance')?.total).toEqual({ label: 'Overall, you’re owed', figure: '18.00' })
    forgetOwnChange(g.replica.group, 'balance')
    expect(ownChange(g.replica.group, 'balance')).toBeUndefined()
  })

  it('two changes before it is shown are one motion, from the first', async () => {
    const g = await group()
    await ownWrite(g.replica, () => g.spend('Aleks R.', 1000, ['Aleks R.', 'Theo B.']))
    await ownWrite(g.replica, () => g.spend('Aleks R.', 1000, ['Aleks R.', 'Theo B.']))
    expect(ownChange(g.replica.group, 'balance')?.total).toEqual({ label: 'Overall, you’re owed', figure: '18.00' })
  })

  it('keeps nothing for a change the balance was showing, or one that changes nothing on it', async () => {
    const g = await group()
    const gone = showingScreen(g.replica.group, 'balance')
    await ownWrite(g.replica, () => g.spend('Aleks R.', 1000, ['Aleks R.', 'Theo B.']))
    gone()
    await ownWrite(g.replica, () => g.member('Maya O.'))
    expect(ownChange(g.replica.group, 'balance')).toBeUndefined()
  })

  it('keeps what was added, for its row, even when the total stays as it was', async () => {
    const g = await group()
    await ownWrite(g.replica, () => g.spend('Aleks R.', 1000, ['Aleks R.']))
    const { expenses } = g.replica.getSnapshot()
    expect([...(ownChange(g.replica.group, 'balance')?.added ?? [])]).toEqual([expenses.find((e) => e.money?.amountMinor === 1000)?.id])
    expect(ownChange(g.replica.group, 'balance')?.total).toEqual(balanceTotal(g.replica.getSnapshot(), g.me))
  })

  it('an expense removed and put back before the balance shows is not new; one added after it is', async () => {
    const g = await group()
    await ownWrite(g.replica, () => g.spend('Aleks R.', 1000, ['Aleks R.']))
    forgetOwnChange(g.replica.group, 'balance')
    const own = g.replica.getSnapshot().expenses.find((e) => e.money?.amountMinor === 1000)?.id ?? ''
    await ownWrite(g.replica, () => g.replica.removeExpense(own))
    await ownWrite(g.replica, () => g.replica.restoreExpense(own, { amountMinor: 1000, payers: [{ member: g.me, amountMinor: 1000 }], split: { kind: 'equal', members: [g.me] }, description: 'Dinner', date: '2026-03-07' }))
    expect(ownChange(g.replica.group, 'balance')?.added).toEqual(new Set())
    await ownWrite(g.replica, () => g.spend('Aleks R.', 500, ['Aleks R.']))
    expect(ownChange(g.replica.group, 'balance')?.added.size).toBe(1)
  })

  it('keeps a change of side that leaves the figure as it was', async () => {
    const g = await group()
    await ownWrite(g.replica, () => g.spend('Theo B.', 7200, ['Aleks R.', 'Theo B.']))
    expect(balanceTotal(g.replica.getSnapshot(), g.me)).toEqual({ label: 'Overall, you owe', figure: '18.00' })
    expect(ownChange(g.replica.group, 'balance')?.total).toEqual({ label: 'Overall, you’re owed', figure: '18.00' })
  })

  it('an empty group said no words, and 0.00', async () => {
    const g = await testGroup('Aleks R.', 'EUR', 'Lisbon, March', seed++)
    await g.member('Theo B.')
    await ownWrite(g.replica, () => g.spend('Aleks R.', 3600, ['Aleks R.', 'Theo B.']))
    expect(ownChange(g.replica.group, 'balance')?.total).toEqual({ label: null, figure: '0.00' })
  })

  it('keeps nothing for a write that was refused, and passes the refusal on', async () => {
    const g = await group()
    await expect(ownWrite(g.replica, () => Promise.reject(new Error('refused')))).rejects.toThrow('refused')
    expect(ownChange(g.replica.group, 'balance')).toBeUndefined()
  })

  it('a payment confirmed on the balance still has its line to draw in History', async () => {
    const g = await group()
    const theo = await otherPhone(phoneOf(g), g.id('Theo B.'), 11)
    const payment = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    const mine = await otherPhone(theo, g.me, 12)
    const gone = showingScreen(g.replica.group, 'balance')
    await ownWrite(mine.replica, () => mine.replica.confirmPayment(payment))
    gone()
    expect(ownChange(g.replica.group, 'balance')).toBeUndefined()
    expect([...(ownChange(g.replica.group, 'history')?.settled ?? [])]).toEqual([payment])
  })
})
