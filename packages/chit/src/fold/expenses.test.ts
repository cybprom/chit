import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { concurrent, type Dot, inPast, seqOf } from '../clock.ts'
import { splitEqually } from '../money.ts'
import { type Body, type FoldRecord, forFold, type Record, sameContent } from '../record.ts'
import { RecordSet } from '../set.ts'
import { fold } from './index.ts'
import {
  draftAdd,
  draftEdit,
  draftRemove,
  draftResolve,
  draftRestore,
  ExpenseError,
  type ExpenseRemove,
  type ExpenseRev,
  type ExpenseView,
  expenseGraph,
  foldExpenses,
  GROUPS,
  type Graph,
  type Group,
  type Money,
  type ResolveChoice,
  type Values,
  type Words,
} from './expenses.ts'

const ALL = ['maya', 'sam', 'theo']
const DATE = '2026-11-16'

const money = (amountMinor: number, paidBy = 'maya', among: readonly string[] = ALL): Money => ({
  amountMinor,
  currency: 'EUR',
  payers: [{ member: paidBy, amountMinor }],
  split: splitEqually(amountMinor, among),
})
const words = (description: string): Words => ({ description, date: DATE })
const values = (amountMinor: number, description: string): Values => ({ money: money(amountMinor), words: words(description) })

const keyOf = (dot: Dot): string => `${dot.replica}:${dot.seq}`

type Change = { amountMinor?: number; description?: string; paidBy?: string }

// What a replica will do when it writes: next seq, deps = all it holds, body from a draft.
class Peer {
  readonly set = new RecordSet()

  constructor(
    readonly replica: string,
    readonly member: string,
    private readonly skew = 0,
  ) {}

  records(): FoldRecord[] {
    return this.set.records().map(forFold)
  }

  view(): ExpenseView[] {
    return foldExpenses(this.records())
  }

  expense(id: string): ExpenseView {
    const found = this.view().find((e) => e.id === id)
    if (found === undefined) throw new Error(`no expense ${id}`)
    return found
  }

  graph(id: string): Graph {
    const graph = expenseGraph(this.records(), id)
    if (graph === undefined) throw new Error(`no expense ${id}`)
    return graph
  }

  // A draft that throws writes nothing.
  write(make: (dot: Dot) => Body): Dot {
    const deps = this.set.vector()
    const dot = { replica: this.replica, seq: seqOf(deps, this.replica) + 1 }
    const record: Record = { dot, deps, author: this.member, wall: this.skew + dot.seq, body: make(dot) }
    expect(this.set.ingest(record)).toBe('added')
    return dot
  }

  add(description: string, amountMinor: number, paidBy = 'maya', among: readonly string[] = ALL): string {
    const dot = this.write((own) => draftAdd(`e-${keyOf(own)}`, { money: money(amountMinor, paidBy, among), words: words(description) }))
    return `e-${keyOf(dot)}`
  }

  edit(id: string, change: Change): Dot {
    const e = this.expense(id)
    // A draft refuses a removed expense before it reads the values.
    const base = e.status === 'live' ? e : values(1, 'unused')
    const next: Values = {
      money: {
        ...base.money,
        amountMinor: change.amountMinor ?? base.money.amountMinor,
        payers: [{ member: change.paidBy ?? base.money.payers[0]?.member ?? 'maya', amountMinor: change.amountMinor ?? base.money.amountMinor }],
        split: splitEqually(
          change.amountMinor ?? base.money.amountMinor,
          base.money.split.shares.map((share) => share.member),
        ),
      },
      words: { ...base.words, description: change.description ?? base.words.description },
    }
    return this.write(() => draftEdit(this.records(), id, next))
  }

  remove(id: string): Dot {
    return this.write(() => draftRemove(this.records(), id))
  }

  restore(id: string, amountMinor: number, description: string): Dot {
    return this.write(() => draftRestore(this.records(), id, values(amountMinor, description)))
  }

  choice(id: string, pick: number | 'remove'): ResolveChoice {
    const e = this.expense(id)
    const choice = pick === 'remove' ? e.removal : e.sides[pick]?.choose
    if (choice === undefined || choice === null) throw new ExpenseError('stale-view')
    return choice
  }

  resolve(id: string, pick: number | 'remove'): Dot {
    const choice = this.choice(id, pick)
    return this.write(() => draftResolve(this.records(), choice))
  }
}

const send = (from: Peer, to: Peer): void => to.set.merge(from.set)

const sync = (a: Peer, b: Peer): void => {
  send(a, b)
  send(b, a)
}

const HOUR = 3_600_000

// Clocks are hours apart on purpose. Nothing below may notice.
const world = () => ({ maya: new Peer('r-maya', 'maya'), theo: new Peer('r-theo', 'theo', -5 * HOUR), sam: new Peer('r-sam', 'sam', 9 * HOUR) })

// Dinner at 120.00, paid by Maya, split three ways, seen by everyone.
const dinner = () => {
  const w = world()
  const id = w.maya.add('Dinner', 12000)
  sync(w.maya, w.theo)
  sync(w.maya, w.sam)
  return { ...w, id }
}

const converged = (w: { maya: Peer; theo: Peer; sam: Peer }, id: string): ExpenseView => {
  sync(w.maya, w.theo)
  sync(w.theo, w.sam)
  sync(w.sam, w.maya)
  sync(w.maya, w.theo)
  const views = [w.maya, w.theo, w.sam].map((p) => JSON.stringify(p.view()))
  expect(views[1]).toBe(views[0])
  expect(views[2]).toBe(views[0])
  return w.maya.expense(id)
}

const amountOf = (e: ExpenseView): number | 'removed' => (e.status === 'live' ? e.money.amountMinor : 'removed')
const descriptionOf = (e: ExpenseView): string | 'removed' => (e.status === 'live' ? e.words.description : 'removed')
const sidesOf = (e: ExpenseView): (number | 'removed')[] => e.sides.map((side) => (side.status === 'live' ? side.money.amountMinor : 'removed'))

const reasonOf = (run: () => unknown): string => {
  try {
    run()
  } catch (error) {
    if (error instanceof ExpenseError) return error.reason
    throw error
  }
  return 'no error'
}

const expectSettled = (e: ExpenseView): void => {
  expect(e.contested).toEqual([])
  expect(e.interim).toEqual([])
  expect(e.sides).toEqual([])
  expect(e.removal).toBeNull()
}

// ---------- ADR-0016: reading the graph ----------

describe('an expense is a graph of versions', () => {
  it('shows a new expense as live, with the values it was added with', () => {
    const { maya, id } = dinner()
    const e = maya.expense(id)
    expect(e).toMatchObject({ id, status: 'live', money: money(12000), words: words('Dinner') })
    expectSettled(e)
  })

  it('keeps concurrent adds as separate expenses, whatever order they arrive in', () => {
    const w = world()
    const a = w.maya.add('Dinner', 9000)
    const b = w.theo.add('Taxi', 3000, 'theo')
    const c = w.sam.add('Groceries', 6001, 'sam')
    sync(w.sam, w.theo)
    sync(w.theo, w.maya)
    sync(w.maya, w.sam)
    sync(w.sam, w.theo)
    const view = w.maya.view()
    expect(JSON.stringify(w.theo.view())).toBe(JSON.stringify(view))
    expect(JSON.stringify(w.sam.view())).toBe(JSON.stringify(view))
    expect(view.map((e) => e.id)).toEqual([a, c, b])
    for (const e of view) expectSettled(e)
    expect(view.map(amountOf)).toEqual([9000, 6001, 3000])
  })

  it('takes a later edit over what it had seen', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(15000)
    expect(descriptionOf(e)).toBe('Dinner')
    expectSettled(e)
  })

  it('merges concurrent edits to different groups without a conflict', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    w.theo.edit(w.id, { amountMinor: 15000 })
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(15000)
    expect(descriptionOf(e)).toBe("Dinner at Luca's")
    expectSettled(e)
    expect(w.maya.graph(w.id).heads).toHaveLength(2)
  })

  it('contests an edit concurrent with a removal, and counts the value both had seen', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.theo, w.sam)
    const e = converged(w, w.id)
    expect(e.status).toBe('live')
    expect(amountOf(e)).toBe(12000)
    expect(e.contested).toEqual(['money'])
    expect(e.interim).toEqual(['money', 'words'])
    expect(sidesOf(e)).toEqual([15000, 'removed'])
    expect(e.sides.map((side) => side.author)).toEqual(['maya', 'theo'])
    expect(e.removal).not.toBeNull()
  })

  it('removes an expense when the removal had seen the edit', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    sync(w.maya, w.theo)
    w.theo.remove(w.id)
    sync(w.theo, w.sam)
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expectSettled(e)
  })

  it('contests two different concurrent amounts, and counts the amount both had seen', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 18000 })
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(12000)
    expect(e.contested).toEqual(['money'])
    expect(e.interim).toEqual(['money'])
    expect(sidesOf(e)).toEqual([15000, 18000])
  })

  it('counts the last amount both sides had seen, not one only one of them saw', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.maya.edit(w.id, { amountMinor: 18000 })
    w.theo.edit(w.id, { amountMinor: 9000 })
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
    expect(amountOf(e)).toBe(12000)
  })

  it('lists the sides in dot order, however much each had seen', () => {
    const w = dinner()
    w.theo.edit(w.id, { amountMinor: 9000 })
    w.maya.edit(w.id, { description: 'Supper' })
    w.maya.edit(w.id, { amountMinor: 18000 })
    const e = converged(w, w.id)
    expect(sidesOf(e)).toEqual([18000, 9000])
    expect(e.sides.map((side) => side.author)).toEqual(['maya', 'theo'])
  })

  it('treats money as one group: a new payer and a new amount at the same time are contested', () => {
    const w = dinner()
    w.maya.edit(w.id, { paidBy: 'sam' })
    w.theo.edit(w.id, { amountMinor: 15000 })
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
    expect(e).toMatchObject({ status: 'live', money: money(12000) })
  })

  it('contests a removal against an edit to the words alone: a removal changes every group', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    w.theo.remove(w.id)
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['words'])
    // The removal is the only current change to the money, and still has not taken effect.
    expect(e.interim).toEqual(['money', 'words'])
    expect(e).toMatchObject({ status: 'live', money: money(12000), words: words('Dinner') })
  })

  it('refuses an edit, a removal and a restore while contested', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.maya, w.theo)
    const size = w.maya.set.size
    expect(reasonOf(() => w.maya.edit(w.id, { amountMinor: 18000 }))).toBe('contested')
    expect(reasonOf(() => w.maya.remove(w.id))).toBe('contested')
    expect(reasonOf(() => w.maya.restore(w.id, 18000, 'Dinner'))).toBe('contested')
    expect(w.maya.set.size).toBe(size)
  })

  it('is resolved by a version written having seen every head: one head, not contested', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.maya, w.sam)
    sync(w.theo, w.sam)
    w.sam.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(15000)
    expectSettled(e)
    expect(w.maya.graph(w.id).heads).toHaveLength(1)
  })

  it('lets the side that lost change it back, as an ordinary edit or removal', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.maya, w.sam)
    sync(w.theo, w.sam)
    w.sam.resolve(w.id, 0)
    sync(w.sam, w.theo)
    w.theo.remove(w.id)
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expectSettled(e)
  })
})

