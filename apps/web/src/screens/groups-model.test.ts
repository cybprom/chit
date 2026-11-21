import { describe, expect, it } from 'vitest'
import { type GroupEntry, groupsObligation } from '../obligation.ts'
import { testGroup, withContested } from '../testing/group.ts'
import { groupsScreen } from './groups-model.ts'

const ME = 'Aleks R.'
// Each group its own seed, so each gets its own id.
let seed = 100

async function entry(name: string, build: (g: Awaited<ReturnType<typeof testGroup>>) => Promise<void>): Promise<GroupEntry> {
  seed += 1
  const g = await testGroup(ME, 'EUR', name, seed)
  await build(g)
  return { group: g.replica.group, view: g.replica.getSnapshot(), me: g.me }
}

const crowd = async (g: Awaited<ReturnType<typeof testGroup>>, names: readonly string[]) => {
  for (const n of names) await g.member(n)
}

// Screen 04: I owe Nkem in a nine-person group; Lisbon holds a conflict and owes me;
// two groups owe me; two are settled.
async function screen04(): Promise<GroupEntry[]> {
  return Promise.all([
    entry('Ski house, Jan', async (g) => {
      await crowd(g, ['Nkem A.', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
      await g.spend('Nkem A.', 16440, [ME, 'Nkem A.'])
    }),
    entry('Lisbon, March', async (g) => {
      await crowd(g, ['Inés R.', 'Maya O.', 'Theo B.'])
      await g.spend(ME, 25680, [ME, 'Inés R.'])
    }).then((e) => ({ ...e, view: withContested(e.view) })),
    entry('Flat 4, Bergmannstr.', async (g) => {
      await crowd(g, ['Jonas K.', 'Priya N.'])
      await g.spend(ME, 9220, [ME, 'Jonas K.'])
    }),
    entry('Stag do, Bristol', async (g) => {
      await crowd(g, ['B', 'C', 'D', 'E', 'F'])
      await g.spend(ME, 2400, [ME, 'B'])
    }),
    entry('Porto, last summer', async (g) => {
      await crowd(g, ['Inés R.'])
      await g.spend(ME, 1000, [ME, 'Inés R.'])
      await g.spend('Inés R.', 1000, [ME, 'Inés R.'])
    }),
    entry('Kitchen fund', async (g) => {
      await crowd(g, ['Theo B.'])
      await g.spend(ME, 1000, [ME, 'Theo B.'])
      await g.spend('Theo B.', 1000, [ME, 'Theo B.'])
    }),
  ])
}

const screenOf = (entries: readonly GroupEntry[]) => groupsScreen(entries, groupsObligation(entries))

describe('groupsScreen: screen 04', () => {
  it('needs you: the yellow row first, then clay; the label counts both and is yellow', async () => {
    const s = screenOf(await screen04())
    expect(s.needs?.label).toBe('NEEDS YOU · 2')
    expect(s.needs?.labelSignal?.colour).toBe('action')
    expect(s.needs?.rows.map((r) => [r.name, r.meta, r.amount, r.signal?.colour])).toEqual([
      ['Ski house, Jan', 'YOU OWE NKEM · 9 PEOPLE', '82.20', 'action'],
      ['Lisbon, March', 'ONE EXPENSE NEEDS A DECISION', '128.40', 'attend'],
    ])
  })

  it('ticking along: owed to me, largest first, never yellow (assertion 05)', async () => {
    const s = screenOf(await screen04())
    expect(s.ticking.map((r) => [r.name, r.meta, r.amount, r.signal])).toEqual([
      ['Flat 4, Bergmannstr.', 'OWED TO YOU · 3 PEOPLE', '46.10', undefined],
      ['Stag do, Bristol', 'OWED TO YOU · 6 PEOPLE', '12.00', undefined],
    ])
  })

  it('settled groups are one line each, by name (DESIGN §10.35)', async () => {
    const s = screenOf(await screen04())
    expect(s.settled.map((r) => r.name)).toEqual(['Kitchen fund', 'Porto, last summer'])
  })

  it('a group with nothing added is ticking along, 0.00 that means nothing, not yellow (DESIGN §10.32)', async () => {
    const s = screenOf([await entry('New', (g) => crowd(g, ['Inés R.']))])
    expect(s.needs).toBeNull()
    expect(s.ticking).toEqual([expect.objectContaining({ meta: 'NOTHING ADDED YET · 2 PEOPLE', amount: '0.00', zero: true, signal: undefined })])
  })

  it('clay alone leaves the label in ink-meta (DESIGN §10.33)', async () => {
    const lisbon = await entry('Lisbon', async (g) => {
      await crowd(g, ['Inés R.'])
      await g.spend(ME, 2000, [ME, 'Inés R.'])
    })
    const s = screenOf([{ ...lisbon, view: withContested(lisbon.view) }])
    expect(s.needs?.label).toBe('NEEDS YOU · 1')
    expect(s.needs?.labelSignal).toBeUndefined()
  })

  it('more than one creditor counts people; two contested expenses say so', async () => {
    const two = await entry('Two', async (g) => {
      await crowd(g, ['Nkem A.', 'Theo B.'])
      await g.spend('Nkem A.', 1000, [ME, 'Nkem A.'])
      await g.spend('Theo B.', 1000, [ME, 'Theo B.'])
    })
    expect(screenOf([two]).needs?.rows[0]?.meta).toBe('YOU OWE 2 PEOPLE · 3 PEOPLE')
    const both = { ...two, view: { ...two.view, expenses: two.view.expenses.map((e) => ({ ...e, contested: ['money' as const] })) } }
    expect(screenOf([both]).needs?.rows[0]?.meta).toBe('2 EXPENSES NEED A DECISION')
  })

  it('at four owing groups: one summary row, no figure; the rows stay, in ink (DESIGN §10.34)', async () => {
    const groups = await Promise.all(
      ['A', 'B', 'C', 'D'].map((n, i) =>
        entry(n, async (g) => {
          await crowd(g, ['Nkem A.'])
          await g.spend('Nkem A.', 2000 + i * 200, [ME, 'Nkem A.'])
        }),
      ),
    )
    const s = screenOf(groups)
    expect(s.needs?.summary).toEqual({ name: '4 GROUPS NEED YOU', meta: 'YOU OWE — YOUR MOVE', signal: expect.objectContaining({ colour: 'action' }) })
    expect(s.needs?.labelSignal?.colour).toBe('action')
    expect(s.needs?.rows.map((r) => [r.name, r.signal])).toEqual([
      ['D', undefined],
      ['C', undefined],
      ['B', undefined],
      ['A', undefined],
    ])
  })

  it('three owing groups are all yellow: one contiguous region', async () => {
    const groups = await Promise.all(
      ['A', 'B', 'C'].map((n) =>
        entry(n, async (g) => {
          await crowd(g, ['Nkem A.'])
          await g.spend('Nkem A.', 2000, [ME, 'Nkem A.'])
        }),
      ),
    )
    const s = screenOf(groups)
    expect(s.needs?.summary).toBeNull()
    expect(s.needs?.rows.every((r) => r.signal?.colour === 'action')).toBe(true)
  })
})
