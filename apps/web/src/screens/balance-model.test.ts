import { describe, expect, it } from 'vitest'
import { initials } from '../format.ts'
import { balanceObligation } from '../obligation.ts'
import { testGroup } from '../testing/group.ts'
import { balanceScreen } from './balance-model.ts'

const ME = 'Aleks R.'

// Screen 03's figures: Inés owes 103.90, Maya 42.50, and I owe Theo 18.00.
async function lisbon() {
  const g = await testGroup(ME)
  for (const name of ['Maya O.', 'Inés R.', 'Theo B.']) await g.member(name)
  await g.spend(ME, 20780, [ME, 'Inés R.'], 'Groceries')
  await g.spend(ME, 8500, [ME, 'Maya O.'], 'Cleaning')
  await g.spend('Theo B.', 3600, [ME, 'Theo B.'], 'Taxi to Alfama')
  return g
}

const screenOf = (g: Awaited<ReturnType<typeof testGroup>>) => {
  const view = g.replica.getSnapshot()
  return balanceScreen(view, g.me, balanceObligation(view, g.me))
}

describe('balanceScreen', () => {
  it('puts my move first, then what I am owed, largest first', async () => {
    const s = screenOf(await lisbon())
    expect(s.rows.map((r) => [r.name, r.amount, r.meta])).toEqual([
      ['Theo B.', '18.00', 'YOU OWE — YOUR MOVE'],
      ['Inés R.', '103.90', 'OWES YOU · 1 ENTRY'],
      ['Maya O.', '42.50', 'OWES YOU · 1 ENTRY'],
    ])
  })

  it('gives the signal only to the rows the obligation names', async () => {
    const s = screenOf(await lisbon())
    expect(s.rows.map((r) => r.signal !== undefined)).toEqual([true, false, false])
    expect(s.command?.words).toBe('PAY THEO 18.00')
    expect(s.command?.signal).toBe(s.rows[0]?.signal)
  })

  it('has no signal anywhere when nothing is mine to do (assertion 05)', async () => {
    const g = await testGroup(ME)
    await g.member('Inés R.')
    await g.spend(ME, 20780, [ME, 'Inés R.'])
    const s = screenOf(g)
    expect(s.command).toBeNull()
    expect(s.summary).toBeNull()
    expect(s.rows.every((r) => r.signal === undefined)).toBe(true)
  })

  it('totals my net position in the hero, with direction in the label (assertion 08)', async () => {
    const s = screenOf(await lisbon())
    expect(s.hero).toEqual({ label: 'OWED TO YOU, IN TOTAL', glyph: '€', amount: '128.40' })
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    expect(screenOf(g).hero.label).toBe('YOU OWE, IN TOTAL')
    expect(screenOf(g).hero.amount).toBe('18.00')
  })

  it('reads 0.00 owed to you when everyone is square (screen 21)', async () => {
    const g = await testGroup(ME)
    expect(screenOf(g).hero).toEqual({ label: 'OWED TO YOU, IN TOTAL', glyph: '€', amount: '0.00' })
  })

  it('counts the entries between me and each person', async () => {
    const g = await lisbon()
    await g.spend('Inés R.', 1000, [ME, 'Inés R.'], 'Coffee')
    await g.spend('Inés R.', 1000, ['Inés R.', 'Maya O.'], 'Not mine')
    expect(screenOf(g).rows.find((r) => r.name === 'Inés R.')?.meta).toBe('OWES YOU · 2 ENTRIES')
  })

  it('lists the three expenses added last, newest first, naming the payer', async () => {
    const g = await lisbon()
    await g.spend('Maya O.', 1100, [ME, 'Maya O.'], 'Tram')
    expect(screenOf(g).recent.map((r) => [r.description, r.payer, r.amount])).toEqual([
      ['Tram', 'Maya O.', '11.00'],
      ['Taxi to Alfama', 'Theo B.', '36.00'],
      ['Cleaning', 'you', '85.00'],
    ])
  })

  it('leaves out a removed expense', async () => {
    const g = await lisbon()
    const last = g.replica.getSnapshot().expenses.find((e) => e.words?.description === 'Taxi to Alfama')
    await g.replica.removeExpense(last?.id ?? '')
    expect(screenOf(g).recent.map((r) => r.description)).toEqual(['Cleaning', 'Groceries'])
  })

  it('collapses four debts to one summary row, and the rows go back to ink (assertion 03)', async () => {
    const g = await testGroup(ME)
    const others = ['Theo B.', 'Priya N.', 'Jonas K.', 'Nkem A.']
    for (const name of others) await g.member(name)
    for (const name of others) await g.spend(name, 1000, [ME, name])
    const s = screenOf(g)
    expect(s.summary).toMatchObject({ name: 'SETTLE 4 DEBTS', meta: 'YOU OWE — YOUR MOVE', amount: '20.00' })
    expect(s.summary?.signal).toBeDefined()
    expect(s.rows.every((r) => r.signal === undefined && r.meta === 'YOU OWE')).toBe(true)
    expect(s.command?.words).toBe('SETTLE 4 DEBTS 20.00')
  })

  // DESIGN §10.21: member order is the View's, which is member id order.
  const othersInOrder = (g: Awaited<ReturnType<typeof testGroup>>) =>
    g.replica.getSnapshot().members.filter((m) => m.id !== g.me).map((m) => initials(m.name))
  const texts = (g: Awaited<ReturnType<typeof testGroup>>) => screenOf(g).chips.map((c) => ('more' in c ? `+${c.more}` : c.text))

  it('shows every other member when there are three or fewer, then me', async () => {
    const g = await lisbon()
    expect(screenOf(g).chips.map(({ key: _, ...chip }) => chip)).toEqual([
      ...othersInOrder(g).map((text) => ({ text, me: false })),
      { text: 'YO', me: true },
    ])
  })

  it('shows the first three in member order and a count above three, me always last', async () => {
    const g = await lisbon()
    await g.member('Nkem A.')
    expect(texts(g)).toEqual([...othersInOrder(g).slice(0, 3), '+1', 'YO'])
    for (const name of ['Sam W.', 'Aline D.', 'Jonas K.', 'Priya N.']) await g.member(name)
    expect(texts(g)).toEqual([...othersInOrder(g).slice(0, 3), '+5', 'YO'])
  })
})

describe('balanceScreen: empty states (screen 21)', () => {
  it('nothing added yet: adding the first one is the yellow command, alone', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    const s = screenOf(g)
    expect(s.state).toBe('empty')
    expect(s.command?.words).toBe('ADD THE FIRST ONE')
    expect(s.add).toBeNull()
    expect(s.rows).toEqual([])
  })

  it('everyone square: no signal, and the command is ADD AN EXPENSE, outlined (DESIGN §10.40)', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    const s = screenOf(g)
    expect(s.state).toBe('square')
    expect(s.command).toBeNull()
    expect(s.add).toBe('ADD AN EXPENSE')
    expect(s.hero.amount).toBe('0.00')
  })

  it('I am square but others are not: an ordinary screen, not "everyone’s square"', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.member('Maya O.')
    await g.spend('Theo B.', 1000, ['Theo B.', 'Maya O.'])
    const s = screenOf(g)
    expect(s.state).toBe('open')
    expect(s.add).toBe('ADD')
  })
})
