import { describe, expect, it } from 'vitest'
import { type GroupEntry, groupsObligation } from '../obligation.ts'
import { meet, otherPhone, phoneOf, skiHouse, testGroup, withContested } from '../testing/group.ts'
import { groupsScreen } from './groups-model.ts'

const ME = 'Aleks R.'
// Each group its own seed, so each gets its own id.
let seed = 100

type G = Awaited<ReturnType<typeof testGroup>>

async function entry(name: string, build: (g: G) => Promise<void>, currency = 'EUR'): Promise<GroupEntry> {
  seed += 1
  const g = await testGroup(ME, currency, name, seed)
  await build(g)
  return { group: g.replica.group, view: g.replica.getSnapshot(), me: g.me }
}

const crowd = async (g: G, names: readonly string[]) => {
  for (const n of names) await g.member(n)
}

const owing = (name: string, minor: number, currency = 'EUR') =>
  entry(
    name,
    async (g) => {
      await crowd(g, ['Nkem A.'])
      await g.spend('Nkem A.', minor * 2, [ME, 'Nkem A.'])
    },
    currency,
  )

// 02-groups-list-default: two groups need me, Lisbon is contested, three tick along, two settled.
async function listDefault(): Promise<GroupEntry[]> {
  return Promise.all([
    entry('Ski house, Jan', async (g) => {
      await crowd(g, ['Nkem A.', 'Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Jonas K.', 'Sam W.', 'Hanna L.'])
      await g.spend('Nkem A.', 4440, [ME, 'Nkem A.'])
    }),
    entry('Flat 4B', async (g) => {
      await crowd(g, ['Maya O.', 'Jonas K.'])
      await g.spend('Maya O.', 2480, [ME, 'Maya O.'])
    }),
    entry('Lisbon, March', async (g) => {
      await crowd(g, ['Maya O.', 'Theo B.'])
      await g.spend(ME, 12000, [ME, 'Theo B.'], 'Boat ticket')
    }).then((e) => ({ ...e, view: withContested(e.view) })),
    entry('Film crew, Porto', async (g) => {
      await crowd(g, ['Sam W.', 'Nkem A.', 'Hanna L.'])
      await g.spend(ME, 19400, [ME, 'Sam W.', 'Nkem A.', 'Hanna L.'])
    }),
    entry('Book club', async (g) => {
      await crowd(g, ['Inés R.', 'Hanna L.'])
      await g.spend(ME, 1600, [ME, 'Hanna L.'])
    }),
    entry('Allotment', async (g) => {
      await crowd(g, ['Nkem A.', 'Sam W.'])
      await g.spend('Nkem A.', 1000, ['Nkem A.', 'Sam W.'])
    }),
    entry('New flat', (g) => crowd(g, ['Inés R.'])),
    entry('Kitchen fund', async (g) => {
      await crowd(g, ['Theo B.'])
      await g.spend(ME, 1000, [ME, 'Theo B.'])
      await g.spend('Theo B.', 1000, [ME, 'Theo B.'])
    }),
    entry('Porto, last summer', async (g) => {
      await crowd(g, ['Inés R.'])
      await g.spend(ME, 1000, [ME, 'Inés R.'])
      await g.spend('Inés R.', 1000, [ME, 'Inés R.'])
    }),
  ])
}

const screenOf = (entries: readonly GroupEntry[]) => groupsScreen(entries, groupsObligation(entries))
const rowsOf = (rows: readonly { name: string; line: string; amount: string | null; signal?: { colour: string } | undefined }[]) =>
  rows.map((r) => [r.name, r.line, r.amount, r.signal?.colour])