// ---------- agreement, and the interim value ----------

describe('agreement is not a conflict', () => {
  it('scenario 5: concurrent removals are a removal', () => {
    const w = dinner()
    w.maya.remove(w.id)
    w.theo.remove(w.id)
    sync(w.sam, w.theo)
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expectSettled(e)
  })

  it('scenario 6: concurrent identical amount edits are that edit', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 15000 })
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(15000)
    expectSettled(e)
  })

  it('compares a split by its shares, not by the order they were written in', () => {
    const w = dinner()
    const shuffledShares = (peer: Peer): Body => {
      const body = draftEdit(peer.records(), w.id, values(15000, 'Dinner'))
      const split = money(15000).split
      return { ...body, money: { ...body.money, split: { ...split, shares: [...split.shares].reverse() } } }
    }
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.write(() => shuffledShares(w.theo))
    const e = converged(w, w.id)
    expect(e).toMatchObject({ status: 'live', money: money(15000) })
    expectSettled(e)
  })

  it('still contests a removal concurrent with an edit, and identical edits against a different one', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 15000 })
    w.sam.edit(w.id, { amountMinor: 18000 })
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
    expect(amountOf(e)).toBe(12000)
    expect(sidesOf(e)).toEqual([15000, 18000, 15000])
  })
})

describe('the interim value is a fold of what every head had seen', () => {
  it('scenario 7: merged, then contested, counts the merged state no single version holds', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    w.theo.edit(w.id, { amountMinor: 15000 })
    sync(w.maya, w.theo)
    w.maya.edit(w.id, { amountMinor: 18000 })
    w.theo.remove(w.id)
    sync(w.sam, w.theo)
    const e = converged(w, w.id)
    // Theo's removal had seen the description, so only the money is in dispute.
    expect(e.contested).toEqual(['money'])
    expect(e.interim).toEqual(['money', 'words'])
    expect(e.status).toBe('live')
    expect(descriptionOf(e)).toBe("Dinner at Luca's")
    expect(amountOf(e)).toBe(15000)
    expect(sidesOf(e)).toEqual([18000, 'removed'])
  })

  it('scenario 8: two different resolutions at once are contested again, at the first interim value', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.maya, w.theo)
    w.maya.resolve(w.id, 0)
    w.theo.resolve(w.id, 'remove')
    sync(w.theo, w.sam)
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money', 'words'])
    expect(e.status).toBe('live')
    expect(amountOf(e)).toBe(12000)
    expect(sidesOf(e)).toEqual([15000, 'removed'])
  })

  it('applies the rule again when the common past is itself contested', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 18000 })
    sync(w.maya, w.theo)
    w.maya.resolve(w.id, 0)
    w.theo.resolve(w.id, 1)
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
    expect(amountOf(e)).toBe(12000)
  })

  it('treats two identical resolutions as agreement', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.maya, w.theo)
    w.maya.resolve(w.id, 0)
    w.theo.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(15000)
    expectSettled(e)
    expect(w.maya.graph(w.id).heads).toHaveLength(2)
  })

  it('scenario 11: money contested while a concurrent words edit merges', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 18000 })
    w.sam.edit(w.id, { description: "Dinner at Luca's" })
    sync(w.sam, w.theo)
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
    expect(e.interim).toEqual(['money'])
    expect(amountOf(e)).toBe(12000)
    expect(descriptionOf(e)).toBe("Dinner at Luca's")
  })

  it('a resolution changes exactly the groups that were showing an interim value', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 18000 })
    const wordsEdit = w.sam.edit(w.id, { description: "Dinner at Luca's" })
    converged(w, w.id)
    const resolution = w.theo.resolve(w.id, 0)
    const e = converged(w, w.id)
    // Maya's side still said "Dinner"; the merged description is kept, and is still Sam's change.
    expect(amountOf(e)).toBe(15000)
    expect(descriptionOf(e)).toBe("Dinner at Luca's")
    expectSettled(e)
    expect(w.maya.graph(w.id).current).toEqual({ money: [resolution], words: [wordsEdit] })
    expect(e.history.at(-1)).toMatchObject({ kind: 'resolved', groups: ['money'], kept: ['r-maya:2'] })
  })

  it('a resolution of the words keeps the merged amount, not the amount on the side picked', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: 'Supper' })
    w.theo.edit(w.id, { description: 'Brunch' })
    const moneyEdit = w.sam.edit(w.id, { amountMinor: 15000 })
    converged(w, w.id)
    const resolution = w.theo.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(e).toMatchObject({ status: 'live', money: money(15000), words: words('Supper') })
    expect(w.maya.graph(w.id).current).toEqual({ money: [moneyEdit], words: [resolution] })
    // The record carries the words it decided and nothing else.
    expect(w.maya.set.get(resolution)?.body).toEqual({ type: 'expense.rev', expenseId: w.id, words: words('Supper') })
  })
})

// ---------- heads, contested removals, resolving ----------

describe('heads are derived from what each version had seen', () => {
  it('scenario 13: two agreeing heads, then edits that disagree, count what both had seen', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    w.theo.edit(w.id, { description: "Dinner at Luca's" })
    sync(w.maya, w.theo)
    w.maya.edit(w.id, { description: 'Supper' })
    w.theo.edit(w.id, { description: 'Brunch' })
    sync(w.theo, w.sam)
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['words'])
    expect(descriptionOf(e)).toBe("Dinner at Luca's")
    expect(amountOf(e)).toBe(12000)
    expect(w.maya.graph(w.id).heads).toHaveLength(2)
  })

  it('ignores a parents field: a version with one is not a version', () => {
    const w = dinner()
    w.maya.write(() => ({ ...draftEdit(w.maya.records(), w.id, values(15000, 'Dinner')), parents: [] }))
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(12000)
    expect(e.history).toHaveLength(1)
  })
})

