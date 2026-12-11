import { describe, expect, it } from 'vitest'
import { balanceObligation, confirmObligation, type GroupEntry, groupNeed, groupsObligation, screenObligation } from './obligation.ts'
import { meet, otherPhone, phoneOf, skiHouse, testGroup, withContested } from './testing/group.ts'

const ME = 'Aleks R.'
// Each group its own seed, so each gets its own id.
let seed = 100

describe('balanceObligation: the balance screen’s one next money move (assertion 01)', () => {
  it('is nothing in a group with no expenses: adding is not a money move (DESIGN §4)', async () => {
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

  it('names one person and the amount when the plan has me pay what I owe them (assertion 04)', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    expect(obligation).toMatchObject({ words: 'Pay Theo', amount: '18.00', region: [g.id('Theo B.')] })
  })

  it('counts and sums two or three debts the plan pays as they stand: one region of rows', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Priya N.', 'Jonas K.']) await g.member(name)
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend('Priya N.', 12840, [ME, 'Priya N.'])
    const two = balanceObligation(g.replica.getSnapshot(), g.me)
    expect(two).toMatchObject({ words: 'Settle 2 balances', amount: '82.20' })
    // Largest first, as the rows are drawn.
    expect(two?.region).toEqual([g.id('Priya N.'), g.id('Theo B.')])
    await g.spend('Jonas K.', 200, [ME, 'Jonas K.'])
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toMatchObject({ words: 'Settle 3 balances', amount: '83.20' })
  })

  it('moves to one summary row at four debts (assertion 03)', async () => {
    const g = await testGroup(ME)
    const others = ['Theo B.', 'Priya N.', 'Jonas K.', 'Nkem A.']
    for (const name of others) await g.member(name)
    for (const name of others) await g.spend(name, 1000, [ME, name])
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    expect(obligation).toMatchObject({ region: 'summary', words: 'Settle 4 balances', amount: '20.00' })
  })

  it('nets two people’s expenses against each other before deciding', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toBeNull()
  })
})

describe('balanceObligation: my move is what the plan asks of me, its rows the plan’s payments (DESIGN §10.34, ADR-0005 2026-12-11)', () => {
  it('is nothing when I owe someone directly but am owed overall: the plan asks nothing of me', async () => {
    const g = await testGroup(ME)
    for (const name of ['Inés R.', 'Theo B.']) await g.member(name)
    await g.spend(ME, 20780, [ME, 'Inés R.'])
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    const view = g.replica.getSnapshot()
    expect(view.balances.pairwise.some((d) => d.from === g.me)).toBe(true)
    expect(balanceObligation(view, g.me)).toBeNull()
  })

  it('is the plan’s payment to someone I owe nothing directly: one washed row, Pay Nkem', async () => {
    const g = await skiHouse(ME)
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    // Five direct balances (Theo, Priya, Inés, Maya, Jonas); the plan's one payment of 22.20 to Nkem.
    expect(obligation).toMatchObject({ region: [g.id('Nkem A.')], words: 'Pay Nkem', amount: '22.20', balances: 1 })
    expect(obligation?.pays.map((d) => [d.to, d.amountMinor])).toEqual([[g.id('Nkem A.'), 2220]])
  })

  it('is the plan’s payment when it goes to someone else than the one person I owe', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Nkem A.']) await g.member(name)
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend('Nkem A.', 3600, ['Theo B.', 'Nkem A.'])
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    expect(obligation).toMatchObject({ region: [g.id('Nkem A.')], words: 'Pay Nkem', amount: '18.00', balances: 1 })
    expect(obligation?.pays.map((d) => d.to)).toEqual([g.id('Nkem A.')])
  })

  it('is the plan’s payment, not the sum of my debts, when someone also owes me', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Inés R.']) await g.member(name)
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend(ME, 1000, [ME, 'Inés R.'])
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    // I owe Theo 18.00 and Inés owes me 5.00: the plan has me pay 13.00, one payment.
    expect(obligation).toMatchObject({ words: 'Pay Theo', amount: '13.00', balances: 1 })
  })

  it('is the plan’s amounts when it pays the same people as I owe, but not what I owe each', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Priya N.']) await g.member(name)
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend('Priya N.', 12840, [ME, 'Priya N.'])
    await g.spend('Theo B.', 2400, ['Theo B.', 'Priya N.'])
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    // I owe Priya 64.20 and Theo 18.00; the plan has me pay Priya 52.20 and Theo 30.00.
    expect(obligation?.pays.map((d) => d.amountMinor)).toEqual([5220, 3000])
    expect(obligation).toMatchObject({ region: [g.id('Priya N.'), g.id('Theo B.')], words: 'Settle 2 balances', amount: '82.20' })
  })

  it('stays with the plan after a plan payment: square overall, nothing to do', async () => {
    const g = await skiHouse(ME)
    // Nkem records the 22.20 as received, on Nkem's phone; it counts at once (ADR-0004).
    const phone = await otherPhone(phoneOf(g), g.id('Nkem A.'), 900)
    await phone.replica.recordPayment({ from: g.me, amountMinor: 2220 })
    const view = phone.replica.getSnapshot()
    expect(view.balances.pairwise.some((d) => d.from === g.me)).toBe(true)
    expect(balanceObligation(view, g.me)).toBeNull()
  })
})


