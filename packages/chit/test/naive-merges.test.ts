// Two merges chit does not use, each beside chit on the same history (ADR-0002, ADR-0016).
// The naive merges are written here as foils; nothing outside this file uses them.
import { describe, expect, it } from 'vitest'
import type { Dot, MemberId, VersionVector } from '../src/index.ts'
import { concurrent, ManualRuntime, MemorySigner, MemoryStorage, Replica } from '../src/index.ts'
import type { View } from '../src/fold/index.ts'
import { type ExpenseInput, identityKey, syncPort } from '../src/replica.ts'

const MINUTE = 60_000

const phone = async (from: Replica, storage: MemoryStorage, member: MemberId, key: string): Promise<Replica> => {
  const own = new MemoryStorage()
  for await (const batch of storage.load(from.group)) await own.append(from.group, batch)
  await own.setMeta(identityKey(from.group), member)
  return Replica.open({ storage: own, runtime: new ManualRuntime(1), signer: new MemorySigner(key) }, from.group)
}

const sync = async (...phones: Replica[]): Promise<void> => {
  for (const a of phones) for (const b of phones) if (a !== b) await syncPort(b).receive(syncPort(a).delta(syncPort(b).vector()))
}

const expenseOf = (view: View, id: string) => {
  const e = view.expenses.find((x) => x.id === id)
  if (e === undefined) throw new Error(`no expense ${id}`)
  return e
}

const netSum = (view: View): number => view.balances.net.reduce((sum, row) => sum + row.amountMinor, 0)

describe('a hybrid logical clock orders what neither phone had seen (ADR-0002)', () => {
  // Kulkarni et al., "Logical Physical Clocks", OPODIS 2014: l is the largest physical time
  // heard of, c breaks ties. Every pair of timestamps compares; that is the point of it.
  type Hlc = { readonly l: number; readonly c: number; readonly node: string }
  const send = (last: Hlc, physical: number): Hlc =>
    physical > last.l ? { l: physical, c: 0, node: last.node } : { l: last.l, c: last.c + 1, node: last.node }
  const receive = (last: Hlc, heard: Hlc, physical: number): Hlc => {
    const l = Math.max(last.l, heard.l, physical)
    const c = l === last.l && l === heard.l ? Math.max(last.c, heard.c) + 1 : l === last.l ? last.c + 1 : l === heard.l ? heard.c + 1 : 0
    return { l, c, node: last.node }
  }
  const compare = (a: Hlc, b: Hlc): number => a.l - b.l || a.c - b.c || (a.node < b.node ? -1 : a.node > b.node ? 1 : 0)

  // Maya writes the boat at 14:00. Theo and Sam both receive it, then lose signal.
  // Theo edits at 14:02 by his clock; Sam deletes at 14:01 by his, which runs `skew` fast.
  const story = (skew: number) => {
    const two = 14 * 60 * MINUTE
    const add = send({ l: 0, c: 0, node: 'maya' }, two)
    const theoHeard = receive({ l: 0, c: 0, node: 'theo' }, add, two + 30_000)
    const samHeard = receive({ l: 0, c: 0, node: 'sam' }, add, two + 30_000 + skew)
    const edit = send(theoHeard, two + 2 * MINUTE)
    const remove = send(samHeard, two + 1 * MINUTE + skew)
    return { edit, remove }
  }
  // What each phone had seen, as chit records it: both had Maya's one record, and their own.
  const edit: { dot: Dot; deps: VersionVector } = { dot: { replica: 'theo', seq: 1 }, deps: { maya: 1, theo: 0 } }
  const remove: { dot: Dot; deps: VersionVector } = { dot: { replica: 'sam', seq: 1 }, deps: { maya: 1, sam: 0 } }

  it('puts one of two unrelated writes after the other, and which one depends only on a clock', () => {
    const right = story(0)
    const fast = story(5 * MINUTE)
    expect(compare(right.edit, right.remove)).toBeGreaterThan(0)
    expect(compare(fast.edit, fast.remove)).toBeLessThan(0)
    // Last-writer-wins on that order: the edit survives with true clocks, the delete with Sam's.
    const winner = (s: { edit: Hlc; remove: Hlc }) => (compare(s.edit, s.remove) > 0 ? 'edit' : 'delete')
    expect([winner(right), winner(fast)]).toEqual(['edit', 'delete'])
  })

  it('version vectors say the same two writes are concurrent, whatever the clocks', () => {
    expect(concurrent(edit, remove)).toBe(true)
  })

  it('chit keeps both and asks; every phone counts what both had seen meanwhile', async () => {
    const storage = new MemoryStorage()
    const maya = await Replica.createGroup({ storage, runtime: new ManualRuntime(1), signer: new MemorySigner('maya') }, { name: 'Ferry', currency: 'EUR', member: 'Maya' })
    const theoId = await maya.addMember('Theo')
    const samId = await maya.addMember('Sam')
    const among = [maya.member, theoId, samId]
    const boat = (amountMinor: number): ExpenseInput => ({
      amountMinor,
      payers: [{ member: maya.member, amountMinor }],
      split: { kind: 'equal', members: among },
      description: 'Boat tickets',
      date: '2026-03-07',
    })
    const id = await maya.addExpense(boat(12000))
    const theo = await phone(maya, storage, theoId, 'theo')
    const sam = await phone(maya, storage, samId, 'sam')
    await sync(maya, theo, sam)

    await theo.editExpense(id, boat(15000))
    await sam.removeExpense(id)
    await sync(maya, theo, sam)

    const views = [maya, theo, sam].map((r) => r.getSnapshot())
    for (const view of views) {
      const e = expenseOf(view, id)
      expect(e.status).toBe('live')
      expect(e.status === 'live' && e.money.amountMinor).toBe(12000)
      expect(e.removal).not.toBeNull()
      expect(e.sides.some((s) => s.status === 'live' && s.money.amountMinor === 15000)).toBe(true)
    }
    expect(JSON.stringify(views[1])).toBe(JSON.stringify(views[0]))
    expect(JSON.stringify(views[2])).toBe(JSON.stringify(views[0]))
  })
})