describe('a removal that was being contested has not taken effect', () => {
  const twoContests = () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.sam.remove(w.id)
    w.theo.edit(w.id, { amountMinor: 18000 })
    send(w.sam, w.maya)
    w.maya.resolve(w.id, 'remove')
    send(w.theo, w.sam)
    expect(sidesOf(w.sam.expense(w.id))).toEqual(['removed', 18000])
    w.sam.resolve(w.id, 1)
    return w
  }

  it('scenario 12: two contests over one removal, resolved differently, count the original', () => {
    const w = twoContests()
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money', 'words'])
    expect(e.status).toBe('live')
    expect(amountOf(e)).toBe(12000)
    expect(sidesOf(e)).toEqual(['removed', 18000])
  })

  it('scenario 12b: then resolved by picking the 180.00 side', () => {
    const w = twoContests()
    converged(w, w.id)
    w.theo.resolve(w.id, 1)
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(18000)
    expectSettled(e)
  })

  it('scenario 13b: two removals, each after an edit the other had not seen, are a removal', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    w.theo.edit(w.id, { amountMinor: 15000 })
    w.maya.remove(w.id)
    w.theo.remove(w.id)
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expectSettled(e)
  })

  it('scenario 13c: then two different restores are contested, and count as removed', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    w.theo.edit(w.id, { amountMinor: 15000 })
    w.maya.remove(w.id)
    w.theo.remove(w.id)
    converged(w, w.id)
    w.maya.restore(w.id, 18000, 'Dinner')
    w.sam.restore(w.id, 12000, 'Dinner')
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expect(e.contested).toEqual(['money'])
    expect(sidesOf(e)).toEqual([18000, 12000])
  })

  it('scenario 14: a removal everyone saw, then two different restores, counts as removed', () => {
    const w = dinner()
    w.sam.remove(w.id)
    sync(w.sam, w.maya)
    sync(w.sam, w.theo)
    w.maya.restore(w.id, 15000, 'Dinner')
    w.theo.restore(w.id, 12000, 'Dinner')
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expect(e.contested).toEqual(['money'])
    // Both restores say "Dinner": the words are decided, but an expense is removed as a whole.
    expect(e.interim).toEqual(['money'])
    expect(sidesOf(e)).toEqual([15000, 12000])
  })

  it('scenario 14b: then resolved by picking the 150.00 restore', () => {
    const w = dinner()
    w.sam.remove(w.id)
    sync(w.sam, w.maya)
    sync(w.sam, w.theo)
    w.maya.restore(w.id, 15000, 'Dinner')
    w.theo.restore(w.id, 12000, 'Dinner')
    converged(w, w.id)
    w.sam.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(amountOf(e)).toBe(15000)
    expectSettled(e)
  })

  it('a removal in the common past is not held back by another removal, only by a live version', () => {
    const w = dinner()
    w.sam.remove(w.id)
    w.maya.remove(w.id)
    sync(w.sam, w.theo)
    w.theo.restore(w.id, 15000, 'Dinner')
    sync(w.sam, w.maya)
    w.maya.restore(w.id, 18000, 'Dinner')
    const e = converged(w, w.id)
    // Both restorers had seen Sam's removal stand. Maya's removal agreed with it.
    expect(e.contested).toEqual(['money'])
    expect(e.status).toBe('removed')
  })

  it('one unchallenged removal among agreeing removals still counts', () => {
    const w = dinner()
    w.sam.remove(w.id)
    w.theo.remove(w.id)
    send(w.theo, w.maya)
    // Maya restores over Theo's removal without having seen Sam's.
    w.maya.restore(w.id, 9000, 'Dinner')
    send(w.sam, w.maya)
    const mine = w.maya.expense(w.id).sides.findIndex((side) => side.author === 'maya')
    w.maya.resolve(w.id, mine)
    sync(w.sam, w.theo)
    w.theo.restore(w.id, 15000, 'Dinner')
    w.sam.restore(w.id, 18000, 'Dinner')
    const e = converged(w, w.id)
    // Every head had seen both removals. Maya's restore challenged Sam's, not Theo's.
    expect(sidesOf(e)).toEqual([9000, 18000, 15000])
    expect(e.contested).toEqual(['money'])
    expect(e.status).toBe('removed')
  })

  it('two different resolutions of an edit against a removal do not let the edit take effect', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.resolve(w.id, 0)
    w.sam.resolve(w.id, 0)
    w.theo.resolve(w.id, 'remove')
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money', 'words'])
    expect(amountOf(e)).toBe(12000)
  })
})

describe('no change is dropped without being seen', () => {
  // The defect that ended per-version bookkeeping of "who last changed this": the words
  // edit named one of the two agreeing amounts, and the other was lost to a change that had not seen it.
  it('two agreeing amounts, one overtaken unseen, stay contested when the other is built on', () => {
    const w = dinner()
    const overtaken = w.maya.edit(w.id, { amountMinor: 15000 })
    const unseen = w.theo.edit(w.id, { amountMinor: 15000 })
    send(w.maya, w.sam)
    const later = w.sam.edit(w.id, { amountMinor: 18000 })
    sync(w.maya, w.theo)
    w.theo.edit(w.id, { description: 'Supper' })
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
    expect(e.interim).toEqual(['money'])
    // Both heads had seen Maya's 150.00.
    expect(amountOf(e)).toBe(15000)
    expect(descriptionOf(e)).toBe('Supper')
    expect(sidesOf(e)).toEqual([18000, 15000])
    expect(w.maya.graph(w.id).current.money).toEqual([later, unseen])
    expect(w.maya.graph(w.id).current.money).not.toContainEqual(overtaken)
  })

  it('is contested the same way without the words edit', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 15000 })
    send(w.maya, w.sam)
    w.sam.edit(w.id, { amountMinor: 18000 })
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
    expect(sidesOf(e)).toEqual([18000, 15000])
  })

  // Found by running the stored-reference fold beside this one, seed 20261116, shrunk.
  it('seed 20261116: a removal that had seen one of two agreeing descriptions contests the other', () => {
    const w = dinner()
    const unseen = w.theo.edit(w.id, { description: "Dinner at Luca's" })
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    send(w.maya, w.theo)
    const removal = w.maya.remove(w.id)
    w.theo.edit(w.id, { amountMinor: 15000 })
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money', 'words'])
    expect(e.interim).toEqual(['money', 'words'])
    expect(e).toMatchObject({ status: 'live', money: money(12000), words: words("Dinner at Luca's") })
    expect(sidesOf(e)).toEqual(['removed', 15000])
    expect(w.maya.graph(w.id).current.words).toEqual([removal, unseen])
  })
})

describe('a resolution picks a side', () => {
  it('is a removal when the side picked is the removal', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.maya, w.theo)
    w.maya.resolve(w.id, 1)
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expectSettled(e)
  })

  it('may remove when no side is a removal', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 18000 })
    sync(w.maya, w.theo)
    w.theo.resolve(w.id, 'remove')
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expectSettled(e)
  })

  it('takes the picked values when the interim value is "removed"', () => {
    const w = dinner()
    w.sam.remove(w.id)
    sync(w.sam, w.maya)
    sync(w.sam, w.theo)
    w.maya.restore(w.id, 15000, 'Supper')
    w.theo.restore(w.id, 18000, 'Brunch')
    sync(w.maya, w.theo)
    const resolution = w.theo.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(e).toMatchObject({ status: 'live', money: money(15000), words: words('Supper') })
    expect(w.maya.graph(w.id).current).toEqual({ money: [resolution], words: [resolution] })
  })

  // Found by fast-check, seed 20261116, as a wrong expectation: the view of a contested
  // expense counted as removed shows no words, though the sides agree on them.
  it('keeps words both restores agree on when the amount was contested at "removed"', () => {
    const w = dinner()
    w.maya.remove(w.id)
    sync(w.maya, w.theo)
    const mine = w.maya.restore(w.id, 15000, 'Supper')
    const theirs = w.theo.restore(w.id, 12000, 'Supper')
    sync(w.maya, w.theo)
    const before = w.theo.expense(w.id)
    expect(before).toMatchObject({ status: 'removed', words: null, contested: ['money'], interim: ['money'] })
    expect(before.sides.map((side) => side.words?.description)).toEqual(['Supper', 'Supper'])
    const resolution = w.theo.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(e).toMatchObject({ status: 'live', money: money(15000), words: words('Supper') })
    expectSettled(e)
    expect(w.maya.graph(w.id).current).toEqual({ money: [resolution], words: [mine, theirs] })
  })
})

describe('the write rules', () => {
  it('an edit changes only the group whose value changed', () => {
    const w = dinner()
    const added = w.maya.graph(w.id).heads[0]?.dot
    const edit = w.maya.edit(w.id, { description: 'Supper' })
    expect(w.maya.graph(w.id).current).toEqual({ money: [added], words: [edit] })
  })

  it('an edit that changes nothing writes nothing, so it cannot contest a concurrent removal', () => {
    const w = dinner()
    const size = w.maya.set.size
    expect(reasonOf(() => w.maya.edit(w.id, {}))).toBe('no-change')
    expect(reasonOf(() => w.maya.edit(w.id, { amountMinor: 12000, description: 'Dinner' }))).toBe('no-change')
    expect(w.maya.set.size).toBe(size)
    w.theo.remove(w.id)
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expectSettled(e)
  })

  it('an edit to the amount, concurrent with a removal, does not carry its unchanged words into the contest', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
  })

  it('refuses to remove a removed expense, or edit one', () => {
    const w = dinner()
    w.maya.remove(w.id)
    const size = w.maya.set.size
    expect(reasonOf(() => w.maya.remove(w.id))).toBe('removed')
    expect(reasonOf(() => w.maya.edit(w.id, { amountMinor: 15000 }))).toBe('removed')
    expect(w.maya.set.size).toBe(size)
  })

  it('refuses values whose shares do not sum to the amount', () => {
    const w = dinner()
    const bad: Values = { money: { ...money(15000), amountMinor: 15001 }, words: words('Dinner') }
    expect(reasonOf(() => draftAdd('e-new', bad))).toBe('values')
    expect(reasonOf(() => draftAdd('e-new', { money: money(100), words: { description: 'x', date: 'soon' } }))).toBe('values')
    expect(reasonOf(() => draftEdit(w.maya.records(), w.id, bad))).toBe('values')
    w.maya.remove(w.id)
    expect(reasonOf(() => draftRestore(w.maya.records(), w.id, bad))).toBe('values')
  })

  it('refuses an expense it has never heard of', () => {
    const w = dinner()
    expect(reasonOf(() => draftEdit(w.maya.records(), 'e-nope', values(1, 'x')))).toBe('unknown-expense')
    expect(reasonOf(() => draftRemove(w.maya.records(), 'e-nope'))).toBe('unknown-expense')
    expect(reasonOf(() => draftRestore(w.maya.records(), 'e-nope', values(1, 'x')))).toBe('unknown-expense')
  })
})

