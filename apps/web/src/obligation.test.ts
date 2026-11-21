import { describe, expect, it } from 'vitest'
import { balanceObligation, createCommand, type GroupEntry, groupNeed, groupsObligation, startCommand } from './obligation.ts'
import { testGroup, withContested } from './testing/group.ts'

const ME = 'Aleks R.'
// Each group its own seed, so each gets its own id.
let seed = 100

describe('balanceObligation: the balance screen’s one next action (assertion 01)', () => {
  it('is adding the first expense in a group with none, with no content region (screen 21)', async () => {
    const g = await testGroup(ME)
    await g.member('Theo B.')
    const obligation = balanceObligation(g.replica.getSnapshot(), g.me)
    expect(obligation?.words).toBe('ADD THE FIRST ONE')
    expect(obligation?.region).toEqual([])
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

  it('clay wins over yellow: a contested group where I also owe is contested', async () => {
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

describe('commands that need input first are inactive and say what is missing (DESIGN §10.36)', () => {
  it('START and CREATE', () => {
    expect(startCommand('  ')).toEqual({ words: 'TYPE A NAME', inactive: true })
    expect(startCommand('Aleks R.')).toEqual({ words: 'START', signal: expect.objectContaining({ colour: 'action' }) })
    expect(createCommand('')).toEqual({ words: 'NAME THE GROUP', inactive: true })
    expect(createCommand(' Ski house, Jan ')).toEqual({ words: 'CREATE SKI HOUSE, JAN', signal: expect.objectContaining({ colour: 'action' }) })
  })
})