describe('groupsScreen: 02-groups-list-default', () => {
  it('needs you: the groups where I owe, largest first, each washed; the count beside the label', async () => {
    const s = screenOf(await listDefault())
    expect(s.needs?.aside).toBe('2 groups')
    expect(s.needs?.summary).toBeNull()
    expect(rowsOf(s.needs?.rows ?? [])).toEqual([
      ['Ski house, Jan', 'You owe Nkem', '22.20', 'action'],
      ['Flat 4B', 'You owe Maya', '12.40', 'action'],
    ])
  })

  it('a row shows the others in member order, four circles then +N (DESIGN §3 Spacing)', async () => {
    const s = screenOf(await listDefault())
    const ski = s.needs?.rows[0]
    expect(ski?.faces).toHaveLength(4)
    expect(ski?.more).toBe(4)
    // Member order is id order, so which comes first depends on the ids.
    expect(new Set(s.needs?.rows[1]?.faces.map((f) => f.initial))).toEqual(new Set(['M', 'J']))
  })

  it('a contested group is the dark card and nothing else, though I am owed there (DESIGN §10.19)', async () => {
    const s = screenOf(await listDefault())
    expect(s.contested).toHaveLength(1)
    const [card] = s.contested
    // withContested gives no sides; the two-profile e2e reads the full title on real data.
    expect(card?.title).toMatch(/^Lisbon, March: Boat ticket has /)
    expect(card?.action).toBe('Choose a version')
    expect(card?.body.join('')).toMatch(/It needs someone to choose\.$/)
    // One contested expense: its button opens that expense's decision screen.
    expect(card?.expense).toBe(card?.id)
    const named = [...(s.needs?.rows ?? []), ...s.ticking, ...(s.settled?.rows ?? [])].map((r) => r.name)
    expect(named).not.toContain('Lisbon, March')
  })

  it('ticking along: owed to me largest first, then square for me, then nothing added; never washed (assertion 05)', async () => {
    const s = screenOf(await listDefault())
    expect(rowsOf(s.ticking)).toEqual([
      ['Film crew, Porto', 'Owed to you, 3 people', '145.50', undefined],
      ['Book club', 'Hanna owes you', '8.00', undefined],
      ['Allotment', 'You’re square here', null, undefined],
      ['New flat', 'Nothing added yet', null, undefined],
    ])
  })

  it('settled groups fold into one row that names how many, the groups by name behind it', async () => {
    const s = screenOf(await listDefault())
    expect(s.settled?.words).toBe('2 settled groups')
    expect(rowsOf(s.settled?.rows ?? [])).toEqual([
      ['Kitchen fund', 'Everyone is square', null, undefined],
      ['Porto, last summer', 'Everyone is square', null, undefined],
    ])
  })
})

describe('groupsScreen: lines and counts', () => {
  it('two creditors are named; three are counted', async () => {
    const two = await entry('Two', async (g) => {
      await crowd(g, ['Sam W.', 'Nkem A.'])
      await g.spend('Sam W.', 2000, [ME, 'Sam W.'])
      await g.spend('Nkem A.', 1000, [ME, 'Nkem A.'])
    })
    expect(screenOf([two]).needs?.rows[0]?.line).toBe('You owe Sam and Nkem')
    const three = await entry('Three', async (g) => {
      await crowd(g, ['Sam W.', 'Nkem A.', 'Theo B.'])
      for (const n of ['Sam W.', 'Nkem A.', 'Theo B.']) await g.spend(n, 2000, [ME, n])
    })
    expect(screenOf([three]).needs?.rows[0]?.line).toBe('You owe 3 people')
  })

  it('one group needing me says "1 group"; one settled group says "1 settled group"', async () => {
    const s = screenOf([
      await owing('Flat', 500),
      await entry('Done', async (g) => {
        await crowd(g, ['Theo B.'])
        await g.spend(ME, 1000, [ME, 'Theo B.'])
        await g.spend('Theo B.', 1000, [ME, 'Theo B.'])
      }),
    ])
    expect(s.needs?.aside).toBe('1 group')
    expect(s.settled?.words).toBe('1 settled group')
  })

  it('nothing to show is null, not empty sections', async () => {
    const s = screenOf([await entry('New', (g) => crowd(g, ['Inés R.']))])
    expect(s.needs).toBeNull()
    expect(s.settled).toBeNull()
    expect(s.contested).toEqual([])
  })

  it('two contested expenses in one group are one card (DESIGN §10.19: one signal per group)', async () => {
    const g = await entry('Lisbon', async (g) => {
      await crowd(g, ['Theo B.'])
      await g.spend(ME, 2000, [ME, 'Theo B.'], 'Boat')
      await g.spend(ME, 4000, [ME, 'Theo B.'], 'Dinner')
    })
    const both = { ...g, view: { ...g.view, expenses: g.view.expenses.map((e) => ({ ...e, contested: ['money' as const] })) } }
    const s = screenOf([both])
    expect(s.contested.map((c) => [c.title, c.body.join('')])).toEqual([['Lisbon: two expenses have more than one version', 'They need someone to choose.']])
    // Several: the group, where each has its own card (owner, 2026-12-07).
    expect(s.contested[0]?.expense).toBeNull()
  })
})