// ---------- restore, and the resolve handle ----------

describe('restore', () => {
  it('writes a live version on a removal, with the values it is given, changing both groups', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.maya.remove(w.id)
    const restore = w.maya.restore(w.id, 9000, 'Lunch')
    const e = converged(w, w.id)
    expect(e).toMatchObject({ status: 'live', money: money(9000), words: words('Lunch') })
    expectSettled(e)
    expect(w.maya.graph(w.id).current).toEqual({ money: [restore], words: [restore] })
  })

  it('is contested by a concurrent restore that differs in either group, even to the old values', () => {
    const w = dinner()
    w.sam.remove(w.id)
    sync(w.sam, w.maya)
    sync(w.sam, w.theo)
    w.maya.restore(w.id, 12000, 'Dinner')
    w.theo.restore(w.id, 12000, 'Supper')
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['words'])
    expect(e.status).toBe('removed')
  })

  it('is refused on an expense that is not removed', () => {
    const w = dinner()
    expect(reasonOf(() => w.maya.restore(w.id, 9000, 'Lunch'))).toBe('not-removed')
  })
})

describe('a resolution takes a handle from the view', () => {
  const contest = () => {
    const w = dinner()
    const ines = new Peer('r-ines', 'ines')
    sync(w.maya, ines)
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    sync(w.maya, w.sam)
    sync(w.theo, w.sam)
    return { ...w, ines }
  }

  it('offers one choice per side and one for removal, only while contested', () => {
    const w = contest()
    const e = w.sam.expense(w.id)
    const choices = [...e.sides.map((side) => side.choose), e.removal]
    expect(choices.every((choice) => typeof choice === 'string')).toBe(true)
    expect(new Set(choices).size).toBe(3)
    expectSettled(w.ines.expense(w.id))
  })

  it('refuses a handle once another head has arrived, and writes nothing', () => {
    const w = contest()
    const choice = w.sam.choice(w.id, 0)
    w.ines.edit(w.id, { amountMinor: 18000 })
    send(w.ines, w.sam)
    const size = w.sam.set.size
    expect(reasonOf(() => w.sam.write(() => draftResolve(w.sam.records(), choice)))).toBe('stale-view')
    expect(w.sam.set.size).toBe(size)
    w.sam.resolve(w.id, 0)
    expectSettled(w.sam.expense(w.id))
  })

  it('refuses a handle for a contest someone has already resolved', () => {
    const w = contest()
    const choice = w.sam.choice(w.id, 'remove')
    sync(w.maya, w.theo)
    w.theo.resolve(w.id, 0)
    send(w.theo, w.sam)
    expect(reasonOf(() => draftResolve(w.sam.records(), choice))).toBe('stale-view')
  })

  it('refuses anything that is not a handle it issued', () => {
    const w = contest()
    const forged = (text: string): ResolveChoice => text as ResolveChoice
    for (const text of ['', 'nonsense', '[]', 'null', JSON.stringify([w.id, [], 0]), JSON.stringify(['e-nope', [], null])]) {
      expect(reasonOf(() => draftResolve(w.sam.records(), forged(text)))).toBe('stale-view')
    }
    const real: unknown = JSON.parse(w.sam.choice(w.id, 0))
    if (!Array.isArray(real)) throw new Error('unreachable')
    expect(reasonOf(() => draftResolve(w.sam.records(), forged(JSON.stringify([real[0], real[1], 7]))))).toBe('stale-view')
    expect(reasonOf(() => draftResolve(w.sam.records(), forged(JSON.stringify([real[0], real[1], -1]))))).toBe('stale-view')
    expect(reasonOf(() => draftResolve(w.sam.records(), forged(JSON.stringify([real[0], real[1], 0, 0]))))).toBe('stale-view')
    const fewer = (real[1] as unknown[]).slice(0, 1)
    expect(reasonOf(() => draftResolve(w.sam.records(), forged(JSON.stringify([real[0], fewer, 0]))))).toBe('stale-view')
    const more = [...(real[1] as unknown[]), ['r-zed', 1]]
    expect(reasonOf(() => draftResolve(w.sam.records(), forged(JSON.stringify([real[0], more, 0]))))).toBe('stale-view')
    expect(reasonOf(() => draftResolve(w.sam.records(), forged(JSON.stringify(real))))).toBe('no error')
  })
})

// ---------- what the fold ignores (I6, I11) ----------