describe('claims in flight: what I have said I sent is not still my move (ADR-0004)', () => {
  it('a claim in flight for the plan’s payment leaves nothing to pay', async () => {
    const g = await skiHouse(ME)
    await g.replica.claimPayment({ to: g.id('Nkem A.'), amountMinor: 2220 })
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toBeNull()
  })

  it('a smaller claim leaves the rest of the plan’s payment', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.replica.claimPayment({ to: g.id('Theo B.'), amountMinor: 1000 })
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toMatchObject({ amount: '8.00', pays: [{ to: g.id('Theo B.'), amountMinor: 800 }] })
  })

  it('a claim put back counts for nothing: the payment is my move again', async () => {
    const g = await skiHouse(ME)
    const id = await g.replica.claimPayment({ to: g.id('Nkem A.'), amountMinor: 2220 })
    await g.replica.retractPayment(id)
    expect(balanceObligation(g.replica.getSnapshot(), g.me)).toMatchObject({ words: 'Pay Nkem', amount: '22.20' })
  })
})

describe('confirmObligation: the payee’s answer is a money move (DESIGN §4)', () => {
  it('a claim to me in flight asks me whether it arrived', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    const phone = await otherPhone(phoneOf(g), g.id('Theo B.'), 901)
    const id = await phone.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    expect(confirmObligation(phone.replica.getSnapshot(), g.me)).toMatchObject({ payment: id })
    expect(confirmObligation(phone.replica.getSnapshot(), g.id('Theo B.'))).toBeNull()
  })

  it('not once I said it has not arrived yet, and not for a claim held as a possible duplicate', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    const theo = await otherPhone(phoneOf(g), g.id('Theo B.'), 902)
    const id = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    const [mine] = await meet(phoneOf(g), theo)
    await mine.replica.notYetPayment(id)
    expect(confirmObligation(mine.replica.getSnapshot(), g.me)).toBeNull()

    const h = await testGroup(ME, 'EUR', 'Porto', 903)
    await h.member('Theo B.')
    await h.spend(ME, 3600, [ME, 'Theo B.'])
    const theo2 = await otherPhone(phoneOf(h), h.id('Theo B.'), 904)
    await theo2.replica.claimPayment({ to: h.me, amountMinor: 1800 })
    await h.replica.recordPayment({ from: h.id('Theo B.'), amountMinor: 1800 })
    const [mine2] = await meet(phoneOf(h), theo2)
    expect(confirmObligation(mine2.replica.getSnapshot(), h.me)).toBeNull()
  })

  it('the oldest claim first, and it takes the screen’s one move over my own payment (assertion 01)', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Priya S.']) await g.member(name)
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    await g.spend('Priya S.', 10000, [ME, 'Priya S.'])
    const theo = await otherPhone(phoneOf(g), g.id('Theo B.'), 905)
    const first = await theo.replica.claimPayment({ to: g.me, amountMinor: 1000 })
    await theo.replica.claimPayment({ to: g.me, amountMinor: 800 })
    const view = theo.replica.getSnapshot()
    expect(balanceObligation(view, g.me)).not.toBeNull()
    const o = screenObligation(view, g.me)
    expect(o.confirm?.payment).toBe(first)
    expect(o.pay).toBeNull()
  })
})