describe('groupsScreen: four groups need you (02-groups-four-need-you-*, assertion 03)', () => {
  it('one washed summary row carries the count, the groups and their sum; the rows behind it are neutral', async () => {
    const groups = await Promise.all([owing('Ski house, Jan', 2220), owing('Film crew, Porto', 3100), owing('Flat 4B', 1240), owing('Sunday football', 600)])
    const s = screenOf(groups)
    expect(s.needs?.aside).toBeNull()
    expect(s.needs?.summary).toEqual({
      title: '4 groups need you',
      line: 'Film crew, Porto, Ski house, Jan, Flat 4B and Sunday football',
      lineOpen: 'Tap a group to open it',
      amount: '71.60',
      signal: expect.objectContaining({ colour: 'action' }),
      showAll: 'Show all 4',
    })
    expect(rowsOf(s.needs?.rows ?? [])).toEqual([
      ['Film crew, Porto', 'You owe Nkem', '31.00', undefined],
      ['Ski house, Jan', 'You owe Nkem', '22.20', undefined],
      ['Flat 4B', 'You owe Nkem', '12.40', undefined],
      ['Sunday football', 'You owe Nkem', '6.00', undefined],
    ])
  })

  it('in more than one currency the summary names no sum: minor units of two currencies do not add', async () => {
    const groups = await Promise.all([owing('A', 100), owing('B', 200), owing('C', 300), owing('Kyoto', 400, 'JPY')])
    expect(screenOf(groups).needs?.summary?.amount).toBeNull()
  })

  it('three are all washed: one contiguous region', async () => {
    const groups = await Promise.all(['A', 'B', 'C'].map((n) => owing(n, 1000)))
    const s = screenOf(groups)
    expect(s.needs?.summary).toBeNull()
    expect(s.needs?.rows.every((r) => r.signal?.colour === 'action')).toBe(true)
  })
})

describe('groupsScreen: what the plan asks of me (DESIGN §10.34)', () => {
  it('a group whose plan routes my money elsewhere needs me for the plan’s payment, not my direct debts', async () => {
    const g = await skiHouse(ME)
    const e: GroupEntry = { group: g.replica.group, view: g.replica.getSnapshot(), me: g.me }
    expect(rowsOf(screenOf([e]).needs?.rows ?? [])).toEqual([['Ski house, Jan', 'One payment settles it', '22.20', 'action']])
  })

  it('a group where I owe someone but am owed overall ticks along, quiet, with my net figure', async () => {
    const e = await entry('Porto', async (g) => {
      await crowd(g, ['Inés R.', 'Theo B.'])
      await g.spend(ME, 20780, [ME, 'Inés R.'])
      await g.spend('Theo B.', 3600, [ME, 'Theo B.'])
    })
    const s = screenOf([e])
    expect(s.needs).toBeNull()
    expect(rowsOf(s.ticking)).toEqual([['Porto', 'You’re owed overall', '85.90', undefined]])
  })
})

