import { describe, expect, it } from 'vitest'
import { balanceObligation } from '../obligation.ts'
import { skiHouse, type TestGroup, testGroup } from '../testing/group.ts'
import { auditScreen, planScreen } from './plan-model.ts'

const ME = 'Aleks R.'

const planOf = (g: TestGroup) => {
  const view = g.replica.getSnapshot()
  return planScreen(view, g.me, balanceObligation(view, g.me))
}

// Flat 4B (09-settle-nothing-to-simplify): I owe Maya 12.40 and Jonas owes Maya 8.00.
async function flat() {
  const g = await testGroup(ME, 'EUR', 'Flat 4B')
  for (const name of ['Maya O.', 'Jonas K.']) await g.member(name)
  await g.spend('Maya O.', 2480, [ME, 'Maya O.'])
  await g.spend('Maya O.', 1600, ['Jonas K.', 'Maya O.'])
  return g
}

describe('planScreen: the action view (09-settle-1-action-view)', () => {
  it('my payment: who to pay, the amount, and the button that repeats it (assertion 04)', async () => {
    const s = planOf(await skiHouse(ME))
    expect(s.title).toBe('Ski house, Jan')
    expect(s.move?.payments.map((p) => [p.words, p.amount])).toEqual([['Pay Nkem A.', '22.20']])
    expect(s.move?.payments[0]?.from.initial).toBe('Y')
    expect(s.move?.payments[0]?.to.initial).toBe('N')
    expect(s.command).toMatchObject({ words: 'I’ve sent Nkem', amount: '22.20' })
    expect(s.command?.signal).toBeDefined()
    expect(s.note).toBe('Chit doesn’t move money. Nkem confirms when it arrives.')
  })

  it('the count block compares the plan with the direct way, counts as figures (DESIGN §6)', async () => {
    const g = await skiHouse(ME)
    const { plan } = g.replica.getSnapshot()
    expect(plan.transfers.length).toBeLessThan(plan.direct)
    expect(planOf(g).count).toEqual([{ figure: String(plan.transfers.length), count: 'now' }, ' payments settle the whole group, instead of ', { figure: String(plan.direct), count: 'before' }])
    expect(planOf(g).audit).toBe(true)
  })

  it('says why the money goes to someone I never shared an expense with, and what it replaces', async () => {
    const s = planOf(await skiHouse(ME))
    expect(s.move?.why).toEqual({
      title: 'Why Nkem, when you never shared an expense?',
      body: ['You owe ', { figure: '22.20' }, ' overall and Nkem is owed exactly ', { figure: '22.20' }, ', so one payment settles you both.'],
      replaces: 'It replaces your five balances with Priya, Theo, Inés, Maya and Jonas.',
    })
  })

  it('the others: every payment that is not mine, direction in words (assertion 08), never signalled', async () => {
    const g = await skiHouse(ME)
    const s = planOf(g)
    const view = g.replica.getSnapshot()
    const others = view.plan.transfers.filter((d) => d.from !== g.me)
    expect(s.others?.label).toBe(`The other ${['', 'one', 'two', 'three', 'four'][others.length]}`)
    expect(s.others?.aside).toBe('Not yours to do')
    expect(s.others?.rows).toHaveLength(others.length)
    for (const row of s.others?.rows ?? []) expect(row.words).toMatch(/^\S+ pays \S+$/)
    expect(s.others?.rows.map((r) => r.amount)).toEqual(others.map((d) => (d.amountMinor / 100).toFixed(2)))
  })

  it('a payment to me among the others says “pays you”', async () => {
    const g = await testGroup(ME)
    for (const name of ['Inés R.', 'Theo B.']) await g.member(name)
    await g.spend(ME, 2000, [ME, 'Inés R.'])
    await g.spend('Theo B.', 1000, ['Inés R.', 'Theo B.'])
    const s = planOf(g)
    expect(s.move).toBeNull()
    expect(s.command).toBeNull()
    expect(s.others?.rows.map((r) => r.words)).toContain('Inés pays you')
  })

  it('no why when the plan pays my debts as they stand', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    expect(planOf(g).move?.why).toBeNull()
  })

  it('asks “Why Nkem?” without “never shared” when we did share an expense that netted out', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Nkem A.']) await g.member(name)
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend('Nkem A.', 3600, ['Theo B.', 'Nkem A.'])
    await g.spend(ME, 1000, [ME, 'Nkem A.'])
    await g.spend('Nkem A.', 1000, [ME, 'Nkem A.'])
    expect(planOf(g).move?.why?.title).toBe('Why Nkem?')
    expect(planOf(g).move?.why?.replaces).toBe('It replaces your balance with Theo.')
  })
})

