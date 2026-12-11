import type { ResolveChoice, Side, View } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { balanceObligation } from '../obligation.ts'
import { skiHouse, type TestGroup, testGroup } from '../testing/group.ts'
import { balanceScreen } from './balance-model.ts'
import { historyScreen } from './history-model.ts'

const ME = 'Aleks R.'

// 05-balance-four-people's figures: Inés owes 103.90, Maya 42.50, and I owe Theo 18.00.
async function lisbon() {
  const g = await testGroup(ME)
  for (const name of ['Maya O.', 'Inés R.', 'Theo B.']) await g.member(name)
  await g.spend(ME, 20780, [ME, 'Inés R.'], 'Groceries')
  await g.spend(ME, 8500, [ME, 'Maya O.'], 'Cleaning')
  await g.spend('Theo B.', 3600, [ME, 'Theo B.'], 'Taxi to Alfama')
  return g
}

const screenOfView = (view: View, g: TestGroup) => balanceScreen(view, g.me, balanceObligation(view, g.me))
const screenOf = (g: TestGroup) => screenOfView(g.replica.getSnapshot(), g)

// Four people I owe: Theo 5.00, Priya 10.00, Jonas 15.00, Nkem 20.00.
async function fourDebts() {
  const g = await testGroup(ME)
  const others = ['Theo B.', 'Priya N.', 'Jonas K.', 'Nkem A.']
  for (const name of others) await g.member(name)
  for (const [i, name] of others.entries()) await g.spend(name, 1000 * (i + 1), [ME, name])
  return g
}

// First names of the given people in the View's member order (member id order).
const inMemberOrder = (g: TestGroup, names: readonly string[]): string[] =>
  g.replica
    .getSnapshot()
    .members.filter((m) => names.includes(m.name))
    .map((m) => m.name.split(' ')[0] ?? '')

// I owe Theo 18.00 and nothing else: the plan pays it as it stands.
async function theo() {
  const g = await testGroup(ME)
  await g.member('Theo B.')
  await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
  return g
}

describe('balanceScreen: who owes whom', () => {
  it('my move is washed rows that say which way the money goes (assertion 08)', async () => {
    const s = screenOf(await theo())
    expect(s.owe?.label).toBe('You owe')
    expect(s.owe?.aside).toBe('Your move')
    expect(s.owe?.rows.map((r) => [r.name, r.line, r.amount, r.signal !== undefined])).toEqual([['Theo B.', 'You owe Theo', '18.00', true]])
    expect(s.owe?.summary).toBeNull()
  })

  it('what I am owed is a quiet list, largest first, never signalled (assertion 05)', async () => {
    const s = screenOf(await lisbon())
    expect(s.owed?.rows.map((r) => [r.name, r.line, r.amount, r.signal])).toEqual([
      ['Inés R.', 'Owes you', '103.90', undefined],
      ['Maya O.', 'Owes you', '42.50', undefined],
    ])
    expect(s.owed?.aside).toBeNull()
    expect(s.owed?.compact).toBe(false)
  })

  it('the button repeats the row: words, person and amount (assertion 04)', async () => {
    const s = screenOf(await theo())
    expect(s.move).toMatchObject({ words: 'Pay Theo', amount: '18.00' })
    expect(s.move?.signal).toBe(s.owe?.rows[0]?.signal)
    expect(s.add).toBe('Add')
  })

  it('counts my moves in words for two and three', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Priya S.']) await g.member(name)
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend('Priya S.', 12840, [ME, 'Priya S.'])
    const s = screenOf(g)
    expect(s.owe?.aside).toBe('Your two moves')
    expect(s.owe?.rows.map((r) => r.name)).toEqual(['Priya S.', 'Theo B.'])
    expect(s.owe?.rows.every((r) => r.signal !== undefined)).toBe(true)
    expect(s.move).toMatchObject({ words: 'Settle 2 balances', amount: '82.20' })
  })

  it('at four debts one summary row carries the wash; the rows behind it are neutral (assertion 03)', async () => {
    const s = screenOf(await fourDebts())
    expect(s.owe?.label).toBe('Your debts')
    expect(s.owe?.aside).toBe('4 people')
    expect(s.owe?.summary).toMatchObject({ title: 'Settle 4 balances', line: ['You owe each of them'], amount: '50.00' })
    expect(s.owe?.summary?.signal).toBeDefined()
    expect(s.owe?.rows).toHaveLength(4)
    expect(s.owe?.rows.every((r) => r.signal === undefined)).toBe(true)
    expect(s.owe?.rows.map((r) => [r.name, r.amount])).toEqual([
      ['Nkem A.', '20.00'],
      ['Jonas K.', '15.00'],
      ['Priya N.', '10.00'],
      ['Theo B.', '5.00'],
    ])
    expect(s.owe?.showAll).toBe('Show all 4: Nkem, Jonas, Priya, Theo')
    expect(s.move).toMatchObject({ words: 'Settle 4 balances', amount: '50.00' })
    expect(s.move?.signal).toBe(s.owe?.summary?.signal)
  })
})