describe('per-field last-writer-wins breaks an exact split (ADR-0016, I6)', () => {
  // The foil: amount, payers and split as three registers, each kept by the latest write that set it.
  type Money = { amountMinor: number; payers: { member: string; amountMinor: number }[]; shares: { member: string; amountMinor: number }[] }
  type Field = keyof Money
  type Register<T> = { value: T; at: number; by: string }
  type Registers = { [F in Field]: Register<Money[F]> }
  const write = (r: Registers, fields: Partial<Money>, at: number, by: string): Registers => {
    const next = { ...r } as { [F in Field]: Register<unknown> }
    for (const f of Object.keys(fields) as Field[]) {
      const old = r[f]
      if (at > old.at || (at === old.at && by > old.by)) next[f] = { value: fields[f], at, by }
    }
    return next as Registers
  }
  const merge = (a: Registers, b: Registers): Registers => {
    const pick = <F extends Field>(f: F): Registers[F] => (a[f].at > b[f].at || (a[f].at === b[f].at && a[f].by > b[f].by) ? a[f] : b[f])
    return { amountMinor: pick('amountMinor'), payers: pick('payers'), shares: pick('shares') }
  }
  const sum = (rows: { amountMinor: number }[]): number => rows.reduce((s, x) => s + x.amountMinor, 0)

  // A 100.00 dinner Maya paid, split exactly 50 / 50. Offline, Maya corrects it to 120.00
  // and re-splits 60 / 60; Theo, not having seen that, re-splits the 100.00 as 70 / 30.
  const dinner: Money = { amountMinor: 10000, payers: [{ member: 'maya', amountMinor: 10000 }], shares: [{ member: 'maya', amountMinor: 5000 }, { member: 'theo', amountMinor: 5000 }] }
  const mayaEdit: Money = { amountMinor: 12000, payers: [{ member: 'maya', amountMinor: 12000 }], shares: [{ member: 'maya', amountMinor: 6000 }, { member: 'theo', amountMinor: 6000 }] }
  const theoShares = [{ member: 'maya', amountMinor: 7000 }, { member: 'theo', amountMinor: 3000 }]

  it('every register converges, and the expense they make is not one anybody wrote', () => {
    const start: Registers = { amountMinor: { value: dinner.amountMinor, at: 0, by: 'maya' }, payers: { value: dinner.payers, at: 0, by: 'maya' }, shares: { value: dinner.shares, at: 0, by: 'maya' } }
    const onMaya = write(start, mayaEdit, 1, 'maya')
    const onTheo = write(start, { shares: theoShares }, 2, 'theo')
    const merged = merge(onMaya, onTheo)
    expect(merge(onTheo, onMaya)).toEqual(merged)

    expect(merged.amountMinor.value).toBe(12000)
    expect(sum(merged.payers.value)).toBe(12000)
    expect(sum(merged.shares.value)).toBe(10000)
    // Counted as balances, 20.00 appears from nowhere: Maya is owed 50.00, Theo owes 30.00.
    const net = (m: string) => sum(merged.payers.value.filter((p) => p.member === m)) - sum(merged.shares.value.filter((s) => s.member === m))
    expect([net('maya'), net('theo')]).toEqual([5000, -3000])
    expect(net('maya') + net('theo')).toBe(2000)
  })

  it('chit merges the money as one group: contested, each side whole, balances summing to zero', async () => {
    const storage = new MemoryStorage()
    const maya = await Replica.createGroup({ storage, runtime: new ManualRuntime(1), signer: new MemorySigner('maya') }, { name: 'Dinner', currency: 'EUR', member: 'Maya' })
    const theoId = await maya.addMember('Theo')
    const input = (amountMinor: number, mine: number, theirs: number): ExpenseInput => ({
      amountMinor,
      payers: [{ member: maya.member, amountMinor }],
      split: { kind: 'exact', shares: [{ member: maya.member, amountMinor: mine }, { member: theoId, amountMinor: theirs }] },
      description: 'Dinner',
      date: '2026-03-07',
    })
    const id = await maya.addExpense(input(10000, 5000, 5000))
    const theo = await phone(maya, storage, theoId, 'theo')

    await maya.editExpense(id, input(12000, 6000, 6000))
    await theo.editExpense(id, input(10000, 7000, 3000))
    await sync(maya, theo)

    const views = [maya, theo].map((r) => r.getSnapshot())
    expect(JSON.stringify(views[1])).toBe(JSON.stringify(views[0]))
    for (const view of views) {
      const e = expenseOf(view, id)
      expect(e.contested).toEqual(['money'])
      expect(e.status === 'live' && e.money.amountMinor).toBe(10000)
      const sides = e.sides.flatMap((s) => (s.status === 'live' ? [s.money] : []))
      expect(sides.map((m) => m.amountMinor).sort()).toEqual([10000, 12000])
      for (const m of sides) expect(m.split.shares.reduce((s, x) => s + x.amountMinor, 0)).toBe(m.amountMinor)
      expect(netSum(view)).toBe(0)
    }
  })
})