describe('planScreen: claiming (09-settle-1 → -2)', () => {
  it('the button carries the payment it claims', async () => {
    const g = await skiHouse(ME)
    expect(planOf(g).claim).toEqual({ to: g.id('Nkem A.'), amountMinor: 2220 })
  })

  it('with several payments from me, one at a time, largest first: the button claims that one', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Priya S.', 'Inés R.']) await g.member(name)
    await g.spend('Inés R.', 6000, [ME, 'Inés R.'])
    await g.spend('Theo B.', 4000, ['Inés R.', 'Theo B.'])
    await g.spend('Priya S.', 2000, ['Inés R.', 'Priya S.'])
    const s = planOf(g)
    expect(s.move?.payments.map((p) => [p.words, p.amount])).toEqual([
      ['Pay Theo B.', '20.00'],
      ['Pay Priya S.', '10.00'],
    ])
    expect(s.command).toMatchObject({ words: 'I’ve sent Theo', amount: '20.00' })
    expect(s.claim).toEqual({ to: g.id('Theo B.'), amountMinor: 2000 })
    await g.replica.claimPayment({ to: g.id('Theo B.'), amountMinor: 2000 })
    expect(planOf(g).command).toMatchObject({ words: 'I’ve sent Priya', amount: '10.00' })
  })

  it('what I already said I sent is not asked again', async () => {
    const g = await skiHouse(ME)
    await g.replica.claimPayment({ to: g.id('Nkem A.'), amountMinor: 2220 })
    const s = planOf(g)
    expect(s.move).toBeNull()
    expect(s.command).toBeNull()
  })
})

describe('planScreen: nothing to simplify (09-settle-nothing-to-simplify)', () => {
  it('the count block says so in the same slot, and the audit link is absent', async () => {
    const g = await flat()
    const { plan } = g.replica.getSnapshot()
    expect(plan.transfers.length).toBe(plan.direct)
    const s = planOf(g)
    expect(s.count).toEqual(['Nothing to simplify: one payment was always going to settle you.'])
    expect(s.audit).toBe(false)
    expect(s.move?.payments.map((p) => [p.words, p.amount])).toEqual([['Pay Maya O.', '12.40']])
    expect(s.others).toMatchObject({ label: 'The other one', rows: [{ words: 'Jonas pays Maya', amount: '8.00' }] })
    expect(s.command).toMatchObject({ words: 'I’ve sent Maya', amount: '12.40' })
  })

  it('with nothing asked of me, the count speaks for everyone', async () => {
    const g = await testGroup(ME)
    for (const name of ['Maya O.', 'Jonas K.']) await g.member(name)
    await g.spend('Maya O.', 1600, ['Jonas K.', 'Maya O.'])
    const s = planOf(g)
    expect(s.count).toEqual(['Nothing to simplify: these payments were always going to settle everyone.'])
    expect(s.others?.label).toBe('Payments')
  })

  it('everyone square: the count says so, and nothing else shows', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    const s = planOf(g)
    expect(s.count).toEqual(['Everyone is square.'])
    expect(s.move).toBeNull()
    expect(s.others).toBeNull()
    expect(s.audit).toBe(false)
  })
})

describe('auditScreen: every position (09-settle-audit-2-every-position)', () => {
  it('lists who owes overall, me first, then who is owed, largest first, then who is square', async () => {
    const g = await skiHouse(ME)
    await g.member('Hanna L.')
    const s = auditScreen(g.replica.getSnapshot(), g.me)
    expect(s.owe.rows[0]).toMatchObject({ name: 'You', line: 'You owe overall', amount: '22.20' })
    expect(s.owe.rows.slice(1).map((r) => [r.name, r.line, r.amount])).toEqual([
      ['Inés R.', 'Owes overall', '35.00'],
      ['Jonas K.', 'Owes overall', '32.20'],
      ['Maya O.', 'Owes overall', '15.00'],
    ])
    expect(s.owed.rows.map((r) => [r.name, r.line, r.amount])).toEqual([
      ['Priya S.', 'Is owed overall', '64.20'],
      ['Nkem A.', 'Is owed overall', '22.20'],
      ['Theo B.', 'Is owed overall', '18.00'],
    ])
    expect(s.square.map((r) => [r.name, r.line, r.amount])).toEqual([['Hanna L.', 'Square', '0.00']])
    expect(s.owe.total).toBe('104.40')
    expect(s.owed.total).toBe('104.40')
    expect(s.check).toEqual(['Owed and owing both come to ', { figure: '104.40' }])
  })

  it('counts the plan’s payments in the intro', async () => {
    const g = await skiHouse(ME)
    const n = g.replica.getSnapshot().plan.transfers.length
    const s = auditScreen(g.replica.getSnapshot(), g.me)
    expect(s.intro).toBe(`What each person owes or is owed overall, before any payment. The ${['', 'one', 'two', 'three', 'four', 'five'][n]} payments move exactly these amounts.`)
  })

  it('I am owed overall: “You’re owed overall”', async () => {
    const g = await testGroup(ME)
    await g.member('Inés R.')
    await g.spend(ME, 2000, [ME, 'Inés R.'])
    const s = auditScreen(g.replica.getSnapshot(), g.me)
    expect(s.owed.rows[0]).toMatchObject({ name: 'You', line: 'You’re owed overall', amount: '10.00' })
    expect(s.intro).toBe('What each person owes or is owed overall, before any payment. The one payment moves exactly these amounts.')
  })
})