describe('a version the fold cannot read is stored and ignored', () => {
  const rev = (peer: Peer, id: string, change: (body: ExpenseRev) => Body): Dot =>
    peer.write(() => change(draftEdit(peer.records(), id, values(15000, 'Supper'))))

  const ignored = (change: (body: ExpenseRev) => Body): void => {
    const w = dinner()
    const before = JSON.stringify(w.maya.view())
    w.maya.write(() => change(draftEdit(w.maya.records(), w.id, values(15000, 'Supper'))))
    expect(JSON.stringify(w.maya.view())).toBe(before)
  }

  it('reads a well-formed version, so the cases below fail for the reason they name', () => {
    const w = dinner()
    rev(w.maya, w.id, (body) => body)
    expect(amountOf(w.maya.expense(w.id))).toBe(15000)
  })

  it('ignores shares that do not sum to the amount (I6)', () => {
    ignored((body) => ({ ...body, money: { ...body.money, amountMinor: 15001 } }))
    ignored((body) => ({ ...body, money: { ...body.money, split: { kind: 'equal', shares: [] } } }))
    ignored((body) => ({ ...body, money: { ...body.money, split: { kind: 'equal', shares: [{ member: 'maya', amountMinor: 15000.5 }] } } }))
    ignored((body) => ({ ...body, money: { ...body.money, split: { kind: 'equal', shares: [{ member: 'maya', amountMinor: 15000, owes: true }] } } }))
  })

  it('ignores a malformed money or words group', () => {
    ignored((body) => ({ ...body, money: { ...body.money, currency: '' } }))
    ignored((body) => ({ ...body, money: { ...body.money, payers: 7 } }))
    ignored((body) => ({ ...body, money: { ...body.money, split: { ...body.money?.split, kind: 'thirds' } } }))
    ignored((body) => ({ ...body, money: { ...body.money, rate: 2 } }))
    ignored((body) => ({ ...body, money: { ...body.money, split: { ...body.money?.split, rounding: 'up' } } }))
    ignored((body) => ({ ...body, money: null }))
    ignored((body) => ({ ...body, words: { description: 'Supper' } }))
    ignored((body) => ({ ...body, words: { ...body.words, date: 'yesterday' } }))
    ignored((body) => ({ ...body, words: { ...body.words, note: 7 } }))
    ignored((body) => ({ ...body, words: { ...body.words, mood: 'good' } }))
    ignored((body) => ({ ...body, expenseId: '' }))
    ignored((body) => ({ ...body, extra: 1 }))
  })

  it('ignores payers that are empty, repeated, below one unit, or do not sum to the amount', () => {
    ignored((body) => ({ ...body, money: { ...body.money, payers: [] } }))
    ignored((body) => ({ ...body, money: { ...body.money, payers: [{ member: 'maya', amountMinor: 14999 }] } }))
    ignored((body) => ({ ...body, money: { ...body.money, payers: [{ member: 'maya', amountMinor: 15000 }, { member: 'sam', amountMinor: 0 }] } }))
    ignored((body) => ({ ...body, money: { ...body.money, payers: [{ member: 'maya', amountMinor: 7500 }, { member: 'maya', amountMinor: 7500 }] } }))
    ignored((body) => ({ ...body, money: { ...body.money, payers: [{ member: 'maya', amountMinor: 7500.5 }, { member: 'sam', amountMinor: 7499.5 }] } }))
    ignored((body) => ({ ...body, money: { ...body.money, payers: [{ member: 'maya', amountMinor: 15000, share: 1 }] } }))
    ignored((body) => ({ ...body, money: { ...body.money, payers: [{ member: '', amountMinor: 15000 }] } }))
  })

  it('reads several payers, whatever order they were written in', () => {
    const w = dinner()
    const payers = [
      { member: 'sam', amountMinor: 5000 },
      { member: 'maya', amountMinor: 10000 },
    ]
    rev(w.maya, w.id, (body) => ({ ...body, money: { ...body.money, payers } }))
    expect(w.maya.expense(w.id)).toMatchObject({ money: { payers: [payers[1], payers[0]] } })
  })

  // The format before several payers. Unpublished, so not migrated: read strictly, ignored.
  it('ignores money in the single-payer shape, as an edit and as a new expense, without throwing', () => {
    ignored((body) => {
      const { payers, ...rest } = body.money ?? money(15000)
      return { ...body, money: { ...rest, paidBy: payers[0]?.member } }
    })
    const p = new Peer('r-maya', 'maya')
    const { payers, ...rest } = money(9000)
    p.write(() => ({ ...draftAdd('e-old', values(9000, 'Dinner')), money: { ...rest, paidBy: payers[0]?.member } }))
    expect(p.view()).toEqual([])
    expect(fold(p.set).balances.net.every((row) => row.amountMinor === 0)).toBe(true)
  })

  it('reads a note in the words group', () => {
    const w = dinner()
    rev(w.maya, w.id, (body) => ({ ...body, words: { ...body.words, note: 'return tickets' } }))
    expect(w.maya.expense(w.id)).toMatchObject({ words: { description: 'Supper', date: DATE, note: 'return tickets' } })
  })

  it('reads a version that carries one group as changing that group alone', () => {
    const w = dinner()
    w.maya.write(() => ({ type: 'expense.rev', expenseId: w.id, words: words('Supper') }))
    const e = w.maya.expense(w.id)
    expect(e).toMatchObject({ status: 'live', money: money(12000), words: words('Supper') })
    expect(e.history.at(-1)).toMatchObject({ kind: 'changed', groups: ['words'], money: money(12000) })
  })

  it('ignores a version that carries no group, or a group that is not a value', () => {
    const w = dinner()
    const before = JSON.stringify(w.maya.view())
    w.maya.write(() => ({ type: 'expense.rev', expenseId: w.id }))
    w.maya.write(() => ({ type: 'expense.rev', expenseId: w.id, words: words('Supper'), money: null }))
    w.maya.write(() => ({ type: 'expense.rev', expenseId: w.id, money: money(15000), words: 'Supper' }))
    expect(JSON.stringify(w.maya.view())).toBe(before)
  })

  it('ignores a removal of an expense nobody added, and a first version that does not carry every group', () => {
    const w = world()
    w.maya.write(() => ({ type: 'expense.remove', expenseId: 'e-ghost', note: '' }))
    w.maya.write(() => ({ type: 'expense.rev', expenseId: 'e-odd', money: money(100) }))
    w.theo.write(() => ({ type: 'expense.rev', expenseId: 'e-odd', words: words('Odd') }))
    sync(w.maya, w.theo)
    expect(w.maya.view()).toEqual([])
  })

  it('ignores a version whose author had seen only ignored versions, and reads one that had seen a whole one', () => {
    const w = world()
    w.maya.write(() => ({ type: 'expense.rev', expenseId: 'e-odd', money: money(100) }))
    w.maya.write(() => ({ type: 'expense.rev', expenseId: 'e-odd', words: words('Odd') }))
    w.maya.write(() => ({ type: 'expense.remove', expenseId: 'e-odd', note: '' }))
    expect(w.maya.view()).toEqual([])
    // Theo's dot sorts after Maya's and he had not seen hers: only "had seen" can admit the next one.
    w.theo.write(() => draftAdd('e-odd', values(300, 'Whole')))
    w.theo.write(() => ({ type: 'expense.rev', expenseId: 'e-odd', words: words('Even') }))
    sync(w.maya, w.theo)
    const e = w.maya.expense('e-odd')
    expect(e).toMatchObject({ status: 'live', money: money(300), words: words('Even') })
    expect(e.history.map((event) => event.id)).toEqual(['r-theo:1', 'r-theo:2'])
  })

  it('ignores a malformed removal, and record types it does not know', () => {
    const w = dinner()
    const before = JSON.stringify(w.maya.view())
    w.maya.write(() => ({ type: 'expense.remove', expenseId: w.id }))
    w.maya.write(() => ({ type: 'expense.remove', expenseId: w.id, note: 7 }))
    w.maya.write(() => ({ type: 'expense.remove', expenseId: w.id, note: '', parents: [] }))
    w.maya.write(() => ({ type: 'expense.vanish', expenseId: w.id }))
    w.maya.write(() => ({ type: 'member.add', memberId: 'ines', name: 'Inés' }))
    expect(JSON.stringify(w.maya.view())).toBe(before)
  })

  it('folds the rest of the graph as if the ignored version were not there', () => {
    const w = dinner()
    rev(w.maya, w.id, (body) => ({ ...body, money: { ...body.money, amountMinor: 15001 } }))
    w.theo.remove(w.id)
    const e = converged(w, w.id)
    expect(e.status).toBe('removed')
    expectSettled(e)
    expect(e.history.map((event) => event.kind)).toEqual(['added', 'removed'])
  })

  it('reads a version written after an ignored one by what it carries', () => {
    const w = dinner()
    rev(w.maya, w.id, (body) => ({ ...body, money: { ...body.money, amountMinor: 15001 } }))
    w.maya.write(() => ({ type: 'expense.rev', expenseId: w.id, words: words('Brunch') }))
    const e = w.maya.expense(w.id)
    expect(e).toMatchObject({ status: 'live', money: money(12000), words: words('Brunch') })
    expect(e.history).toHaveLength(2)
  })
})

// ---------- ADR-0006: a frozen rate ----------

describe('a rate frozen into the money group (ADR-0006)', () => {
  // 120.00 CHF at 1 CHF = 1.0654 EUR, as minor units.
  const CHF = { to: 'EUR', numerator: 5327, denominator: 5000 }
  const inFrancs = (rate: unknown = CHF): Money => ({ ...money(12000), currency: 'CHF', rate }) as Money

  const writeMoney = (peer: Peer, id: string, m: unknown): Dot => peer.write(() => ({ type: 'expense.rev', expenseId: id, money: m }) as Body)

  it('reads a rate on money in another currency', () => {
    const w = dinner()
    writeMoney(w.maya, w.id, inFrancs())
    expect(w.maya.expense(w.id).money).toEqual(inFrancs())
  })

  it('ignores a rate that is not a currency and two positive safe integers, or that converts to its own currency', () => {
    const cases: unknown[] = [
      2,
      null,
      {},
      { to: 'EUR', numerator: 5327 },
      { ...CHF, extra: 1 },
      { ...CHF, to: '' },
      { ...CHF, to: 7 },
      { ...CHF, to: 'CHF' },
      { ...CHF, numerator: 0 },
      { ...CHF, denominator: 0 },
      { ...CHF, numerator: -5327 },
      { ...CHF, numerator: 53.27 },
      { ...CHF, denominator: Number.MAX_SAFE_INTEGER + 1 },
      { ...CHF, numerator: '5327' },
    ]
    for (const rate of cases) {
      const w = dinner()
      const before = JSON.stringify(w.maya.view())
      writeMoney(w.maya, w.id, inFrancs(rate))
      expect(JSON.stringify(w.maya.view())).toBe(before)
    }
  })

  it('refuses to draft money with an unreadable rate', () => {
    expect(reasonOf(() => draftAdd('e-x', { money: inFrancs({ ...CHF, numerator: 0 }), words: words('Fondue') }))).toBe('values')
    const w = dinner()
    expect(reasonOf(() => draftEdit(w.maya.records(), w.id, { money: inFrancs({ ...CHF, to: 'CHF' }), words: words('Dinner') }))).toBe('values')
  })

  it('treats a changed rate as a money edit, carrying the money group alone', () => {
    const w = dinner()
    writeMoney(w.maya, w.id, inFrancs())
    const body = draftEdit(w.maya.records(), w.id, { money: inFrancs({ ...CHF, numerator: 5400 }), words: words('Dinner') })
    expect(body).toEqual({ type: 'expense.rev', expenseId: w.id, money: inFrancs({ ...CHF, numerator: 5400 }) })
  })

  it('names the seq of the version that wrote the money shown, as `rotation`', () => {
    const w = dinner()
    expect(w.maya.expense(w.id).rotation).toBe(1)
    w.maya.edit(w.id, { description: 'Supper' })
    expect(w.maya.expense(w.id).rotation).toBe(1)
    w.maya.edit(w.id, { amountMinor: 15000 })
    expect(w.maya.expense(w.id).rotation).toBe(3)
    // Contested, the money shown is the interim value, written at maya:3.
    sync(w.maya, w.theo)
    w.maya.edit(w.id, { amountMinor: 16000 })
    w.theo.edit(w.id, { amountMinor: 17000 })
    expect(converged(w, w.id)).toMatchObject({ contested: ['money'], rotation: 3 })
    const v = dinner()
    v.maya.remove(v.id)
    expect(v.maya.expense(v.id).rotation).toBe(0)
  })

  it('takes the lowest dot among agreeing money changes, so every peer rotates alike', () => {
    const w = dinner()
    w.theo.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { description: 'Supper' })
    w.maya.edit(w.id, { amountMinor: 15000 })
    const e = converged(w, w.id)
    expectSettled(e)
    expect(e.rotation).toBe(2)
  })

  it('contests two concurrent edits that differ only in the rate, and not two that agree', () => {
    const w = dinner()
    writeMoney(w.maya, w.id, inFrancs())
    writeMoney(w.theo, w.id, inFrancs({ ...CHF, numerator: 5400 }))
    const e = converged(w, w.id)
    expect(e.contested).toEqual(['money'])
    expect(e.sides.map((side) => side.money?.rate)).toEqual([CHF, { ...CHF, numerator: 5400 }])

    const v = dinner()
    writeMoney(v.maya, v.id, inFrancs())
    writeMoney(v.theo, v.id, inFrancs())
    expectSettled(converged(v, v.id))
  })
})