describe('balanceScreen: my move is the plan’s payment (DESIGN §10.34, ADR-0005 2026-12-07)', () => {
  it('owing someone directly while owed overall: plain rows, no move, no wash anywhere', async () => {
    const s = screenOf(await lisbon())
    expect(s.move).toBeNull()
    expect(s.owe?.label).toBe('You owe')
    expect(s.owe?.aside).toBeNull()
    expect(s.owe?.summary).toBeNull()
    expect(s.owe?.rows.map((r) => [r.line, r.amount, r.signal])).toEqual([['You owe Theo', '18.00', undefined]])
  })

  it('the plan’s payment to Nkem is the one washed row; every balance it replaces folds behind it, plain', async () => {
    const s = screenOf(await skiHouse(ME))
    expect(s.owe?.label).toBe('Your debts')
    expect(s.owe?.aside).toBe('5 people')
    expect(s.owe?.summary).toMatchObject({ title: 'Settle 5 balances', line: ['One payment of ', { figure: '22.20' }, ' to Nkem clears all five'], amount: '22.20' })
    expect(s.owe?.rows.map((r) => [r.name, r.line, r.amount, r.signal])).toEqual([
      ['Priya S.', 'You owe Priya', '64.20', undefined],
      ['Theo B.', 'You owe Theo', '18.00', undefined],
      ['Inés R.', 'Owes you', '35.00', undefined],
      ['Maya O.', 'Owes you', '15.00', undefined],
      ['Jonas K.', 'Owes you', '10.00', undefined],
    ])
    expect(s.owe?.showAll).toBe('Show all 5: Priya, Theo, Inés, Maya, Jonas')
    expect(s.owe?.fold).toBe('Fold into one payment')
    // The people who owe me are behind the summary, not a second list.
    expect(s.owed).toBeNull()
    expect(s.move).toMatchObject({ words: 'Settle 5 balances', amount: '22.20' })
    expect(s.move?.signal).toBe(s.owe?.summary?.signal)
  })

  it('one balance replaced by a payment to someone else: “clears it”', async () => {
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Nkem A.']) await g.member(name)
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend('Nkem A.', 3600, ['Theo B.', 'Nkem A.'])
    const s = screenOf(g)
    expect(s.owe?.summary).toMatchObject({ title: 'Settle 1 balance', line: ['One payment of ', { figure: '18.00' }, ' to Nkem clears it'] })
    expect(s.owe?.aside).toBe('1 person')
  })

  it('the plan’s payments to two people name both, and the button sums them', async () => {
    // I owe 30.00 overall; Theo is owed 20.00 and Priya 10.00, and no smaller part settles.
    const g = await testGroup(ME)
    for (const name of ['Theo B.', 'Priya S.', 'Inés R.']) await g.member(name)
    await g.spend('Inés R.', 6000, [ME, 'Inés R.'])
    await g.spend('Theo B.', 4000, ['Inés R.', 'Theo B.'])
    await g.spend('Priya S.', 2000, ['Inés R.', 'Priya S.'])
    const view = g.replica.getSnapshot()
    const pays = view.plan.transfers.filter((d) => d.from === g.me)
    expect(pays).toHaveLength(2)
    const s = screenOf(g)
    expect(s.owe?.summary).toMatchObject({ title: 'Settle 1 balance', line: ['Two payments, to Theo and Priya, clear it'], amount: '30.00' })
    expect(s.owe?.fold).toBe('Fold into one row')
  })
})