describe('groupsScreen: claims (ADR-0004, DESIGN §4)', () => {
  it('a claim waiting for my answer needs me, washed; what I sent ticks along as on its way', async () => {
    seed += 1
    const g = await testGroup(ME, 'EUR', 'Ski house, Jan', seed)
    await crowd(g, ['Theo B.'])
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    const theo = await otherPhone(phoneOf(g), g.id('Theo B.'), seed + 500)
    await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    const view = theo.replica.getSnapshot()
    const mine = screenOf([{ group: g.replica.group, view, me: g.me }])
    expect(rowsOf(mine.needs?.rows ?? [])).toEqual([['Ski house, Jan', 'Theo says they sent it', '18.00', 'action']])
    const his = screenOf([{ group: g.replica.group, view, me: g.id('Theo B.') }])
    expect(his.needs).toBeNull()
    expect(rowsOf(his.ticking)).toEqual([['Ski house, Jan', 'On its way to Aleks', '18.00', undefined]])
  })
})

describe('groupsScreen: a reopen request waiting on me (owner, 2026-12-10)', () => {
  // Theo paid me 18.00, I confirmed, and Theo asks to reopen it.
  async function asked(owe: boolean) {
    seed += 1
    const g = await testGroup(ME, 'EUR', 'Ski house, Jan', seed)
    await crowd(g, ['Theo B.', 'Nkem A.'])
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    if (owe) await g.spend('Nkem A.', 2000, [ME, 'Nkem A.'])
    let mine = phoneOf(g)
    let theo = await otherPhone(mine, g.id('Theo B.'), seed + 500)
    const id = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    ;[mine, theo] = await meet(mine, theo)
    await mine.replica.confirmPayment(id)
    ;[mine, theo] = await meet(mine, theo)
    await theo.replica.requestReopen(id)
    ;[mine, theo] = await meet(mine, theo)
    return { g, mine, theo }
  }

  it('puts the group under Needs you as a quiet row naming it; never washed, never the summary’s sum', async () => {
    const { g, mine, theo } = await asked(false)
    const entries = [{ group: g.replica.group, view: mine.replica.getSnapshot(), me: g.me }, await owing('Flat 4B', 1240)]
    const s = screenOf(entries)
    expect(rowsOf(s.needs?.rows ?? [])).toEqual([
      ['Flat 4B', 'You owe Nkem', '12.40', 'action'],
      ['Ski house, Jan', 'Theo asks to reopen', '18.00', undefined],
    ])
    expect(s.needs?.aside).toBe('2 groups')
    // Theo, who asked, has nothing to answer: square for him, it ticks along.
    expect(screenOf([{ group: g.replica.group, view: theo.replica.getSnapshot(), me: g.id('Theo B.') }]).needs).toBeNull()
  })

  it('a group where I owe keeps its washed money row: one signal per group (DESIGN §10.19)', async () => {
    const { g, mine } = await asked(true)
    expect(rowsOf(screenOf([{ group: g.replica.group, view: mine.replica.getSnapshot(), me: g.me }]).needs?.rows ?? [])).toEqual([['Ski house, Jan', 'You owe Nkem', '10.00', 'action']])
  })
})

describe('groupsScreen: a payment that may have been written twice (DESIGN §10.35)', () => {
  it('is contested at group level: the dark card, whose button opens the question when it is the only one', async () => {
    seed += 1
    const g = await testGroup(ME, 'EUR', 'Porto', seed)
    await crowd(g, ['Theo B.'])
    await g.spend(ME, 3600, [ME, 'Theo B.'])
    const theo = await otherPhone(phoneOf(g), g.id('Theo B.'), seed + 500)
    const claim = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    const record = await g.replica.recordPayment({ from: g.id('Theo B.'), amountMinor: 1800 })
    const [mine] = await meet(phoneOf(g), theo)
    const s = screenOf([{ group: g.replica.group, view: mine.replica.getSnapshot(), me: g.me }])
    expect(s.contested).toMatchObject([{ title: 'Porto: One payment or two?', expense: null, duplicate: { claim, record }, action: 'Choose' }])
    expect(s.needs).toBeNull()
  })
})