// ---------- purity (I4, I5) ----------

describe('the fold is a pure function of the set', () => {
  it('has no wall clock in its input type', () => {
    const record: Record = { dot: { replica: 'r', seq: 1 }, deps: {}, author: 'maya', wall: 1_800_000_000_000, body: { type: 'test.note' } }
    const input = forFold(record)
    // @ts-expect-error the fold's input has no wall clock (I5)
    const read = (): unknown => input.wall
    expect(read()).toBeUndefined()
    expect(Object.keys(input).sort()).toEqual(['author', 'body', 'deps', 'dot'])
  })

  it('gives the same bytes whatever order the records are handed over in', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    w.theo.edit(w.id, { amountMinor: 15000 })
    w.sam.add('Taxi', 3000, 'sam')
    sync(w.maya, w.theo)
    w.maya.edit(w.id, { amountMinor: 18000 })
    w.theo.remove(w.id)
    converged(w, w.id)
    const records = w.maya.records()
    const expected = JSON.stringify(foldExpenses(records))
    expect(JSON.stringify(foldExpenses([...records].reverse()))).toBe(expected)
    expect(JSON.stringify(foldExpenses(shuffled(records, 7)))).toBe(expected)
  })

  it('does not change its input', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.remove(w.id)
    converged(w, w.id)
    const records = w.maya.records()
    const before = JSON.stringify(records)
    foldExpenses(records)
    expect(JSON.stringify(records)).toBe(before)
  })

  it('lists expenses by id in code-unit order', () => {
    const w = world()
    for (const id of ['e-b', 'e-B', 'e-a', 'e-10', 'e-9']) w.maya.write(() => draftAdd(id, values(100, id)))
    expect(w.maya.view().map((e) => e.id)).toEqual(['e-10', 'e-9', 'e-B', 'e-a', 'e-b'])
  })
})

// ---------- history ----------

describe('history', () => {
  it('says how a contested expense got here, in causal terms, with no clock', () => {
    const w = dinner()
    const edit = keyOf(w.maya.edit(w.id, { amountMinor: 15000 }))
    const removal = keyOf(w.theo.remove(w.id))
    sync(w.maya, w.sam)
    sync(w.theo, w.sam)
    const resolution = keyOf(w.sam.resolve(w.id, 0))
    const e = converged(w, w.id)
    expectSettled(e)
    const dinner_ = values(12000, 'Dinner')
    expect(e.history).toEqual([
      { id: 'r-maya:1', kind: 'added', author: 'maya', groups: ['money', 'words'], money: money(12000), words: words('Dinner'), was: null, unseen: [], between: [], kept: [] },
      { id: edit, kind: 'changed', author: 'maya', groups: ['money'], money: money(15000), words: words('Dinner'), was: dinner_, unseen: [removal], between: [], kept: [] },
      { id: removal, kind: 'removed', author: 'theo', groups: ['money', 'words'], money: null, words: null, was: dinner_, unseen: [edit], between: [], kept: [] },
      // Sam saw a contest, so what Sam was looking at is its interim value.
      { id: resolution, kind: 'resolved', author: 'sam', groups: ['money', 'words'], money: money(15000), words: words('Dinner'), was: dinner_, unseen: [], between: [edit, removal], kept: [edit] },
    ])
    expect(JSON.stringify(e.history)).not.toMatch(/wall|18000000/)
  })

  it('records a resolution by removal, naming the side that agreed', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    const removal = keyOf(w.theo.remove(w.id))
    sync(w.maya, w.theo)
    w.maya.resolve(w.id, 'remove')
    const e = converged(w, w.id)
    expect(e.history.at(-1)).toMatchObject({ kind: 'resolved', author: 'maya', money: null, words: null, kept: [removal] })
  })

  it('records a removal chosen over two edits as keeping neither', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    w.theo.edit(w.id, { amountMinor: 18000 })
    sync(w.maya, w.theo)
    w.theo.resolve(w.id, 'remove')
    const e = converged(w, w.id)
    expect(e.history.at(-1)).toMatchObject({ kind: 'resolved', kept: [] })
    expect(e.history.at(-1)?.between).toHaveLength(2)
  })

  it('names every side that held the values a resolution kept', () => {
    const w = dinner()
    const a = keyOf(w.maya.edit(w.id, { amountMinor: 15000 }))
    const b = keyOf(w.theo.edit(w.id, { amountMinor: 15000 }))
    w.sam.edit(w.id, { amountMinor: 18000 })
    converged(w, w.id)
    w.sam.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(e.history.at(-1)).toMatchObject({ kind: 'resolved', groups: ['money'], kept: [a, b] })
  })

  it('names a side as kept only if it held every value the resolution decided', () => {
    const w = dinner()
    w.sam.remove(w.id)
    sync(w.sam, w.maya)
    sync(w.sam, w.theo)
    const picked = keyOf(w.maya.restore(w.id, 15000, 'Supper'))
    w.theo.restore(w.id, 18000, 'Brunch')
    // Sam's restore has the amount Maya's has and the description Theo's has.
    w.sam.restore(w.id, 15000, 'Brunch')
    converged(w, w.id)
    w.theo.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(e.history.at(-1)).toMatchObject({ kind: 'resolved', groups: ['money', 'words'], kept: [picked] })
  })

  it('shows a resolution with the amount both sides agreed on, though the contest counted as removed', () => {
    const w = dinner()
    w.sam.remove(w.id)
    sync(w.sam, w.maya)
    sync(w.sam, w.theo)
    w.maya.restore(w.id, 15000, 'Supper')
    w.theo.restore(w.id, 15000, 'Brunch')
    sync(w.maya, w.theo)
    expect(w.theo.expense(w.id)).toMatchObject({ status: 'removed', contested: ['words'] })
    const resolution = w.theo.resolve(w.id, 0)
    const e = converged(w, w.id)
    expect(w.maya.set.get(resolution)?.body).toEqual({ type: 'expense.rev', expenseId: w.id, words: words('Supper') })
    expect(e.history.at(-1)).toMatchObject({ kind: 'resolved', groups: ['words'], money: money(15000), words: words('Supper') })
  })

  it('records a merge without a clash as two changes that had not seen each other', () => {
    const w = dinner()
    const a = keyOf(w.maya.edit(w.id, { description: "Dinner at Luca's" }))
    const b = keyOf(w.theo.edit(w.id, { amountMinor: 15000 }))
    const e = converged(w, w.id)
    expect(e.history.map((event) => [event.kind, event.groups, event.unseen])).toEqual([
      ['added', ['money', 'words'], []],
      ['changed', ['words'], [b]],
      ['changed', ['money'], [a]],
    ])
  })

  it('records a restore, and puts every event after everything its author had seen', () => {
    const w = dinner()
    w.theo.remove(w.id)
    sync(w.theo, w.sam)
    // Sam has written less than Theo, so dot order alone would not do.
    w.sam.restore(w.id, 9000, 'Lunch')
    sync(w.sam, w.maya)
    w.maya.edit(w.id, { description: 'Late lunch' })
    const e = converged(w, w.id)
    expect(e.history.map((event) => [event.kind, event.author])).toEqual([
      ['added', 'maya'],
      ['removed', 'theo'],
      ['restored', 'sam'],
      ['changed', 'maya'],
    ])
    expect(e.history.at(-2)).toMatchObject({ groups: ['money', 'words'], money: money(9000) })
  })

  // "You changed the amount from 42.50 to 46.00" (07-expense-4) needs the value replaced.
  it('says what its author was looking at when each version was written', () => {
    const w = dinner()
    w.maya.edit(w.id, { amountMinor: 15000 })
    sync(w.maya, w.theo)
    w.theo.remove(w.id)
    sync(w.theo, w.sam)
    w.sam.restore(w.id, 9000, 'Lunch')
    const e = converged(w, w.id)
    expect(e.history.map((event) => event.was)).toEqual([null, values(12000, 'Dinner'), values(15000, 'Dinner'), null])
  })

  it('shows a merged state no single version records as what a later author was looking at', () => {
    const w = dinner()
    w.maya.edit(w.id, { description: "Dinner at Luca's" })
    w.theo.edit(w.id, { amountMinor: 15000 })
    converged(w, w.id)
    w.sam.remove(w.id)
    const e = converged(w, w.id)
    expect(e.history.at(-1)).toMatchObject({ kind: 'removed', was: values(15000, "Dinner at Luca's") })
  })

  it('keeps the history of a contested expense, with the open sides last', () => {
    const w = dinner()
    const edit = keyOf(w.maya.edit(w.id, { amountMinor: 15000 }))
    const removal = keyOf(w.theo.remove(w.id))
    const e = converged(w, w.id)
    expect(e.history.map((event) => event.id)).toEqual(['r-maya:1', edit, removal])
    expect(e.sides.map((side) => side.event)).toEqual([edit, removal])
  })
})

// ---------- random interleavings ----------

const AMOUNTS = [12000, 15000, 18000]
const WORDS = ['Dinner', "Dinner at Luca's", 'Supper']
const MAX_PEERS = 4