describe('balanceScreen: quiet lists', () => {
  it('has no signal anywhere when nothing is mine to do (assertion 05)', async () => {
    const g = await testGroup(ME)
    await g.member('Inés R.')
    await g.spend(ME, 20780, [ME, 'Inés R.'])
    const s = screenOf(g)
    expect(s.move).toBeNull()
    expect(s.owe).toBeNull()
    expect(s.owed?.rows.every((r) => r.signal === undefined)).toBe(true)
  })

  it('counts the people who owe me from three, and lists them compactly from four', async () => {
    const g = await testGroup(ME)
    const others = ['Inés R.', 'Maya O.', 'Jonas K.', 'Sam W.']
    for (const name of others) await g.member(name)
    for (const name of others.slice(0, 3)) await g.spend(ME, 2000, [ME, name])
    expect(screenOf(g).owed).toMatchObject({ aside: '3 people', compact: false })
    await g.spend(ME, 2000, [ME, 'Sam W.'])
    const owed = screenOf(g).owed
    expect(owed).toMatchObject({ aside: '4 people', compact: true })
    // Inline after the name, so lower case (06-add-expense-saved-2).
    expect(owed?.rows[0]?.line).toBe('owes you')
  })

  it('names the people with nothing between us in one settled line', async () => {
    const g = await lisbon()
    for (const name of ['Sam W.', 'Nkem A.', 'Hanna L.']) await g.member(name)
    const three = inMemberOrder(g, ['Sam W.', 'Nkem A.', 'Hanna L.'])
    const settled = screenOf(g).settled
    expect(settled?.words).toBe(`${three[0]}, ${three[1]} and ${three[2]}: settled, nothing between you`)
    expect(settled?.faces.map((f) => f.initial)).toEqual(three.map((n) => n.slice(0, 1)))
    await g.member('Ola K.')
    await g.member('Ben T.')
    const five = inMemberOrder(g, ['Sam W.', 'Nkem A.', 'Hanna L.', 'Ola K.', 'Ben T.'])
    expect(screenOf(g).settled).toMatchObject({ more: 1, words: `${five.slice(0, 4).join(', ')} and ${five[4]}: settled, nothing between you` })
  })

  it('has no settled line when nobody is settled with me', async () => {
    expect(screenOf(await lisbon()).settled).toBeNull()
  })
})

describe('balanceScreen: the hero', () => {
  it('totals my net position, direction in the label (assertion 08)', async () => {
    expect(screenOf(await lisbon()).hero).toEqual({ label: 'Overall, you’re owed', glyph: '€', amount: '128.40', note: null })
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    expect(screenOf(g).hero).toMatchObject({ label: 'Overall, you owe', amount: '18.00' })
  })

  it('says under the figure what is on its way, and what has not been seen to arrive (09-settle-2, 09-never-arrived-3)', async () => {
    const g = await theo()
    const id = await g.replica.claimPayment({ to: g.id('Theo B.'), amountMinor: 1800 })
    expect(screenOf(g).hero).toMatchObject({ label: 'Overall, you owe', amount: '18.00', note: 'All of it is on its way to Theo' })
    expect(screenOf(g).move).toBeNull()
    await g.replica.retractPayment(id)
    await g.replica.claimPayment({ to: g.id('Theo B.'), amountMinor: 1000 })
    expect(screenOf(g).hero?.note).toBe('Some of it is on its way to Theo')
  })

  it('groups thousands (DESIGN §3 Long content)', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend(ME, 25690000, [ME, 'Theo B.'])
    expect(screenOf(g).hero?.amount).toBe('128,450.00')
  })
})

describe('balanceScreen: the group header', () => {
  const others = (g: TestGroup) => g.replica.getSnapshot().members.filter((m) => m.id !== g.me)

  it('shows the others’ initials, not mine, and counts them in words', async () => {
    const g = await lisbon()
    const { members } = screenOf(g)
    expect(members.faces.map((f) => f.initial)).toEqual(others(g).map((m) => m.name.slice(0, 1)))
    expect(members.more).toBe(0)
    expect(members.words).toBe('You and three friends')
  })

  it('shows four circles and +N past four (DESIGN §3 Spacing)', async () => {
    const g = await lisbon()
    await g.member('Nkem A.')
    expect(screenOf(g).members).toMatchObject({ more: 0, words: 'You and four friends' })
    await g.member('Sam W.')
    expect(screenOf(g).members.faces).toHaveLength(4)
    expect(screenOf(g).members).toMatchObject({ more: 1, words: 'You and five friends' })
    for (const name of ['A1', 'A2', 'A3', 'A4', 'A5']) await g.member(name)
    expect(screenOf(g).members).toMatchObject({ more: 6, words: 'You and 10 friends' })
  })

  it('says one friend, or just you', async () => {
    const g = await testGroup(ME)
    expect(screenOf(g).members.words).toBe('Just you')
    await g.member('Theo B.')
    expect(screenOf(g).members.words).toBe('You and one friend')
  })

  it('gives each member a person colour by member order, the same for everyone who sees them', async () => {
    const g = await lisbon()
    const view = g.replica.getSnapshot()
    const colours = screenOf(g).members.faces.map((f) => f.colour)
    const expected = view.members.flatMap((m, i) => (m.id === g.me ? [] : [(i % 9) + 1]))
    expect(colours).toEqual(expected)
  })
})