const entryOf = async (name: string, build: (g: Awaited<ReturnType<typeof testGroup>>) => Promise<void>): Promise<GroupEntry> => {
  seed += 1
  const g = await testGroup(ME, 'EUR', name, seed)
  await build(g)
  return { group: g.replica.group, view: g.replica.getSnapshot(), me: g.me }
}

const owing = (name: string, minor: number) =>
  entryOf(name, async (g) => {
    await g.member('Nkem A.')
    await g.spend('Nkem A.', minor * 2, [ME, 'Nkem A.'])
  })

describe('groupNeed: what a group asks of me (DESIGN §10.32)', () => {
  it('confirm when a claim to me waits for my answer; sent when what I owe is on its way', async () => {
    const g = await testGroup(ME, 'EUR', 'Lisbon', 906)
    await g.member('Theo B.')
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    const phone = await otherPhone(phoneOf(g), g.id('Theo B.'), 907)
    await phone.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    expect(groupNeed(phone.replica.getSnapshot(), g.me)).toBe('confirm')
    expect(groupNeed(phone.replica.getSnapshot(), g.id('Theo B.'))).toBe('sent')
  })

  it('owe when I owe anyone; owed when only owed; square when neither; empty with nothing added', async () => {
    const owe = await owing('Ski house, Jan', 1000)
    expect(groupNeed(owe.view, owe.me)).toBe('owe')
    const owed = await entryOf('Flat 4', async (g) => {
      await g.member('Inés R.')
      await g.spend(ME, 2000, [ME, 'Inés R.'])
    })
    expect(groupNeed(owed.view, owed.me)).toBe('owed')
    const square = await entryOf('Porto', async (g) => {
      await g.member('Inés R.')
      await g.spend(ME, 2000, [ME, 'Inés R.'])
      await g.spend('Inés R.', 2000, [ME, 'Inés R.'])
    })
    expect(groupNeed(square.view, square.me)).toBe('square')
    const empty = await entryOf('New', async (g) => {
      await g.member('Inés R.')
    })
    expect(groupNeed(empty.view, empty.me)).toBe('empty')
  })

  it('owed, not owe, where I owe someone directly but the plan asks nothing of me (DESIGN §10.34)', async () => {
    const e = await entryOf('Porto', async (g) => {
      for (const name of ['Inés R.', 'Theo B.']) await g.member(name)
      await g.spend(ME, 20780, [ME, 'Inés R.'])
      await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    })
    expect(groupNeed(e.view, e.me)).toBe('owed')
  })

  it('the dark card wins: a contested group where I also owe is contested', async () => {
    const owe = await owing('Ski house, Jan', 1000)
    expect(groupNeed(withContested(owe.view), owe.me)).toBe('contested')
  })
})

describe('groupsObligation: yellow and clay at group level (DESIGN §10.32–34)', () => {
  it('lists owing groups largest first as the region, and contested groups apart', async () => {
    const small = await owing('Bristol', 500)
    const big = await owing('Ski house, Jan', 8220)
    const lisbonOwe = await owing('Lisbon, March', 100)
    const lisbon = { ...lisbonOwe, view: withContested(lisbonOwe.view) }
    const o = groupsObligation([small, lisbon, big])
    expect(o.owe).toEqual([big.group, small.group])
    expect(o.region).toEqual([big.group, small.group])
    expect(o.contested).toEqual([lisbon.group])
  })

  it('collapses to the summary row at four owing groups (assertion 03 at group level)', async () => {
    const groups = await Promise.all(['A', 'B', 'C', 'D'].map((n, i) => owing(n, 100 + i)))
    expect(groupsObligation(groups.slice(0, 3)).region).toHaveLength(3)
    expect(groupsObligation(groups).region).toBe('summary')
  })
})