type Edit = { amount: number | null; words: number | null }
type Op =
  | { t: 'add'; p: number; amount: number; words: number }
  | { t: 'edit'; p: number; e: number; change: Edit }
  | { t: 'restore'; p: number; e: number; amount: number; words: number }
  | { t: 'remove'; p: number; e: number }
  | { t: 'resolve'; p: number; e: number; side: number | null }
  | { t: 'merge'; p: number; q: number; e: number; amount: number; words: number }
  | { t: 'agree'; p: number; q: number; r: number; e: number; amount: number; other: number; words: number }
  | { t: 'sync'; p: number; q: number }
  | { t: 'deliver'; p: number; q: number; limit: number; seed: number }

const peerIndex = fc.nat(MAX_PEERS - 1)
const amountIndex = fc.nat(AMOUNTS.length - 1)
const wordsIndex = fc.nat(WORDS.length - 1)
// Mostly one group at a time, so concurrent edits merge as often as they clash.
const editArb: fc.Arbitrary<Edit> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ amount: amountIndex, words: fc.constant(null) }) },
  { weight: 4, arbitrary: fc.record({ amount: fc.constant(null), words: wordsIndex }) },
  { weight: 1, arbitrary: fc.record({ amount: amountIndex, words: wordsIndex }) },
)
const expenseIndex = fc.nat(2)
const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 1, arbitrary: fc.record({ t: fc.constant('add' as const), p: peerIndex, amount: amountIndex, words: wordsIndex }) },
  { weight: 9, arbitrary: fc.record({ t: fc.constant('edit' as const), p: peerIndex, e: expenseIndex, change: editArb }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('restore' as const), p: peerIndex, e: expenseIndex, amount: amountIndex, words: wordsIndex }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant('remove' as const), p: peerIndex, e: expenseIndex }) },
  { weight: 6, arbitrary: fc.record({ t: fc.constant('resolve' as const), p: peerIndex, e: expenseIndex, side: fc.option(fc.nat(2), { freq: 2 }) }) },
  // Two peers change different groups of one expense and exchange them: a silent merge
  // held as two heads, which later operations may then contest. Rare without this.
  {
    weight: 3,
    arbitrary: fc.record({ t: fc.constant('merge' as const), p: peerIndex, q: peerIndex, e: expenseIndex, amount: amountIndex, words: wordsIndex }),
  },
  // Two peers make the same change, a third overtakes one of them unseen, and one of
  // the two builds on both in the other group. 9 runs in 300 without this.
  {
    weight: 2,
    arbitrary: fc.record({
      t: fc.constant('agree' as const),
      p: peerIndex,
      q: peerIndex,
      r: peerIndex,
      e: expenseIndex,
      amount: amountIndex,
      other: amountIndex,
      words: wordsIndex,
    }),
  },
  { weight: 5, arbitrary: fc.record({ t: fc.constant('sync' as const), p: peerIndex, q: peerIndex }) },
  { weight: 5, arbitrary: fc.record({ t: fc.constant('deliver' as const), p: peerIndex, q: peerIndex, limit: fc.integer({ min: 1, max: 4 }), seed: fc.nat() }) },
)
// size 'max': without it fast-check keeps arrays near ten long and most histories trivial.
const runArb = fc.record({
  peers: fc.integer({ min: 2, max: MAX_PEERS }),
  ops: fc.array(opArb, { minLength: 8, maxLength: 60, size: 'max' }),
  finalSeed: fc.nat(),
})

function shuffled<T>(xs: readonly T[], seed: number): T[] {
  const out = [...xs]
  let s = seed >>> 0
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    const j = s % (i + 1)
    const a = out[i]
    const b = out[j]
    if (a !== undefined && b !== undefined) [out[i], out[j]] = [b, a]
  }
  return out
}

// Offers records in a random order. Ones the receiver cannot take yet are offered again.
function deliver(from: Peer, to: Peer, limit: number, seed: number): void {
  let pending = shuffled(from.set.delta(to.set.vector()), seed)
  let sent = 0
  for (let progress = true; progress && sent < limit; ) {
    progress = false
    const next: Record[] = []
    for (const record of pending) {
      if (sent < limit && to.set.ingest(record) === 'added') {
        sent++
        progress = true
      } else next.push(record)
    }
    pending = next
  }
}

const SHAPES = [
  'concurrent removals of one expense',
  'concurrent identical edits to one group',
  'a plain contest: one head, then two versions that differ',
  'merged silently, then contested on top of both heads',
  'two different resolutions of one contest',
  'two different restores of one removal',
  'money contested while a concurrent words edit merges',
  'a contested expense whose interim value is "removed"',
  'a contested expense at the end of the run',
  'a removed expense restored',
  'a contest resolved',
  'more than two heads',
  'more than two peers',
  'two agreeing current changes, then one is built on',
  'one of two agreeing changes built on, the other overtaken unseen',
] as const
type Shape = (typeof SHAPES)[number]
type Tally = { shapes: Set<Shape>; applied: number; refused: number; versions: number }

type Version = FoldRecord & { body: ExpenseRev | ExpenseRemove }

// The harness writes only through drafts, so every expense record is a readable version.
const versionsOf = (records: readonly FoldRecord[]): Map<string, Version[]> => {
  const by = new Map<string, Version[]>()
  for (const record of records) {
    if (record.body.type !== 'expense.rev' && record.body.type !== 'expense.remove') continue
    const version = record as Version
    by.set(version.body.expenseId, [...(by.get(version.body.expenseId) ?? []), version])
  }
  return by
}

const graphOf = (records: readonly FoldRecord[], id: string): Graph => {
  const graph = expenseGraph(records, id)
  if (graph === undefined) throw new Error('unreachable')
  return graph
}

const sameDot = (a: Dot, b: Dot): boolean => a.replica === b.replica && a.seq === b.seq
const changes = (v: Version, g: Group): boolean => v.body.type === 'expense.remove' || v.body[g] !== undefined
const setTo = (v: Version, g: Group): unknown => (v.body.type === 'expense.remove' ? null : v.body[g])
const stateOf = (graph: Graph, g: Group): unknown => (graph.state.status === 'live' ? graph.state[g] : null)

// Pairs of concurrent versions whose authors had seen exactly the same graph: ADR-0016
// says what each such pair must fold to on top of that graph.
function classifyPairs(records: readonly FoldRecord[], tally: Tally): void {
  for (const [id, vs] of versionsOf(records)) {
    tally.versions = Math.max(tally.versions, vs.length)
    for (const a of vs) {
      for (const b of vs) {
        if (keyOf(a.dot) >= keyOf(b.dot) || !concurrent(a, b)) continue
        const past = vs.filter((v) => inPast(v.dot, a))
        const pastOfB = vs.filter((v) => inPast(v.dot, b))
        const bothRemove = a.body.type === 'expense.remove' && b.body.type === 'expense.remove'
        if (bothRemove) tally.shapes.add('concurrent removals of one expense')
        if (past.length !== pastOfB.length || !past.every((v) => inPast(v.dot, b))) continue

        const before = graphOf(past, id)
        const after = graphOf([...past, a, b], id)
        const both = GROUPS.filter((g) => changes(a, g) && changes(b, g))
        const same = both.filter((g) => sameContent(setTo(a, g), setTo(b, g)))
        const differ = same.length < both.length

        if (bothRemove) {
          expect(after.state.status).toBe('removed')
          expect(after.contested).toEqual([])
        }
        if (!bothRemove && same.length > 0) {
          tally.shapes.add('concurrent identical edits to one group')
          for (const g of same) {
            expect(after.contested).not.toContain(g)
            // The other group can be contested at "removed"; the agreed group is then decided but not shown.
            expect(after.open.includes(g) || after.state.status === 'removed' || sameContent(stateOf(after, g), setTo(a, g))).toBe(true)
          }
        }
        if (!differ) {
          expect(after.contested).toEqual([])
          continue
        }
        // Whatever the pair disagrees about, the last state both had seen still counts.
        expect(after.contested.length).toBeGreaterThan(0)
        for (const g of after.open) expect(stateOf(after, g)).toEqual(stateOf(before, g))
        if (before.contested.length > 0) tally.shapes.add('two different resolutions of one contest')
        else if (before.state.status === 'removed') {
          tally.shapes.add('two different restores of one removal')
          expect(after.state.status).toBe('removed')
        } else if (before.heads.length > 1) tally.shapes.add('merged silently, then contested on top of both heads')
        else tally.shapes.add('a plain contest: one head, then two versions that differ')
      }
    }
  }
}

const unseenBy = (among: readonly Version[]): Version[] => among.filter((v) => !among.some((other) => inPast(v.dot, other)))