describe('balanceScreen: Recent', () => {
  it('lists the three expenses added last, newest first, with who paid', async () => {
    const g = await lisbon()
    await g.spend('Maya O.', 1100, [ME, 'Maya O.'], 'Tram')
    expect(screenOf(g).recent.map((r) => [r.title, r.line, r.amount, r.face.initial])).toEqual([
      ['Tram', 'Maya paid', '11.00', 'M'],
      ['Taxi to Alfama', 'Theo paid', '36.00', 'T'],
      ['Cleaning', 'You paid', '85.00', 'Y'],
    ])
  })

  it('lists a payment that counts among the expenses, in the order written, with no screen of its own; not one in flight', async () => {
    const g = await lisbon()
    const theo = g.id('Theo B.')
    await g.replica.claimPayment({ to: theo, amountMinor: 500 })
    expect(screenOf(g).recent.map((r) => r.title)).toEqual(['Taxi to Alfama', 'Cleaning', 'Groceries'])
    await g.replica.recordPayment({ from: theo, amountMinor: 1000 })
    expect(screenOf(g).recent[0]).toMatchObject({ title: 'Theo paid you', line: null, amount: '10.00', payment: true })
    expect(screenOf(g).recent[0]?.face.initial).toBe('T')
    await g.spend('Maya O.', 1100, [ME, 'Maya O.'], 'Tram')
    expect(screenOf(g).recent.map((r) => [r.title, r.payment])).toEqual([
      ['Tram', false],
      ['Theo paid you', true],
      ['Taxi to Alfama', false],
    ])
  })

  it('another currency: the figure in the group’s, the amount as typed on the second line (DESIGN §10.14)', async () => {
    const g = await lisbon()
    const maya = g.id('Maya O.')
    await g.replica.addExpense({ amountMinor: 4502, currency: 'CHF', rate: { numerator: 1065, denominator: 1000 }, payers: [{ member: maya, amountMinor: 4502 }], split: { kind: 'equal', members: [g.me, maya] }, description: 'Lift lockers', date: '2026-03-08' })
    expect(screenOf(g).recent[0]).toMatchObject({ title: 'Lift lockers', line: 'Maya paid · CHF 45.02', amount: '47.95' })
    const history = historyScreen(g.replica.getSnapshot(), g.me, '2026-03-08', () => false)
    expect(history.sections[0]?.rows[0]).toMatchObject({ title: 'Lift lockers', amount: '47.95' })
    expect(history.sections[0]?.rows[0]?.line).toContain('CHF 45.02')
  })

  it('leaves out a removed expense', async () => {
    const g = await lisbon()
    const last = g.replica.getSnapshot().expenses.find((e) => e.words?.description === 'Taxi to Alfama')
    await g.replica.removeExpense(last?.id ?? '')
    expect(screenOf(g).recent.map((r) => r.title)).toEqual(['Cleaning', 'Groceries'])
  })

  it('uses the payer line as the title when nothing was typed for it', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend(ME, 4250, [ME, 'Theo B.'], '')
    expect(screenOf(g).recent.map((r) => [r.title, r.line])).toEqual([['You paid', null]])
  })

  it('names everyone who paid when several did, in member order', async () => {
    const g = await testGroup(ME)
    const theo = await g.member('Theo B.')
    const maya = await g.member('Maya O.')
    const payers = [
      { member: g.me, amountMinor: 2000 },
      { member: theo, amountMinor: 1500 },
      { member: maya, amountMinor: 750 },
    ]
    await g.replica.addExpense({ amountMinor: 4250, payers, split: { kind: 'equal', members: [g.me, theo, maya] }, description: 'Fondue night', date: '2026-11-23' })
    // Payers are stored in member id order (payersOf); I am "you" mid-sentence.
    const names = new Map([[g.me, 'You'], [theo, 'Theo'], [maya, 'Maya']])
    const named = [...payers].sort((a, b) => (a.member < b.member ? -1 : 1)).map((p, i) => (i > 0 && p.member === g.me ? 'you' : names.get(p.member)))
    expect(screenOf(g).recent.map((r) => r.line)).toEqual([`${named[0]}, ${named[1]} and ${named[2]} paid`])
  })
})