// Worked out from the records alone: a change to a group is either seen by another
// change to that group or is one of the current ones, and they are contested iff they differ.
function expectNothingDropped(records: readonly FoldRecord[], tally: Tally): void {
  for (const [id, vs] of versionsOf(records)) {
    const graph = graphOf(records, id)
    for (const g of GROUPS) {
      const changers = vs.filter((v) => changes(v, g))
      const current = unseenBy(changers)
      expect(graph.current[g].map(keyOf)).toEqual(current.map((v) => keyOf(v.dot)).sort())
      expect(graph.contested.includes(g)).toBe(current.some((v) => !sameContent(setTo(v, g), setTo(current[0] ?? v, g))))
      for (const built of vs) {
        if (changes(built, g)) continue
        const under = unseenBy(changers.filter((v) => inPast(v.dot, built)))
        if (under.length < 2) continue
        tally.shapes.add('two agreeing current changes, then one is built on')
        const sees = (v: Version): number => under.filter((u) => inPast(u.dot, v)).length
        if (changers.some((v) => sees(v) > 0 && sees(v) < under.length)) tally.shapes.add('one of two agreeing changes built on, the other overtaken unseen')
      }
    }
  }
}

const expectCoherent = (e: ExpenseView): void => {
  // Otherwise it would show an interim value with nothing for anyone to resolve.
  if (e.contested.length === 0) expect(e.interim).toEqual([])
  for (const g of e.contested) expect(e.interim).toContain(g)
  expect(e.sides.length > 1).toBe(e.contested.length > 0)
  expect(e.removal === null).toBe(e.contested.length === 0)
  if (e.contested.length === 0) expect(e.sides).toEqual([])
  expect(e.history.length).toBeGreaterThan(0)
  expect(e.history[0]?.kind).toBe('added')
}

function classifyState(peer: Peer, tally: Tally, atEnd: boolean): void {
  const records = peer.records()
  expectNothingDropped(records, tally)
  for (const e of foldExpenses(records)) {
    expectCoherent(e)
    const graph = graphOf(records, e.id)
    if (graph.heads.length > 2) tally.shapes.add('more than two heads')
    if (e.contested.length === 0) continue
    if (e.status === 'removed') tally.shapes.add('a contested expense whose interim value is "removed"')
    if (atEnd) tally.shapes.add('a contested expense at the end of the run')
    const latest = graph.state.status === 'live' ? graph.current.words[0] : undefined
    if (latest && e.interim.length === 1 && e.interim[0] === 'money' && graph.heads.some((h) => !sameDot(h.dot, latest) && !inPast(latest, h))) {
      tally.shapes.add('money contested while a concurrent words edit merges')
    }
  }
}

// Each write is checked against what ADR-0016 says the writer must then see.
function apply(op: Op, peers: readonly Peer[], tally: Tally): void {
  const pick = <T>(xs: readonly T[], i: number): T => {
    const x = xs[i % Math.max(xs.length, 1)]
    if (x === undefined) throw new ExpenseError('unknown-expense')
    return x
  }
  const p = pick(peers, op.p)
  const target = (i: number): ExpenseView => pick(p.view(), i)
  switch (op.t) {
    case 'add': {
      const id = p.add(pick(WORDS, op.words), pick(AMOUNTS, op.amount))
      expect(p.expense(id)).toMatchObject({ status: 'live', money: money(pick(AMOUNTS, op.amount)), words: words(pick(WORDS, op.words)) })
      return
    }
    case 'edit': {
      const before = target(op.e)
      const change = {
        ...(op.change.amount === null ? {} : { amountMinor: pick(AMOUNTS, op.change.amount) }),
        ...(op.change.words === null ? {} : { description: pick(WORDS, op.change.words) }),
      }
      p.edit(before.id, change)
      const after = p.expense(before.id)
      expect(after.contested).toEqual([])
      expect(amountOf(after)).toBe(change.amountMinor ?? amountOf(before))
      expect(descriptionOf(after)).toBe(change.description ?? descriptionOf(before))
      return
    }
    case 'remove': {
      const { id } = target(op.e)
      p.remove(id)
      expect(p.expense(id)).toMatchObject({ status: 'removed', contested: [] })
      return
    }
    case 'restore': {
      const { id } = target(op.e)
      p.restore(id, pick(AMOUNTS, op.amount), pick(WORDS, op.words))
      expect(p.expense(id)).toMatchObject({ status: 'live', contested: [], money: money(pick(AMOUNTS, op.amount)), words: words(pick(WORDS, op.words)) })
      tally.shapes.add('a removed expense restored')
      return
    }
    case 'resolve': {
      const before = target(op.e)
      const side = op.side === null ? null : pick(before.sides, op.side)
      const merged = p.graph(before.id).parts
      p.resolve(before.id, op.side === null ? 'remove' : op.side % Math.max(before.sides.length, 1))
      const after = p.expense(before.id)
      expect(after.contested).toEqual([])
      expect(p.graph(before.id).heads).toHaveLength(1)
      if (side === null || side.status === 'removed') expect(after.status).toBe('removed')
      else {
        expect(after.status).toBe('live')
        // A group that was not open keeps its merged value, shown or not (seed 20261116).
        for (const g of GROUPS) expect(after[g]).toEqual(before.interim.includes(g) ? side[g] : merged[g])
      }
      tally.shapes.add('a contest resolved')
      return
    }
    case 'merge': {
      const q = pick(peers, op.q)
      const { id } = target(op.e)
      // Either edit may be refused, and q may not hold the expense yet.
      reasonOf(() => p.edit(id, { description: pick(WORDS, op.words) }))
      if (q.view().some((e) => e.id === id)) reasonOf(() => q.edit(id, { amountMinor: pick(AMOUNTS, op.amount) }))
      sync(p, q)
      return
    }
    case 'agree': {
      const q = pick(peers, op.q)
      const r = pick(peers, op.r)
      const { id } = target(op.e)
      const holds = (peer: Peer): boolean => peer.view().some((e) => e.id === id)
      // Any step may be refused, and the peers may be the same one.
      reasonOf(() => p.edit(id, { amountMinor: pick(AMOUNTS, op.amount) }))
      if (holds(q)) reasonOf(() => q.edit(id, { amountMinor: pick(AMOUNTS, op.amount) }))
      send(p, r)
      reasonOf(() => r.edit(id, { amountMinor: pick(AMOUNTS, op.other) }))
      sync(p, q)
      reasonOf(() => q.edit(id, { description: pick(WORDS, op.words) }))
      return
    }
    case 'sync': {
      const q = pick(peers, op.q)
      deliver(p, q, Number.POSITIVE_INFINITY, op.p * 31 + op.q)
      deliver(q, p, Number.POSITIVE_INFINITY, op.p * 31 + op.q + 1)
      return
    }
    case 'deliver':
      deliver(pick(peers, op.q), p, op.limit, op.seed)
  }
}

function run(count: number, ops: readonly Op[], finalSeed: number, tally: Tally): void {
  const peers = Array.from({ length: count }, (_, i) => new Peer(`r${i}`, `m${i}`, i * HOUR))
  const [first, ...rest] = peers
  if (first === undefined) throw new Error('unreachable')
  first.add('Dinner', 12000)
  for (const other of rest) sync(first, other)
  if (count > 2) tally.shapes.add('more than two peers')

  for (const op of ops) {
    try {
      apply(op, peers, tally)
      tally.applied++
    } catch (error) {
      if (!(error instanceof ExpenseError)) throw error
      tally.refused++
    }
    // Every peer can fold whatever it holds, mid-sync included.
    for (const peer of peers) classifyState(peer, tally, false)
  }

  const pairs = shuffled(
    peers.flatMap((a) => peers.filter((b) => b !== a).map((b) => [a, b] as const)),
    finalSeed,
  )
  for (let round = 0; round < count; round++) for (const [a, b] of pairs) deliver(a, b, Number.POSITIVE_INFINITY, finalSeed + round)

  const records = first.records()
  const view = JSON.stringify(first.view())
  for (const peer of peers) {
    expect(peer.set.size).toBe(first.set.size)
    expect(JSON.stringify(peer.view())).toBe(view)
  }
  expect(JSON.stringify(foldExpenses(shuffled(records, finalSeed)))).toBe(view)
  classifyPairs(records, tally)
  classifyState(first, tally, true)
}

describe('any interleaving of add, edit, remove, restore and resolve', () => {
  const RUNS = 300
  const counts = new Map<Shape, number>(SHAPES.map((shape) => [shape, 0]))
  const totals = { runs: 0, applied: 0, refused: 0, versions: 0 }

  it('gives every peer the same view, and each shape the value ADR-0016 says it has', () => {
    fc.assert(
      fc.property(runArb, ({ peers, ops, finalSeed }) => {
        const tally: Tally = { shapes: new Set(), applied: 0, refused: 0, versions: 0 }
        run(peers, ops, finalSeed, tally)
        totals.runs++
        totals.applied += tally.applied
        totals.refused += tally.refused
        totals.versions = Math.max(totals.versions, tally.versions)
        for (const shape of tally.shapes) counts.set(shape, (counts.get(shape) ?? 0) + 1)
      }),
      { numRuns: RUNS, seed: 20261116 },
    )
  }, 60_000)

  it('reached every shape often enough to have tested it', () => {
    const share = (shape: Shape): number => (counts.get(shape) ?? 0) / totals.runs
    expect(totals.runs).toBe(RUNS)
    // Counted at 300 runs: the rarest, an interim value of "removed", is in about 4%.
    for (const shape of SHAPES) expect([shape, share(shape) > 0.02]).toEqual([shape, true])
    expect(totals.applied / totals.runs).toBeGreaterThan(15)
    expect(totals.versions).toBeGreaterThan(8)
  })
})