describe('balanceScreen: contested (the attend rule, assertion 07)', () => {
  // The fold needs two replicas editing at once to contest an expense; the screen only reads
  // the result, so contest the first expense on a copy of the View.
  const contest = (view: View, sides: readonly Side[], interimMinor: number | null): View => ({
    ...view,
    expenses: view.expenses.map((e, i) => {
      if (i !== 0) return e
      const base = { ...e, contested: ['money' as const], sides, removal: null }
      return interimMinor === null || e.money === null
        ? { ...base, status: 'removed' as const, money: null, words: null }
        : { ...base, money: { ...e.money, amountMinor: interimMinor } }
    }),
  })
  const side = (g: TestGroup, author: string, amountMinor: number | null): Side => {
    const e = g.replica.getSnapshot().expenses[0]
    const choose = 'x' as ResolveChoice
    if (amountMinor === null || e?.money == null || e.words === null) return { status: 'removed', money: null, words: null, author: g.id(author), event: author, choose }
    return { status: 'live', money: { ...e.money, amountMinor }, words: e.words, author: g.id(author), event: author, choose }
  }

  it('has no dark card when nothing is contested', async () => {
    expect(screenOf(await lisbon()).contested).toEqual([])
  })

  it('names the expense, who did what, and what the balances count until someone chooses', async () => {
    const g = await lisbon()
    const view = contest(g.replica.getSnapshot(), [side(g, 'Maya O.', 15000), side(g, 'Theo B.', null)], 12000)
    const [card, ...rest] = screenOfView(view, g).contested
    expect(rest).toEqual([])
    expect(card?.title).toBe('Groceries has two versions')
    expect(card?.body).toEqual(['Maya changed it to ', { figure: '150.00' }, ' and Theo removed it, both offline. Balances below count it as ', { figure: '120.00' }, ' until someone chooses.'])
    expect(card?.action).toBe('Choose a version')
  })

  it('lists the sides in the same order on every phone; my side is “you” mid-sentence', async () => {
    const g = await lisbon()
    const view = contest(g.replica.getSnapshot(), [side(g, 'Theo B.', null), side(g, ME, 15000)], 12000)
    expect(screenOfView(view, g).contested[0]?.body[0]).toBe('Theo removed it and you changed it to ')
  })

  it('says “you” for my own side, and that the balances leave it out while it counts as removed', async () => {
    const g = await lisbon()
    const view = contest(g.replica.getSnapshot(), [side(g, ME, 15000), side(g, 'Theo B.', null)], null)
    const card = screenOfView(view, g).contested[0]
    // Counted as removed, it still has a name: the live side's.
    expect(card?.title).toBe('Groceries has two versions')
    expect(card?.body).toEqual(['You changed it to ', { figure: '150.00' }, ' and Theo removed it, both offline. Balances below leave it out until someone chooses.'])
  })
})

describe('balanceScreen: empty states', () => {
  it('no expenses yet: no hero, no money move, the confirm command alone', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    const s = screenOf(g)
    expect(s.state).toBe('empty')
    expect(s.hero).toBeNull()
    expect(s.move).toBeNull()
    expect(s.add).toBe('Add the first expense')
    expect([s.owe, s.owed, s.settled]).toEqual([null, null, null])
  })

  it('everyone square: 0.00, nothing owed either way, Add an expense, no signal (DESIGN §10.17)', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    const s = screenOf(g)
    expect(s.state).toBe('square')
    expect(s.hero).toEqual({ label: 'Everyone is square', glyph: '€', amount: '0.00', note: 'Nothing owed either way.' })
    expect(s.move).toBeNull()
    expect(s.add).toBe('Add an expense')
    expect(s.settled).toBeNull()
    expect(s.recent).toHaveLength(2)
  })

  it('I am square but others are not: an ordinary screen with everyone on the settled line', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    await g.member('Maya O.')
    await g.spend('Theo B.', 1000, ['Theo B.', 'Maya O.'])
    const s = screenOf(g)
    expect(s.state).toBe('open')
    expect(s.add).toBe('Add')
    const [a, b] = inMemberOrder(g, ['Theo B.', 'Maya O.'])
    expect(s.settled?.words).toBe(`${a} and ${b}: settled, nothing between you`)
  })
})
