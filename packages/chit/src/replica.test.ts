import { describe, expect, expectTypeOf, it } from 'vitest'
import type { GroupId, StorageAdapter, TransportAdapter } from './adapters.ts'
import { ExpenseError } from './fold/expenses.ts'
import { PaymentError } from './fold/payments.ts'
import type { View } from './fold/index.ts'
import { deviceIdOf, fromBase64Url, groupIdOf, parseRedeem, tokenHashOf, toBase64Url } from './auth.ts'
import { ManualRuntime, MemorySigner, MemoryStorage } from './memory.ts'
import type { Metrics } from './metrics.ts'
import { MoneyError } from './money.ts'
import { isRecord, type Record } from './record.ts'
import { type ExpenseInput, genesisKey, identityKey, JOIN_TIMEOUT_MS, type JoinResult, Replica, ReplicaError, type ReplicaOptions, syncPort } from './replica.ts'
import { RecordSet } from './set.ts'
import { parseFrame } from './sync.ts'

const options = (over: Partial<ReplicaOptions> = {}): ReplicaOptions => ({
  storage: new MemoryStorage(),
  runtime: new ManualRuntime(1),
  signer: new MemorySigner('maya'),
  ...over,
})

const MAYA = deviceIdOf(MemorySigner.keyOf('maya'))

const create = (o = options()) => Replica.createGroup(o, { name: 'Lisbon', currency: 'EUR', member: 'Maya' })

const stored = async (storage: StorageAdapter, group: GroupId): Promise<Record[]> => {
  const out: Record[] = []
  for await (const batch of storage.load(group)) out.push(...batch)
  return out
}

const reasonOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run()
  } catch (error) {
    if (error instanceof ExpenseError || error instanceof ReplicaError || error instanceof MoneyError || error instanceof PaymentError) return error.reason
    throw error
  }
  return 'no error'
}

// Three people; an equal split of `amountMinor` among all of them, paid by Maya.
const setup = async () => {
  const o = options()
  const r = await create(o)
  const maya = r.member
  const sam = await r.addMember('Sam')
  const theo = await r.addMember('Theo')
  const among = [maya, sam, theo]
  const input = (amountMinor: number, description = 'Dinner', paidBy = maya): ExpenseInput => ({
    amountMinor,
    payers: [{ member: paidBy, amountMinor }],
    split: { kind: 'equal', members: among },
    description,
    date: '2026-11-20',
  })
  return { o, r, maya, sam, theo, among, input }
}

const expense = (view: View, id: string) => {
  const e = view.expenses.find((x) => x.id === id)
  if (e === undefined) throw new Error(`no expense ${id}`)
  return e
}

const netOf = (view: View, member: string) => view.balances.net.find((row) => row.member === member)?.amountMinor

describe('creating and opening a group', () => {
  it('writes the group and its creator, and shows them', async () => {
    const o = options()
    const r = await create(o)
    const view = r.getSnapshot()
    expect(view.group).toEqual({ name: 'Lisbon', currency: 'EUR' })
    expect(view.members).toEqual([{ id: r.member, name: 'Maya' }])
    expect(r.group).toMatch(/^[0-9a-f]{32}$/)
    const records = await stored(o.storage, r.group)
    expect(records.map((x) => x.body.type)).toEqual(['group.meta', 'member.add', 'device.bind'])
    expect(records.every((x) => x.author === r.member && x.dot.replica === MAYA)).toBe(true)
  })

  it('writes as the device its signer is, and binds that device to the creator (ADR-0007)', async () => {
    const o = options()
    const r = await create(o)
    const key = await o.signer.publicKey()
    expect(syncPort(r).replica).toBe(deviceIdOf(key))
    const bind = (await stored(o.storage, r.group)).find((x) => x.body.type === 'device.bind')
    expect(bind?.body).toEqual({ type: 'device.bind', memberId: r.member, devicePublicKey: toBase64Url(key) })
  })

  it("derives the group id from the creator's key and a stored salt (ADR-0018)", async () => {
    const o = options()
    const r = await create(o)
    const salt = await o.storage.getMeta(genesisKey(r.group))
    const bytes = fromBase64Url(salt ?? '')
    if (bytes === undefined) throw new Error('no salt')
    expect(bytes).toHaveLength(16)
    expect(r.group).toBe(groupIdOf(await o.signer.publicKey(), bytes))
    expect(syncPort(r).genesis).toBe(salt)
    expect(syncPort(await Replica.open(o, r.group)).genesis).toBe(salt)
  })

  it('has no genesis in a group it did not create', async () => {
    const { r } = await setup()
    const storage = new MemoryStorage()
    await storage.setMeta(identityKey(r.group), r.member)
    const other = await Replica.open(options({ storage, signer: new MemorySigner('phone') }), r.group)
    expect(syncPort(other).genesis).toBeUndefined()
    expect(syncPort(other).replica).toBe(deviceIdOf(await new MemorySigner('phone').publicKey()))
  })

  it('reopens from storage to the same view', async () => {
    const { o, r, input } = await setup()
    await r.addExpense(input(9000))
    const again = await Replica.open(o, r.group)
    expect(again.member).toBe(r.member)
    expect(JSON.stringify(again.getSnapshot())).toBe(JSON.stringify(r.getSnapshot()))
  })

  it('refuses to open a group this device has no identity in', async () => {
    expect(await reasonOf(() => Replica.open(options(), 'nope'))).toBe('no-identity')
  })

  it('refuses to open storage that does not hold a valid causal log', async () => {
    const { o, r } = await setup()
    const good = await stored(o.storage, r.group)
    const open = async (records: unknown[]) => {
      const storage = new MemoryStorage()
      await storage.setMeta(identityKey(r.group), r.member)
      await storage.append(r.group, records as Record[])
      return Replica.open(options({ storage }), r.group)
    }
    expect(await reasonOf(() => open([{ ...good[0], extra: 1 }]))).toBe('storage')
    expect(await reasonOf(() => open(good.slice(1)))).toBe('storage')
  })

  it('refuses an empty member name', async () => {
    const { r } = await setup()
    expect(await reasonOf(() => r.addMember(''))).toBe('name')
  })
})

describe('a local write (ARCHITECTURE §6)', () => {
  it('builds each record on everything held, with the next seq and the wall clock', async () => {
    const { o, r, input } = await setup()
    ;(o.runtime as ManualRuntime).advance(5000)
    await r.addExpense(input(9000))
    const records = await stored(o.storage, r.group)
    const last = records[records.length - 1]
    expect(last?.dot).toEqual({ replica: MAYA, seq: records.length })
    expect(last?.deps).toEqual({ [MAYA]: records.length - 1 })
    expect(last?.wall).toBe(5000)
  })

  it('shows nothing and consumes no seq when storage refuses the append (I15)', async () => {
    const storage = new MemoryStorage()
    const o = options({ storage })
    const r = await create(o)
    const before = r.getSnapshot()
    storage.failNext = true
    await expect(r.addMember('Sam')).rejects.toThrow('append failed')
    expect(r.getSnapshot()).toBe(before)
    await r.addMember('Sam')
    const records = await stored(storage, r.group)
    expect(records.map((x) => x.dot.seq)).toEqual([1, 2, 3, 4])
  })

  it('serialises writes made at the same time', async () => {
    const { o, r, input } = await setup()
    const ids = await Promise.all([r.addExpense(input(100, 'a')), r.addExpense(input(200, 'b')), r.addExpense(input(300, 'c'))])
    expect(new Set(ids).size).toBe(3)
    const records = await stored(o.storage, r.group)
    expect(records.map((x) => x.dot.seq)).toEqual(records.map((_, i) => i + 1))
    expect(r.getSnapshot().expenses).toHaveLength(3)
  })

  // I18: a device never stores a record its peers would refuse.
  describe('with a clock that does not give whole milliseconds', () => {
    const clocked = (now: () => number) => {
      const inner = new ManualRuntime(1)
      return { now, randomBytes: (n: number) => inner.randomBytes(n), setTimer: inner.setTimer.bind(inner), clearTimer: inner.clearTimer.bind(inner) }
    }

    it('rounds a fractional wall down, and every record it stores is one a peer accepts', async () => {
      const o = options({ runtime: clocked(() => 1732.9) })
      const r = await create(o)
      await r.addMember('Sam')
      const records = await stored(o.storage, r.group)
      expect(records.map((x) => x.wall)).toEqual([1732, 1732, 1732, 1732])
      expect(records.every(isRecord)).toBe(true)
      expect(parseFrame(JSON.stringify({ t: 'records', records }))).toBeDefined()
    })

    it.each([
      ['not a number', Number.NaN],
      ['infinite', Number.POSITIVE_INFINITY],
      ['beyond a safe integer', 2 ** 60],
    ])('refuses a write when the clock is %s: throws malformed, stores nothing, consumes no seq', async (_, bad) => {
      let now = 1000
      const o = options({ runtime: clocked(() => now) })
      const r = await create(o)
      const before = r.getSnapshot()
      now = bad
      expect(await reasonOf(() => r.addMember('Sam'))).toBe('malformed')
      expect(r.getSnapshot()).toBe(before)
      expect(await stored(o.storage, r.group)).toHaveLength(3)
      now = 2000
      await r.addMember('Sam')
      expect((await stored(o.storage, r.group)).map((x) => x.dot.seq)).toEqual([1, 2, 3, 4])
    })

    it('refuses to create a group on such a clock, storing nothing', async () => {
      const storage = new MemoryStorage()
      const meta: string[] = []
      storage.setMeta = async (key) => {
        meta.push(key)
      }
      const o = options({ storage, runtime: clocked(() => Number.NaN) })
      expect(await reasonOf(() => create(o))).toBe('malformed')
      expect(await storage.groups()).toEqual([])
      expect(meta).toEqual([])
    })
  })

  it('keeps working after a refused write', async () => {
    const { r, input } = await setup()
    expect(await reasonOf(() => r.editExpense('missing', input(1)))).toBe('unknown-expense')
    await r.addExpense(input(100))
    expect(r.getSnapshot().expenses).toHaveLength(1)
  })
})

describe('expenses', () => {
  it('adds an expense and counts it in the balances', async () => {
    const { r, maya, sam, input } = await setup()
    const id = await r.addExpense(input(9000))
    const view = r.getSnapshot()
    expect(expense(view, id)).toMatchObject({ status: 'live', money: { amountMinor: 9000, currency: 'EUR', payers: [{ member: maya, amountMinor: 9000 }] } })
    expect(netOf(view, maya)).toBe(6000)
    expect(netOf(view, sam)).toBe(-3000)
    expect(view.balances.pairwise).toContainEqual({ from: sam, to: maya, amountMinor: 3000 })
  })

  it('moves the leftover unit round the group on consecutive equal expenses', async () => {
    const { r, input } = await setup()
    const a = await r.addExpense(input(100, 'a'))
    const b = await r.addExpense(input(100, 'b'))
    const view = r.getSnapshot()
    const odd = (id: string) => {
      const e = expense(view, id)
      return e.status === 'live' ? e.money.split.shares.find((s) => s.amountMinor === 34)?.member : undefined
    }
    expect(odd(a)).toBeDefined()
    expect(odd(b)).toBeDefined()
    expect(odd(a)).not.toBe(odd(b))
  })

  it('previews the shares the next add writes, so a screen can name who gets the odd unit', async () => {
    const { r, maya, theo, among, input } = await setup()
    const percent = { kind: 'percent', parts: [{ member: maya, basisPoints: 3333 }, { member: theo, basisPoints: 6667 }] } as const
    for (let n = 0; n < 4; n += 1) {
      const equal = r.sharesOf(100, { kind: 'equal', members: among })
      const a = await r.addExpense(input(100))
      const e1 = expense(r.getSnapshot(), a)
      expect(e1.status === 'live' && e1.money.split.shares).toEqual(equal)
      const parts = r.sharesOf(1001, percent)
      const b = await r.addExpense({ ...input(1001), split: percent })
      const e2 = expense(r.getSnapshot(), b)
      expect(e2.status === 'live' && e2.money.split.shares).toEqual(parts)
    }
  })

  it('previews without writing, and refuses what an add would refuse', async () => {
    const { o, r, sam, among } = await setup()
    const count = (await stored(o.storage, r.group)).length
    const first = r.sharesOf(100, { kind: 'equal', members: among })
    expect(r.sharesOf(100, { kind: 'equal', members: among })).toEqual(first)
    expect(r.sharesOf(500, { kind: 'exact', shares: [{ member: sam, amountMinor: 500 }] })).toEqual([{ member: sam, amountMinor: 500 }])
    expect(await reasonOf(async () => r.sharesOf(0, { kind: 'equal', members: among }))).toBe('amount')
    expect(await stored(o.storage, r.group)).toHaveLength(count)
  })

  it('splits by exact amounts and by percentage', async () => {
    const { r, maya, sam, theo, input } = await setup()
    const exact = await r.addExpense({ ...input(1000), split: { kind: 'exact', shares: [{ member: sam, amountMinor: 1000 }] } })
    const percent = await r.addExpense({
      ...input(1000),
      split: { kind: 'percent', parts: [{ member: maya, basisPoints: 2500 }, { member: theo, basisPoints: 7500 }] },
    })
    const view = r.getSnapshot()
    const e1 = expense(view, exact)
    const e2 = expense(view, percent)
    expect(e1.status === 'live' && e1.money.split.kind).toBe('exact')
    expect(e2.status === 'live' && e2.money.split.shares.map((s) => s.amountMinor)).toEqual(
      [maya, theo].sort().map((m) => (m === maya ? 250 : 750)),
    )
  })

  it('refuses an expense naming someone who is not a member, writing nothing', async () => {
    const { o, r, input } = await setup()
    const count = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.addExpense(input(100, 'x', 'stranger')))).toBe('unknown-member')
    expect(await reasonOf(() => r.addExpense({ ...input(100), split: { kind: 'equal', members: ['stranger'] } }))).toBe('unknown-member')
    expect(await stored(o.storage, r.group)).toHaveLength(count)
  })

  it('lets a split error through as a typed error', async () => {
    const { r, input } = await setup()
    expect(await reasonOf(() => r.addExpense(input(0)))).toBe('amount')
  })

  it('treats an empty note as no note', async () => {
    const { o, r, input } = await setup()
    const id = await r.addExpense({ ...input(100), note: '' })
    const e = expense(r.getSnapshot(), id)
    expect(e.status === 'live' && Object.hasOwn(e.words, 'note')).toBe(false)
    const records = await stored(o.storage, r.group)
    expect(JSON.stringify(records[records.length - 1]?.body)).not.toContain('note')
  })

  it('writes only the groups an edit changes', async () => {
    const { o, r, input } = await setup()
    const id = await r.addExpense(input(100))
    await r.editExpense(id, input(100, 'Supper'))
    const records = await stored(o.storage, r.group)
    expect(Object.keys(records[records.length - 1]?.body ?? {}).sort()).toEqual(['expenseId', 'type', 'words'])
    const e = expense(r.getSnapshot(), id)
    expect(e.status === 'live' && e.words.description).toBe('Supper')
  })

  it('writes nothing for an edit that changes nothing, even though the seq has moved on', async () => {
    const { o, r, input } = await setup()
    const id = await r.addExpense(input(100))
    await r.addMember('Nkem')
    const count = (await stored(o.storage, r.group)).length
    const before = r.getSnapshot()
    expect(await reasonOf(() => r.editExpense(id, input(100)))).toBe('no-change')
    expect(await stored(o.storage, r.group)).toHaveLength(count)
    expect(r.getSnapshot()).toBe(before)
  })

  it('writes the money when only the payer changes', async () => {
    const { r, sam, input } = await setup()
    const id = await r.addExpense(input(100))
    await r.editExpense(id, input(100, 'Dinner', sam))
    const e = expense(r.getSnapshot(), id)
    expect(e.status === 'live' && e.money.payers).toEqual([{ member: sam, amountMinor: 100 }])
  })

  it('stores several payers in member order, and counts what each paid', async () => {
    const { r, maya, sam, theo, input } = await setup()
    const payers = [
      { member: theo, amountMinor: 3000 },
      { member: maya, amountMinor: 6000 },
    ]
    const id = await r.addExpense({ ...input(9000), payers })
    const view = r.getSnapshot()
    const e = expense(view, id)
    expect(e.status === 'live' && e.money.payers).toEqual([...payers].sort((a, b) => (a.member < b.member ? -1 : 1)))
    expect(netOf(view, maya)).toBe(3000)
    expect(netOf(view, theo)).toBe(0)
    expect(netOf(view, sam)).toBe(-3000)
  })

  it('refuses payers that do not sum to the amount, or name someone who is not a member, writing nothing', async () => {
    const { o, r, maya, sam, input } = await setup()
    const count = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.addExpense({ ...input(9000), payers: [{ member: maya, amountMinor: 8999 }] }))).toBe('sum')
    expect(await reasonOf(() => r.addExpense({ ...input(9000), payers: [] }))).toBe('members')
    expect(await reasonOf(() => r.addExpense({ ...input(9000), payers: [{ member: maya, amountMinor: 9000 }, { member: sam, amountMinor: 0 }] }))).toBe('payers')
    expect(await reasonOf(() => r.addExpense({ ...input(9000), payers: [{ member: 'm-stranger', amountMinor: 9000 }] }))).toBe('unknown-member')
    expect(await stored(o.storage, r.group)).toHaveLength(count)
  })

  // 1.00 three ways leaves a unit over, so a payer list read as changed would move it.
  it('writes nothing for an edit that lists the same payers in another order', async () => {
    const { o, r, maya, sam, input } = await setup()
    // Member ids are random: list them against the order they are stored in.
    const inOrder = [
      { member: maya, amountMinor: 40 },
      { member: sam, amountMinor: 60 },
    ].sort((a, b) => (a.member < b.member ? -1 : 1))
    const id = await r.addExpense({ ...input(100), payers: inOrder })
    await r.addMember('Nkem')
    const count = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.editExpense(id, { ...input(100), payers: [...inOrder].reverse() }))).toBe('no-change')
    expect(await stored(o.storage, r.group)).toHaveLength(count)
  })

  it('writes the money when only the way the split was entered changes', async () => {
    const { r, maya, sam, input } = await setup()
    const two = { ...input(100), split: { kind: 'equal', members: [maya, sam] } } as const
    const id = await r.addExpense(two)
    await r.editExpense(id, { ...two, split: { kind: 'percent', parts: [{ member: maya, basisPoints: 5000 }, { member: sam, basisPoints: 5000 }] } })
    const e = expense(r.getSnapshot(), id)
    expect(e.status === 'live' && e.money.split.kind).toBe('percent')
  })

  it('writes a new split when the amount changes', async () => {
    const { r, input } = await setup()
    const id = await r.addExpense(input(100))
    await r.editExpense(id, input(200))
    const e = expense(r.getSnapshot(), id)
    expect(e.status === 'live' && e.money.split.shares.reduce((s, x) => s + x.amountMinor, 0)).toBe(200)
  })

  it('removes an expense, and refuses to remove it again', async () => {
    const { o, r, maya, input } = await setup()
    const id = await r.addExpense(input(9000))
    await r.removeExpense(id)
    expect(expense(r.getSnapshot(), id).status).toBe('removed')
    expect(netOf(r.getSnapshot(), maya)).toBe(0)
    const count = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.removeExpense(id))).toBe('removed')
    expect(await reasonOf(() => r.editExpense(id, input(1)))).toBe('removed')
    expect(await stored(o.storage, r.group)).toHaveLength(count)
  })

  it('restores a removed expense with the values given, and refuses a live one', async () => {
    const { r, input } = await setup()
    const id = await r.addExpense(input(9000))
    expect(await reasonOf(() => r.restoreExpense(id, input(9000)))).toBe('not-removed')
    await r.removeExpense(id)
    await r.restoreExpense(id, input(4500, 'Half'))
    const e = expense(r.getSnapshot(), id)
    expect(e).toMatchObject({ status: 'live', money: { amountMinor: 4500 }, words: { description: 'Half' } })
  })

  // "Put it back" (07-expense-6): the odd unit stays where it was, though the restore's seq differs.
  it('puts a removed expense back exactly as it was when the values given reproduce it', async () => {
    const { r, input } = await setup()
    const id = await r.addExpense(input(100))
    const before = expense(r.getSnapshot(), id)
    await r.removeExpense(id)
    await r.restoreExpense(id, input(100))
    const after = expense(r.getSnapshot(), id)
    expect(after.money).toEqual(before.money)
    expect(after.history.at(-1)?.money).toEqual(before.money)
  })

  it('writes a new split on restore when the values given are not what was removed', async () => {
    const { r, input } = await setup()
    const id = await r.addExpense(input(100))
    await r.removeExpense(id)
    await r.restoreExpense(id, input(200))
    const e = expense(r.getSnapshot(), id)
    expect(e.status === 'live' && e.money.split.shares.reduce((s, x) => s + x.amountMinor, 0)).toBe(200)
  })
})

describe('what has not reached the server (ADR-0009)', () => {
  it('says which of its own events the server has not acknowledged', async () => {
    const { r, input } = await setup()
    const id = await r.addExpense(input(9000))
    await r.editExpense(id, input(6000))
    const [added, changed] = expense(r.getSnapshot(), id).history
    if (added === undefined || changed === undefined) throw new Error('no history')
    expect([r.held(added.id), r.held(changed.id)]).toEqual([true, true])
    const seq = Number(added.id.slice(added.id.lastIndexOf(':') + 1))
    await syncPort(r).saveAcked(seq)
    expect([r.held(added.id), r.held(changed.id)]).toEqual([false, true])
  })

  it('never calls another device’s event held, nor something that is not an event', async () => {
    const { r } = await setup()
    expect(r.held('someone-else:1')).toBe(false)
    expect(r.held(`${MAYA}:999`)).toBe(true)
    expect(r.held('nonsense')).toBe(false)
    expect(r.held(`${MAYA}:0`)).toBe(false)
  })
})

// Exchange what two storages hold, in a causal order, as sync will (ADR-0010).
const loadSet = async (storage: StorageAdapter, group: GroupId): Promise<RecordSet> => {
  const set = new RecordSet()
  for (const record of await stored(storage, group)) set.ingest(record)
  return set
}

const exchange = async (a: StorageAdapter, b: StorageAdapter, group: GroupId): Promise<void> => {
  const sa = await loadSet(a, group)
  const sb = await loadSet(b, group)
  await a.append(group, sb.delta(sa.vector()))
  await b.append(group, sa.delta(sb.vector()))
}

describe('an expense in another currency (ADR-0006)', () => {
  // A person's rate: one unit of the expense currency is numerator / denominator of the group's.
  const yen = { numerator: 61, denominator: 10_000 }

  it('freezes the rate into the money, in minor units, and counts the converted amount', async () => {
    const { r, maya, sam, theo, input } = await setup()
    const id = await r.addExpense({ ...input(3000), currency: 'JPY', rate: yen })
    const view = r.getSnapshot()
    expect(expense(view, id)).toMatchObject({ money: { amountMinor: 3000, currency: 'JPY', rate: { to: 'EUR', numerator: 61, denominator: 100 } }, uncounted: undefined })
    // 3000 yen is 1830 cents; each share of 1000 yen is 610.
    expect([maya, sam, theo].map((m) => netOf(view, m))).toEqual([1220, -610, -610])
  })

  it("writes no rate for the group's own currency, named or not", async () => {
    const { o, r, input } = await setup()
    await r.addExpense({ ...input(3000), currency: 'EUR' })
    const records = await stored(o.storage, r.group)
    const body = records[records.length - 1]?.body
    expect(body && Object.keys(body.money as object).sort()).toEqual(['amountMinor', 'currency', 'payers', 'split'])
  })

  it('refuses another currency without a rate, a rate on the group currency, a bad rate or an unknown code, writing nothing', async () => {
    const { o, r, input } = await setup()
    const count = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.addExpense({ ...input(3000), currency: 'JPY' }))).toBe('rate')
    expect(await reasonOf(() => r.addExpense({ ...input(3000), rate: yen }))).toBe('rate')
    expect(await reasonOf(() => r.addExpense({ ...input(3000), currency: 'EUR', rate: yen }))).toBe('rate')
    expect(await reasonOf(() => r.addExpense({ ...input(3000), currency: 'JPY', rate: { numerator: 0, denominator: 1 } }))).toBe('rate')
    expect(await reasonOf(() => r.addExpense({ ...input(3000), currency: 'ZZZ', rate: yen }))).toBe('currency')
    expect(await reasonOf(() => r.addExpense({ ...input(3000), currency: 'jpy', rate: yen }))).toBe('currency')
    expect(await stored(o.storage, r.group)).toHaveLength(count)
  })

  it('keeps the frozen money when an edit gives the same rate, and changes it when the rate changes', async () => {
    const { o, r, input } = await setup()
    const id = await r.addExpense({ ...input(3000), currency: 'JPY', rate: yen })
    // The same rate in other terms is the same rate.
    await r.editExpense(id, { ...input(3000, 'Ramen'), currency: 'JPY', rate: { numerator: 122, denominator: 20_000 } })
    let records = await stored(o.storage, r.group)
    expect(Object.keys(records[records.length - 1]?.body ?? {}).sort()).toEqual(['expenseId', 'type', 'words'])
    await r.editExpense(id, { ...input(3000, 'Ramen'), currency: 'JPY', rate: { numerator: 62, denominator: 10_000 } })
    records = await stored(o.storage, r.group)
    expect(Object.keys(records[records.length - 1]?.body ?? {}).sort()).toEqual(['expenseId', 'money', 'type'])
    expect(expense(r.getSnapshot(), id).money).toMatchObject({ rate: { to: 'EUR', numerator: 31, denominator: 50 } })
  })

  it('gives two replicas with different local rate caches identical balances', async () => {
    const s = await setup()
    const theoStorage = new MemoryStorage()
    await exchange(s.o.storage, theoStorage, s.r.group)
    await theoStorage.setMeta(identityKey(s.r.group), s.theo)
    const to = options({ storage: theoStorage, signer: new MemorySigner('theo') })
    let theo = await Replica.open(to, s.r.group)
    // Each device fills the rate from its own cache, fetched at a different moment.
    const cache = { maya: { CHF: { numerator: 10_654, denominator: 10_000 } }, theo: { CHF: { numerator: 11_000, denominator: 10_000 } } }
    const ours = await s.r.addExpense({ ...s.input(4550, 'Fondue'), currency: 'CHF', rate: cache.maya.CHF })
    const theirs = await theo.addExpense({ ...s.input(2001, 'Train', s.theo), currency: 'CHF', rate: cache.theo.CHF })
    await exchange(s.o.storage, theoStorage, s.r.group)
    const maya = await Replica.open(s.o, s.r.group)
    theo = await Replica.open(to, s.r.group)
    const a = maya.getSnapshot()
    const b = theo.getSnapshot()
    expect(a.balances.net.some((row) => row.amountMinor !== 0)).toBe(true)
    expect(JSON.stringify(b.balances)).toBe(JSON.stringify(a.balances))
    expect(JSON.stringify(b.plan)).toBe(JSON.stringify(a.plan))
    // Each expense counts at its author's rate, not at the reader's.
    expect(expense(b, ours).money).toMatchObject({ rate: { numerator: 5327, denominator: 5000 } })
    expect(expense(a, theirs).money).toMatchObject({ rate: { numerator: 11, denominator: 10 } })
  })
})

describe('a contested expense', () => {
  const contested = async () => {
    const s = await setup()
    const id = await s.r.addExpense(s.input(12000))
    const theoStorage = new MemoryStorage()
    await exchange(s.o.storage, theoStorage, s.r.group)
    await theoStorage.setMeta(identityKey(s.r.group), s.theo)
    const to = options({ storage: theoStorage, signer: new MemorySigner('theo') })
    let theo = await Replica.open(to, s.r.group)
    await s.r.editExpense(id, s.input(15000))
    await theo.editExpense(id, s.input(18000))
    await exchange(s.o.storage, theoStorage, s.r.group)
    const maya = await Replica.open(s.o, s.r.group)
    theo = await Replica.open(to, s.r.group)
    return { ...s, id, maya, theo, to }
  }

  it('is shown with both sides and counts at what both had seen', async () => {
    const { maya, id } = await contested()
    const e = expense(maya.getSnapshot(), id)
    expect(e.contested).toEqual(['money'])
    expect(e.sides).toHaveLength(2)
    expect(e.status === 'live' && e.money.amountMinor).toBe(12000)
  })

  it('cannot be edited or removed, only resolved', async () => {
    const { maya, id, input } = await contested()
    expect(await reasonOf(() => maya.editExpense(id, input(1)))).toBe('contested')
    expect(await reasonOf(() => maya.removeExpense(id))).toBe('contested')
  })

  it('is resolved by a handle from the view', async () => {
    const { maya, id } = await contested()
    const side = expense(maya.getSnapshot(), id).sides.find((x) => x.status === 'live' && x.money.amountMinor === 18000)
    if (side === undefined) throw new Error('no side')
    await maya.resolveExpense(side.choose)
    const e = expense(maya.getSnapshot(), id)
    expect(e.contested).toEqual([])
    expect(e.status === 'live' && e.money.amountMinor).toBe(18000)
  })

  it('is resolved to removal by the removal handle', async () => {
    const { maya, id } = await contested()
    const removal = expense(maya.getSnapshot(), id).removal
    if (removal === null) throw new Error('no removal')
    await maya.resolveExpense(removal)
    expect(expense(maya.getSnapshot(), id).status).toBe('removed')
  })

  it('refuses a handle from a view whose heads have since changed, writing nothing', async () => {
    const { o, maya, theo, to, id, r } = await contested()
    const stale = expense(maya.getSnapshot(), id).sides[0]?.choose
    if (stale === undefined) throw new Error('no side')
    // Theo resolves; Maya receives it before acting on what she was shown.
    const theirs = expense(theo.getSnapshot(), id).sides[1]?.choose
    if (theirs === undefined) throw new Error('no side')
    await theo.resolveExpense(theirs)
    await exchange(o.storage, to.storage, r.group)
    const fresh = await Replica.open(o, r.group)
    const count = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => fresh.resolveExpense(stale))).toBe('stale-view')
    expect(await stored(o.storage, r.group)).toHaveLength(count)
  })

  it('refuses a forged handle as stale', async () => {
    const { maya } = await contested()
    expect(await reasonOf(() => maya.resolveExpense('garbage' as never))).toBe('stale-view')
  })
})

describe('payments (ADR-0004)', () => {
  // Sam's phone in Maya's group: the same records, Sam as its member.
  const samsPhone = async (o: ReplicaOptions, r: Replica, sam: string) => {
    const storage = new MemoryStorage()
    await storage.setMeta(identityKey(r.group), sam)
    await storage.append(r.group, await stored(o.storage, r.group))
    return Replica.open({ ...o, storage, signer: new MemorySigner('sam-phone') }, r.group)
  }
  const exchange = async (a: Replica, b: Replica) => {
    await syncPort(b).receive(syncPort(a).delta(syncPort(b).vector()))
    await syncPort(a).receive(syncPort(b).delta(syncPort(a).vector()))
  }
  const payment = (r: Replica, id: string) => {
    const p = r.getSnapshot().payments.find((x) => x.id === id)
    if (p === undefined) throw new Error(`no payment ${id}`)
    return p
  }

  it('claim, confirm, request a reopen and accept it, each by the person allowed to', async () => {
    const { o, r, maya, sam, input } = await setup()
    await r.addExpense(input(9000))
    const phone = await samsPhone(o, r, sam)
    const id = await phone.claimPayment({ to: maya, amountMinor: 3000, note: 'Bizum' })
    expect(payment(phone, id)).toMatchObject({ from: sam, to: maya, amountMinor: 3000, note: 'Bizum', status: 'in-flight' })
    expect(phone.getSnapshot().balances.inFlight).toEqual([{ from: sam, to: maya, amountMinor: 3000 }])
    await exchange(phone, r)
    expect(await reasonOf(() => phone.confirmPayment(id))).toBe('not-yours')
    await r.confirmPayment(id)
    expect(netOf(r.getSnapshot(), sam)).toBe(0)
    await exchange(phone, r)
    expect(await reasonOf(() => phone.retractPayment(id))).toBe('confirmed')
    const request = await phone.requestReopen(id, 'Sent it twice')
    await exchange(phone, r)
    expect(payment(r, id).reopen).toEqual([{ id: request, by: sam, note: 'Sent it twice', answer: 'pending' }])
    expect(await reasonOf(() => phone.answerReopen(request, true))).toBe('not-yours')
    await r.answerReopen(request, true)
    expect(payment(r, id).status).toBe('void')
    expect(netOf(r.getSnapshot(), sam)).toBe(-3000)
  })

  it('the asker takes a reopen request back; the other side can no longer answer it', async () => {
    const { o, r, sam, input } = await setup()
    await r.addExpense(input(9000))
    const phone = await samsPhone(o, r, sam)
    const id = await phone.claimPayment({ to: r.member, amountMinor: 3000 })
    await exchange(phone, r)
    await r.confirmPayment(id)
    await exchange(phone, r)
    const request = await phone.requestReopen(id, 'Wrong account')
    await exchange(phone, r)
    expect(await reasonOf(() => r.withdrawReopen(request))).toBe('not-yours')
    await phone.withdrawReopen(request)
    await exchange(phone, r)
    expect(payment(r, id)).toMatchObject({ status: 'confirmed', reopen: [{ id: request, answer: 'withdrawn' }] })
    expect(await reasonOf(() => r.answerReopen(request, true))).toBe('withdrawn')
  })

  it('tells which expense versions and phones are inside a payment, writing nothing', async () => {
    const { o, r, sam, input } = await setup()
    const dinner = await r.addExpense(input(9000))
    const id = await r.claimPayment({ to: sam, amountMinor: 500 })
    await r.addExpense(input(1200, 'Taxi'))
    const before = (await stored(o.storage, r.group)).length
    const versions = expense(r.getSnapshot(), dinner).history.map((e) => e.id)
    const phones = r.getSnapshot().people.flatMap((p) => p.phones.map((phone) => phone.event))
    expect(phones).toHaveLength(1)
    expect(r.barrier(id)).toEqual([...versions, ...phones])
    expect((await stored(o.storage, r.group)).length).toBe(before)
    expect(await reasonOf(async () => r.barrier('nope'))).toBe('unknown-payment')
  })

  it('the payee says it has not arrived yet: nothing moves, the payer sees it, the payer can still put it back', async () => {
    const { o, r, maya, sam, input } = await setup()
    await r.addExpense(input(9000))
    const phone = await samsPhone(o, r, sam)
    const id = await phone.claimPayment({ to: maya, amountMinor: 3000 })
    await exchange(phone, r)
    expect(await reasonOf(() => phone.notYetPayment(id))).toBe('not-yours')
    await r.notYetPayment(id)
    expect(netOf(r.getSnapshot(), sam)).toBe(-3000)
    expect(await reasonOf(() => r.notYetPayment(id))).toBe('answered')
    await exchange(phone, r)
    expect(payment(phone, id)).toMatchObject({ status: 'in-flight', notArrived: true })
    await phone.retractPayment(id)
    expect(payment(phone, id)).toMatchObject({ status: 'void', notArrived: false })
  })

  it('the payer retracts alone while the claim is unconfirmed', async () => {
    const { r, sam } = await setup()
    const id = await r.claimPayment({ to: sam, amountMinor: 500 })
    await r.retractPayment(id)
    expect(payment(r, id).status).toBe('void')
    expect(payment(r, id).note).toBe('')
  })

  it('refuses a claim to yourself, to a stranger, or of no whole amount, writing nothing', async () => {
    const { o, r, maya, sam } = await setup()
    const before = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.claimPayment({ to: maya, amountMinor: 100 }))).toBe('values')
    expect(await reasonOf(() => r.claimPayment({ to: 'nobody', amountMinor: 100 }))).toBe('unknown-member')
    expect(await reasonOf(() => r.claimPayment({ to: sam, amountMinor: 0 }))).toBe('values')
    expect(await reasonOf(() => r.confirmPayment('nope'))).toBe('unknown-payment')
    expect((await stored(o.storage, r.group)).length).toBe(before)
  })

  it('the payee records a payment received, counting at once; a concurrent claim of it counts once until someone decides', async () => {
    const { o, r, maya, sam, input } = await setup()
    await r.addExpense(input(9000))
    const phone = await samsPhone(o, r, sam)
    const claimed = await phone.claimPayment({ to: maya, amountMinor: 3000 })
    const recorded = await r.recordPayment({ from: sam, amountMinor: 3000, note: 'Cash' })
    expect(payment(r, recorded)).toMatchObject({ kind: 'record', from: sam, to: maya, note: 'Cash', status: 'confirmed' })
    expect(netOf(r.getSnapshot(), sam)).toBe(0)
    await exchange(phone, r)
    const q = payment(r, claimed).duplicates[0]
    expect(q).toMatchObject({ claim: claimed, record: recorded, decision: 'contested' })
    expect(netOf(r.getSnapshot(), sam)).toBe(0)
    const two = q?.two
    if (q === undefined || two == null || q.same === null) throw new Error('no handles')
    await phone.decideDuplicate(q.same)
    await exchange(phone, r)
    expect(await reasonOf(() => r.decideDuplicate(two))).toBe('stale-view')
    expect(payment(r, claimed).duplicates[0]?.decision).toBe('same')
    expect(netOf(r.getSnapshot(), sam)).toBe(0)
  })

  it('refuses a record from yourself, from a stranger, or of no whole amount, writing nothing', async () => {
    const { o, r, maya, sam } = await setup()
    const before = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.recordPayment({ from: maya, amountMinor: 100 }))).toBe('values')
    expect(await reasonOf(() => r.recordPayment({ from: 'nobody', amountMinor: 100 }))).toBe('unknown-member')
    expect(await reasonOf(() => r.recordPayment({ from: sam, amountMinor: 0 }))).toBe('values')
    expect((await stored(o.storage, r.group)).length).toBe(before)
  })
})

describe('subscribers', () => {
  it('get a new snapshot after each write, and the same one between writes', async () => {
    const { r, input } = await setup()
    const seen: View[] = []
    const stop = r.subscribe(() => seen.push(r.getSnapshot()))
    const first = r.getSnapshot()
    expect(r.getSnapshot()).toBe(first)
    await r.addExpense(input(100))
    expect(seen).toHaveLength(1)
    expect(seen[0]).not.toBe(first)
    expect(r.getSnapshot()).toBe(seen[0])
    stop()
    await r.addExpense(input(200))
    expect(seen).toHaveLength(1)
  })

  it('are not told about a refused write', async () => {
    const { r } = await setup()
    let calls = 0
    r.subscribe(() => {
      calls += 1
    })
    await reasonOf(() => r.removeExpense('missing'))
    expect(calls).toBe(0)
  })
})

describe('metrics', () => {
  it('reports fold time with the record count, and storage size after a write', async () => {
    const folds: [number, number][] = []
    const bytes: number[] = []
    const metrics: Metrics = { foldMs: (records, ms) => folds.push([records, ms]), storageBytes: (n) => bytes.push(n) }
    const o = options({ metrics })
    const r = await create(o)
    await r.addMember('Sam')
    expect(folds.map(([records]) => records)).toEqual([3, 4])
    expect(folds.every(([, ms]) => ms >= 0)).toBe(true)
    expect(bytes).toHaveLength(2)
    expect(bytes[1]).toBeGreaterThan(bytes[0] ?? 0)
    await Replica.open(o, r.group)
    expect(folds.map(([records]) => records)).toEqual([3, 4, 4])
  })

  it('works with no hooks at all, and with some missing', async () => {
    const r = await create(options({ metrics: {} }))
    await r.addMember('Sam')
    expect(r.getSnapshot().members).toHaveLength(2)
  })
})

describe('receiving records through the sync port', () => {
  // A second device in the same group: same identity meta, its own replica id.
  const second = async (o: ReplicaOptions, group: string, member: string) => {
    const storage = new MemoryStorage()
    await storage.setMeta(identityKey(group), member)
    await storage.append(group, await stored(o.storage, group))
    return { storage, open: () => Replica.open({ ...o, storage, signer: new MemorySigner('phone') }, group) }
  }

  it('stores, shows and tells subscribers about what it takes', async () => {
    const { o, r, input } = await setup()
    const other = await second(o, r.group, r.member)
    const phone = await other.open()
    await r.addExpense(input(9000))
    const port = syncPort(phone)
    const missing = syncPort(r).delta(port.vector())
    let told = 0
    phone.subscribe(() => {
      told += 1
    })
    expect(await port.receive(missing)).toBe('ok')
    expect(told).toBe(1)
    expect(JSON.stringify(phone.getSnapshot())).toBe(JSON.stringify(r.getSnapshot()))
    expect((await stored(other.storage, r.group)).length).toBe((await stored(o.storage, r.group)).length)
    expect(JSON.stringify((await other.open()).getSnapshot())).toBe(JSON.stringify(r.getSnapshot()))
  })

  it('takes a duplicate as ok and tells no one', async () => {
    const { r } = await setup()
    const port = syncPort(r)
    let told = 0
    r.subscribe(() => {
      told += 1
    })
    expect(await port.receive(port.delta({}))).toBe('ok')
    expect(told).toBe(0)
  })

  it('keeps the records that fit and reports declined when one does not (I17)', async () => {
    const { o, r, input } = await setup()
    const other = await second(o, r.group, r.member)
    const phone = await other.open()
    const before = syncPort(phone).vector()
    await r.addExpense(input(100))
    await r.addExpense(input(200))
    const [first, second_] = syncPort(r).delta(before)
    if (first === undefined || second_ === undefined) throw new Error('unreachable')
    expect(await syncPort(phone).receive([second_, first])).toBe('declined')
    expect(syncPort(phone).vector()).toEqual({ ...before, [MAYA]: first.dot.seq })
    expect((await stored(other.storage, r.group)).at(-1)).toEqual(first)
  })

  it('writes nothing for a chunk with a mismatch in it', async () => {
    const { o, r, input } = await setup()
    const other = await second(o, r.group, r.member)
    const phone = await other.open()
    const before = syncPort(phone).vector()
    await r.addExpense(input(100))
    const [fresh] = syncPort(r).delta(before)
    const [held] = syncPort(r).delta({})
    if (fresh === undefined || held === undefined) throw new Error('unreachable')
    const altered = { ...held, body: { type: 'test.altered' } }
    expect(await syncPort(phone).receive([fresh, altered])).toBe('mismatch')
    expect(syncPort(phone).vector()).toEqual(before)
    expect(await stored(other.storage, r.group)).toHaveLength(Object.values(before).reduce((a, b) => a + b, 0))
  })

  it('stores before it takes: a failed append leaves the set as it was', async () => {
    const { o, r, input } = await setup()
    const other = await second(o, r.group, r.member)
    const phone = await other.open()
    const before = syncPort(phone).vector()
    await r.addExpense(input(100))
    other.storage.failNext = true
    await expect(syncPort(phone).receive(syncPort(r).delta(before))).rejects.toThrow()
    expect(syncPort(phone).vector()).toEqual(before)
    expect(await syncPort(phone).receive(syncPort(r).delta(before))).toBe('ok')
  })

  it('reports malformed for a record with a bad envelope, writing nothing', async () => {
    const { r } = await setup()
    const bad = { dot: { replica: 'x', seq: 1 } } as unknown as Record
    expect(await syncPort(r).receive([bad])).toBe('malformed')
  })

  it('waits for a write in progress, and a write waits for it', async () => {
    const { o, r, input } = await setup()
    const other = await second(o, r.group, r.member)
    const phone = await other.open()
    const before = syncPort(phone).vector()
    await r.addExpense(input(100))
    const writing = phone.addMember('Ola')
    const receiving = syncPort(phone).receive(syncPort(r).delta(before))
    await Promise.all([writing, receiving])
    const records = await stored(other.storage, r.group)
    const set = new RecordSet()
    for (const record of records) expect(set.ingest(record)).toBe('added')
  })
})

describe('inviting (ADR-0007, ADR-0019)', () => {
  it('writes the token hash for the member and returns the token', async () => {
    const { o, r, sam } = await setup()
    const token = await r.createInvite(sam)
    expect(fromBase64Url(token)).toHaveLength(16)
    const last = (await stored(o.storage, r.group)).at(-1)
    expect(last?.body).toEqual({ type: 'invite.create', memberId: sam, tokenHash: tokenHashOf(token) })
    expect(last?.author).toBe(r.member)
    expect(await r.createInvite(sam)).not.toBe(token)
  })

  it('refuses a member the group does not have, writing nothing', async () => {
    const { o, r } = await setup()
    const before = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.createInvite('nobody'))).toBe('unknown-member')
    expect(await stored(o.storage, r.group)).toHaveLength(before)
  })
})

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

// A server that answers one socket as `answer` says. Records what it was sent.
const server = (answer: (redeem: string, nonce: string) => { joined: string } | { close: string } | { frame: string } | 'silent') => {
  const seen = { urls: [] as string[], sent: [] as string[], closed: 0 }
  const transport: TransportAdapter = {
    connect: (url, on) => {
      seen.urls.push(url)
      const nonce = toBase64Url(new Uint8Array(16).fill(1))
      Promise.resolve().then(() => {
        on.open()
        on.message(JSON.stringify({ t: 'challenge', nonce }))
      })
      return {
        send: (text) => {
          seen.sent.push(text)
          const reply = answer(text, nonce)
          if (reply === 'silent') return
          if ('frame' in reply) on.message(reply.frame)
          else if ('joined' in reply) {
            on.message(JSON.stringify({ t: 'joined', member: reply.joined }))
            on.message(JSON.stringify({ t: 'ready', vector: {} }))
          } else on.close(reply.close)
        },
        close: () => {
          seen.closed += 1
        },
      }
    },
  }
  return { transport, seen }
}

describe('joining (ADR-0007, ADR-0019)', () => {
  const GROUP = 'a'.repeat(32)
  const TOKEN = toBase64Url(new Uint8Array(16).fill(5))
  const joinOptions = (transport: TransportAdapter, over: Partial<ReplicaOptions> = {}) => ({ ...options({ signer: new MemorySigner('nkem'), ...over }), transport, url: `wss://x/g/${GROUP}` })

  it("redeems the token and takes the invite's member as its own, writing nothing yet", async () => {
    const { transport, seen } = server(() => ({ joined: 'm2' }))
    const o = joinOptions(transport)
    const result = await Replica.join(o, { group: GROUP, token: TOKEN })
    if (result.status !== 'joined') throw new Error(result.status)
    const key = MemorySigner.keyOf('nkem')
    expect(seen.urls).toEqual([o.url])
    expect(parseRedeem(seen.sent[0] ?? '')).toMatchObject({ t: 'redeem', publicKey: toBase64Url(key), token: TOKEN })
    expect(seen.closed).toBe(1)
    expect(result.replica.member).toBe('m2')
    expect(result.replica.group).toBe(GROUP)
    expect(await o.storage.getMeta(identityKey(GROUP))).toBe('m2')
    // Its device.bind waits until it holds the member (ADR-0021).
    expect(await stored(o.storage, GROUP)).toEqual([])
    expect(syncPort(result.replica).genesis).toBeUndefined()
    expect((await Replica.open(o, GROUP)).member).toBe('m2')
  })

  // The inviter's group, and a joining device that redeems Sam's invite as `name`.
  const joining = async (name?: string) => {
    const { o: inviter, r, sam } = await setup()
    const token = await r.createInvite(sam)
    const { transport } = server(() => ({ joined: sam }))
    const o = joinOptions(transport, { runtime: new ManualRuntime(1) })
    const result = await Replica.join(o, { group: r.group, token, ...(name === undefined ? {} : { name }) })
    if (result.status !== 'joined') throw new Error(result.status)
    const catchUp = () => syncPort(result.replica).receive(syncPort(r).delta(syncPort(result.replica).vector()))
    return { inviter, r, sam, token, o, phone: result.replica, catchUp }
  }

  it('writes its device.bind with the invite, and its own name, once it holds the member (ADR-0007, ADR-0021)', async () => {
    const { r, sam, token, o, phone, catchUp } = await joining('Samuel K.')
    expect(await catchUp()).toBe('ok')
    await settle()
    await syncPort(phone).receive([])
    const mine = (await stored(o.storage, r.group)).filter((x) => x.dot.replica === deviceIdOf(MemorySigner.keyOf('nkem')))
    expect(mine.map((x) => x.body)).toEqual([
      { type: 'device.bind', memberId: sam, devicePublicKey: toBase64Url(MemorySigner.keyOf('nkem')), invite: tokenHashOf(token) },
      { type: 'member.rename', memberId: sam, name: 'Samuel K.' },
    ])
    expect(mine.every((x) => x.author === sam)).toBe(true)
    // The rename had seen the member added, so it counts.
    expect(phone.getSnapshot().members.find((m) => m.id === sam)?.name).toBe('Samuel K.')
    const person = phone.getSnapshot().people.find((p) => p.member === sam)
    expect(person?.phones).toMatchObject([{ member: sam, invite: { by: r.member }, was: 'Sam' }])
    // Written once: more records arriving write nothing more.
    await r.addMember('Ola')
    await catchUp()
    await settle()
    expect((await stored(o.storage, r.group)).filter((x) => x.dot.replica === deviceIdOf(MemorySigner.keyOf('nkem')))).toHaveLength(2)
    // And a reload writes nothing more.
    await Replica.open(o, r.group)
    expect((await stored(o.storage, r.group)).filter((x) => x.dot.replica === deviceIdOf(MemorySigner.keyOf('nkem')))).toHaveLength(2)
  })

  it('writes no rename when the name is the one it already has, or none was given', async () => {
    for (const name of ['Sam', undefined]) {
      const { r, o, catchUp } = await joining(name)
      await catchUp()
      await settle()
      const mine = (await stored(o.storage, r.group)).filter((x) => x.dot.replica === deviceIdOf(MemorySigner.keyOf('nkem')))
      expect(mine.map((x) => x.body.type)).toEqual(['device.bind'])
    }
  })

  it('still writes them after a reload before the member arrived', async () => {
    const { r, sam, o } = await joining('Samuel K.')
    const again = await Replica.open(o, r.group)
    expect(await stored(o.storage, r.group)).toEqual([])
    await syncPort(again).receive(syncPort(r).delta(syncPort(again).vector()))
    await settle()
    expect(again.getSnapshot().members.find((m) => m.id === sam)?.name).toBe('Samuel K.')
  })

  // A phone the server refused (a server that lost its binding) joins again with a fresh
  // invite for its own member and keeps everything it holds (ADR-0021 amendment).
  it('redeems again for a group it is in, keeping its identity and its records', async () => {
    const { o, r, input } = await setup()
    await r.addExpense(input(900))
    const before = await stored(o.storage, r.group)
    const { transport, seen } = server(() => ({ joined: r.member }))
    const result = await Replica.join({ ...o, transport, url: 'wss://x' }, { group: r.group, token: TOKEN })
    if (result.status !== 'joined') throw new Error(result.status)
    expect(seen.urls).toEqual(['wss://x'])
    expect(result.replica.member).toBe(r.member)
    expect(await stored(o.storage, r.group)).toEqual(before)
    expect(syncPort(result.replica).genesis).toBe(syncPort(r).genesis)
  })

  it("refuses an invite for another member of a group it is in, keeping its identity", async () => {
    const { o, r, sam } = await setup()
    const { transport } = server(() => ({ joined: sam }))
    expect(await Replica.join({ ...o, transport, url: 'wss://x' }, { group: r.group, token: TOKEN })).toEqual({ status: 'refused', reason: 'unauthorized' })
    expect(await o.storage.getMeta(identityKey(r.group))).toBe(r.member)
  })

  // Waiting: try again later, as with no signal. Refused: final (ADR-0019).
  it.each([
    ['not-known', { status: 'waiting', reason: 'not-known', since: 0 }],
    ['stalled', { status: 'waiting', reason: 'offline', since: 0 }],
    ['declined', { status: 'waiting', reason: 'offline', since: 0 }],
    ['', { status: 'waiting', reason: 'offline', since: 0 }],
    ['expired', { status: 'refused', reason: 'expired' }],
    ['unauthorized', { status: 'refused', reason: 'unauthorized' }],
    ['malformed', { status: 'refused', reason: 'malformed' }],
    ['revoked', { status: 'refused', reason: 'revoked' }],
    ['cancelled', { status: 'refused', reason: 'cancelled' }],
    ['protocol', { status: 'refused', reason: 'malformed' }],
    ['mismatch', { status: 'refused', reason: 'malformed' }],
  ])('answers a close with %j as %o, storing no identity or record', async (reason, expected) => {
    const { transport, seen } = server(() => ({ close: reason }))
    const o = joinOptions(transport)
    expect(await Replica.join(o, { group: GROUP, token: TOKEN })).toEqual(expected)
    expect(await o.storage.getMeta(identityKey(GROUP))).toBeUndefined()
    expect(await stored(o.storage, GROUP)).toEqual([])
    expect(seen.closed).toBe(1)
  })

  it('is refused as malformed when the server answers with something other than joined', async () => {
    const { transport } = server(() => ({ frame: JSON.stringify({ t: 'ready', vector: {} }) }))
    expect(await Replica.join(joinOptions(transport), { group: GROUP, token: TOKEN })).toEqual({ status: 'refused', reason: 'malformed' })
  })

  it('keeps when this device first tried the token, across later tries', async () => {
    const runtime = new ManualRuntime(1)
    const storage = new MemoryStorage()
    const { transport } = server(() => ({ close: 'not-known' }))
    runtime.advance(1_000.5)
    expect(await Replica.join(joinOptions(transport, { runtime, storage }), { group: GROUP, token: TOKEN })).toEqual({ status: 'waiting', reason: 'not-known', since: 1_000 })
    runtime.advance(5_000)
    expect(await Replica.join(joinOptions(transport, { runtime, storage }), { group: GROUP, token: TOKEN })).toMatchObject({ since: 1_000 })
    const other = toBase64Url(new Uint8Array(16).fill(6))
    expect(await Replica.join(joinOptions(transport, { runtime, storage }), { group: GROUP, token: other })).toMatchObject({ since: 6_000 })
  })

  it('types offline and not-known as the only waiting results, and carries no deadline', () => {
    type Waiting = Extract<JoinResult, { status: 'waiting' }>
    expectTypeOf<Waiting['reason']>().toEqualTypeOf<'offline' | 'not-known'>()
    expectTypeOf<keyof Waiting>().toEqualTypeOf<'status' | 'reason' | 'since'>()
    expectTypeOf<Extract<JoinResult, { status: 'refused' }>['reason']>().toEqualTypeOf<'expired' | 'cancelled' | 'unauthorized' | 'revoked' | 'malformed'>()
    expectTypeOf<JoinResult['status']>().toEqualTypeOf<'joined' | 'waiting' | 'refused'>()
  })

  it('is waiting offline when nothing answers in time, and closes the socket', async () => {
    const runtime = new ManualRuntime(1)
    const { transport, seen } = server(() => 'silent')
    const pending = Replica.join(joinOptions(transport, { runtime }), { group: GROUP, token: TOKEN })
    await settle()
    runtime.advance(JOIN_TIMEOUT_MS - 1)
    let settled = false
    void pending.then(() => {
      settled = true
    })
    await settle()
    expect(settled).toBe(false)
    runtime.advance(1)
    expect(await pending).toEqual({ status: 'waiting', reason: 'offline', since: 0 })
    expect(seen.closed).toBe(1)
  })

  it('refuses a token that is not one, without connecting', async () => {
    const { transport, seen } = server(() => ({ joined: 'm2' }))
    expect(await reasonOf(() => Replica.join(joinOptions(transport), { group: GROUP, token: 'short' }))).toBe('invite')
    expect(seen.urls).toEqual([])
  })
})

describe('renaming a member (DESIGN §10.6, ADR-0021)', () => {
  it('renames a member with no phone yet', async () => {
    const { r, sam } = await setup()
    await r.renameMember(sam, 'Sam W.')
    expect(r.getSnapshot().members.find((m) => m.id === sam)?.name).toBe('Sam W.')
  })

  it('renames itself, phone or not', async () => {
    const { r } = await setup()
    await r.renameMember(r.member, 'Maya O.')
    expect(r.getSnapshot().members.find((m) => m.id === r.member)?.name).toBe('Maya O.')
  })

  it('refuses someone else who has a phone, a member it does not know and an empty name, writing nothing', async () => {
    const { o, r, sam } = await setup()
    const key = toBase64Url(MemorySigner.keyOf('sam'))
    // Sam's phone binds; Maya's replica learns of it.
    const bindRecord: Record = { dot: { replica: deviceIdOf(MemorySigner.keyOf('sam')), seq: 1 }, deps: syncPort(r).vector(), author: sam, wall: 1, body: { type: 'device.bind', memberId: sam, devicePublicKey: key } }
    expect(await syncPort(r).receive([bindRecord])).toBe('ok')
    const before = (await stored(o.storage, r.group)).length
    expect(await reasonOf(() => r.renameMember(sam, 'Samuel'))).toBe('has-phone')
    expect(await reasonOf(() => r.renameMember('nobody', 'X'))).toBe('unknown-member')
    expect(await reasonOf(() => r.renameMember(r.member, ''))).toBe('name')
    expect(await stored(o.storage, r.group)).toHaveLength(before)
  })

  it('writes nothing when the name is unchanged', async () => {
    const { o, r, sam } = await setup()
    const before = (await stored(o.storage, r.group)).length
    await r.renameMember(sam, 'Sam')
    expect(await stored(o.storage, r.group)).toHaveLength(before)
  })
})

describe('removing a phone and revoking invites (ADR-0022)', () => {
  // A phone bound to `member` by `name`'s key, received from the server.
  const phoneOf = async (r: Replica, member: string, name: string, invite?: string) => {
    const key = MemorySigner.keyOf(name)
    const record: Record = {
      dot: { replica: deviceIdOf(key), seq: 1 },
      deps: syncPort(r).vector(),
      author: member,
      wall: 1,
      body: { type: 'device.bind', memberId: member, devicePublicKey: toBase64Url(key), ...(invite === undefined ? {} : { invite }) },
    }
    expect(await syncPort(r).receive([record])).toBe('ok')
    return toBase64Url(key)
  }
  const mine = async (o: ReplicaOptions, r: Replica) => (await stored(o.storage, r.group)).filter((x) => x.dot.replica === MAYA).map((x) => x.body)

  it("removes another of its member's phones, and revokes the invite it came through", async () => {
    const { o, r } = await setup()
    const token = await r.createInvite(r.member)
    const key = await phoneOf(r, r.member, 'maya-old', tokenHashOf(token))
    const before = (await mine(o, r)).length
    await r.removePhone(key)
    expect((await mine(o, r)).slice(before)).toEqual([
      { type: 'device.revoke', deviceId: deviceIdOf(MemorySigner.keyOf('maya-old')) },
      { type: 'invite.revoke', tokenHash: tokenHashOf(token) },
    ])
    const phone = r.getSnapshot().people.find((p) => p.member === r.member)?.phones.find((p) => p.device === key)
    expect(phone?.removed).not.toBeNull()
    expect(phone?.invite?.revoked).not.toBeNull()
    // Removed already: nothing more.
    await r.removePhone(key)
    expect((await mine(o, r)).length).toBe(before + 2)
  })

  it('writes no invite revoke for a phone with no invite, or one already revoked', async () => {
    const { o, r } = await setup()
    const plain = await phoneOf(r, r.member, 'maya-a')
    const token = await r.createInvite(r.member)
    const linked = await phoneOf(r, r.member, 'maya-b', tokenHashOf(token))
    // The linked phone revoked its own link already.
    const revoke: Record = { dot: { replica: deviceIdOf(MemorySigner.keyOf('maya-b')), seq: 2 }, deps: syncPort(r).vector(), author: r.member, wall: 2, body: { type: 'invite.revoke', tokenHash: tokenHashOf(token) } }
    expect(await syncPort(r).receive([revoke])).toBe('ok')
    const before = (await mine(o, r)).length
    await r.removePhone(plain)
    await r.removePhone(linked)
    expect((await mine(o, r)).slice(before).map((b) => b.type)).toEqual(['device.revoke', 'device.revoke'])
  })

  it('refuses a phone of someone else, a key nobody bound, and this phone, writing nothing', async () => {
    const { o, r, sam } = await setup()
    const sams = await phoneOf(r, sam, 'sam')
    const before = (await mine(o, r)).length
    expect(await reasonOf(() => r.removePhone(sams))).toBe('not-yours')
    expect(await reasonOf(() => r.removePhone(toBase64Url(MemorySigner.keyOf('nobody'))))).toBe('not-yours')
    expect(await reasonOf(() => r.removePhone(toBase64Url(MemorySigner.keyOf('maya'))))).toBe('this-phone')
    expect((await mine(o, r)).length).toBe(before)
  })

  // A used link still binds another phone until it expires (ADR-0022, amendment 2026-12-13).
  it('revokes every live invite of a member, used or not, nothing twice, and leaves the phones that came through them', async () => {
    const { o, r, sam } = await setup()
    const first = await r.createInvite(sam)
    const used = await r.createInvite(sam)
    const third = await r.createInvite(sam)
    const key = await phoneOf(r, sam, 'sam', tokenHashOf(used))
    const before = (await mine(o, r)).length
    await r.revokeInvites(sam)
    expect((await mine(o, r)).slice(before)).toEqual([
      { type: 'invite.revoke', tokenHash: tokenHashOf(first) },
      { type: 'invite.revoke', tokenHash: tokenHashOf(used) },
      { type: 'invite.revoke', tokenHash: tokenHashOf(third) },
    ])
    const phone = r.getSnapshot().people.find((p) => p.member === sam)?.phones.find((p) => p.device === key)
    expect(phone?.removed).toBeNull()
    expect(phone?.invite?.revoked).not.toBeNull()
    await r.revokeInvites(sam)
    expect((await mine(o, r)).length).toBe(before + 3)
    expect(await reasonOf(() => r.revokeInvites('nobody'))).toBe('unknown-member')
  })

  it('lets anyone rename a member whose every phone was removed', async () => {
    const { r, sam } = await setup()
    const key = await phoneOf(r, sam, 'sam')
    const revoke: Record = { dot: { replica: deviceIdOf(MemorySigner.keyOf('sam')), seq: 2 }, deps: syncPort(r).vector(), author: sam, wall: 2, body: { type: 'device.revoke', deviceId: deviceIdOf(fromBase64Url(key) ?? new Uint8Array()) } }
    expect(await syncPort(r).receive([revoke])).toBe('ok')
    await r.renameMember(sam, 'Samuel')
    expect(r.getSnapshot().members.find((m) => m.id === sam)?.name).toBe('Samuel')
  })
})

describe('a copy of the records (ADR-0014)', () => {
  it('gives every record held, as stored, in an order a fresh set ingests', async () => {
    const { o, r, input } = await setup()
    await r.addExpense(input(900))
    const copy = r.records()
    expect([...copy].sort((a, b) => a.dot.seq - b.dot.seq)).toEqual(await stored(o.storage, r.group))
    const set = new RecordSet()
    for (const record of copy) expect(set.ingest(record)).toBe('added')
  })
})

describe('bringing back a saved copy (ADR-0014)', () => {
  // Another phone of the same member, holding what the group held when it was made.
  const otherPhone = async (o: ReplicaOptions, r: Replica) => {
    const storage = new MemoryStorage()
    await storage.setMeta(identityKey(r.group), r.member)
    await storage.append(r.group, await stored(o.storage, r.group))
    return { storage, phone: await Replica.open({ ...o, storage, signer: new MemorySigner('maya-new') }, r.group) }
  }
  // A phone of `member` by `name`'s key, received by `r` as the server would relay it.
  const bindOf = async (r: Replica, member: string, name: string): Promise<Record> => {
    const key = MemorySigner.keyOf(name)
    const record: Record = { dot: { replica: deviceIdOf(key), seq: 1 }, deps: syncPort(r).vector(), author: member, wall: 1, body: { type: 'device.bind', memberId: member, devicePublicKey: toBase64Url(key) } }
    expect(await syncPort(r).receive([record])).toBe('ok')
    return record
  }

  it("adds this member's records the phone lacks, stores them, and adds nothing twice", async () => {
    const { o, r, input } = await setup()
    const { storage, phone } = await otherPhone(o, r)
    await r.addExpense(input(900))
    await r.addExpense(input(300))
    let told = 0
    phone.subscribe(() => {
      told += 1
    })
    expect(await phone.importCopy(r.records())).toEqual({ status: 'added', count: 2 })
    expect(told).toBe(1)
    expect(JSON.stringify(phone.getSnapshot())).toBe(JSON.stringify(r.getSnapshot()))
    expect((await stored(storage, r.group)).length).toBe((await stored(o.storage, r.group)).length)
    expect(await phone.importCopy(r.records())).toEqual({ status: 'added', count: 0 })
    expect(told).toBe(1)
  })

  it("leaves out another member's records, which come from the server (I13)", async () => {
    const { o, r, sam, input } = await setup()
    const { phone } = await otherPhone(o, r)
    await r.addExpense(input(900))
    await bindOf(r, sam, 'sam')
    expect(await phone.importCopy(r.records())).toEqual({ status: 'added', count: 1 })
    expect(phone.records().some((x) => x.author === sam)).toBe(false)
  })

  // The server binds a phone when it joins, so a phone this one has not seen bound is one
  // the server may not know; a bind inside the copy cannot vouch for itself.
  it('leaves out records from a phone this phone has not seen bound to the member', async () => {
    const { o, r, input } = await setup()
    const { phone } = await otherPhone(o, r)
    await r.addExpense(input(900))
    const stranger = await bindOf(r, r.member, 'stranger')
    expect(await phone.importCopy(r.records())).toEqual({ status: 'added', count: 1 })
    expect(phone.records().some((x) => x.dot.replica === stranger.dot.replica)).toBe(false)
  })

  it("leaves out a record on one of this member's phones that names someone else as author", async () => {
    const { o, r, sam } = await setup()
    const bind = await bindOf(r, r.member, 'maya-b')
    const { phone } = await otherPhone(o, r)
    const forged: Record = { dot: { replica: bind.dot.replica, seq: 2 }, deps: syncPort(r).vector(), author: sam, wall: 3, body: { type: 'invite.revoke', tokenHash: 'c'.repeat(64) } }
    expect(await syncPort(r).receive([forged])).toBe('ok')
    expect(await phone.importCopy(r.records())).toEqual({ status: 'added', count: 0 })
  })

  it('leaves out what a removed phone wrote: it never reaches the group (ADR-0022)', async () => {
    const { o, r } = await setup()
    const bind = await bindOf(r, r.member, 'maya-b')
    const deps = syncPort(r).vector()
    await r.removePhone(toBase64Url(MemorySigner.keyOf('maya-b')))
    const { phone } = await otherPhone(o, r)
    const late: Record = { dot: { replica: bind.dot.replica, seq: 2 }, deps, author: r.member, wall: 3, body: { type: 'invite.revoke', tokenHash: 'b'.repeat(64) } }
    expect(await syncPort(r).receive([late])).toBe('ok')
    expect(await phone.importCopy(r.records())).toEqual({ status: 'added', count: 0 })
  })

  it('refuses the whole copy, adding nothing, when a record it would add needs one it lacks', async () => {
    const { o, r, sam, input } = await setup()
    const { storage, phone } = await otherPhone(o, r)
    await r.addExpense(input(500))
    await bindOf(r, sam, 'sam')
    await r.addExpense(input(900))
    const before = (await stored(storage, r.group)).length
    expect(await phone.importCopy(r.records())).toEqual({ status: 'refused', reason: 'missing' })
    expect((await stored(storage, r.group)).length).toBe(before)
    expect(phone.records().length).toBe(before)
  })

  it('refuses a copy that disagrees with what the phone holds, and one that is not records', async () => {
    const { o, r, input } = await setup()
    const { phone } = await otherPhone(o, r)
    await r.addExpense(input(900))
    const [first, ...rest] = r.records()
    if (first === undefined) throw new Error('unreachable')
    expect(await phone.importCopy([{ ...first, wall: first.wall + 1 }, ...rest])).toEqual({ status: 'refused', reason: 'mismatch' })
    expect(await phone.importCopy([{ not: 'a record' }])).toEqual({ status: 'refused', reason: 'malformed' })
    expect(await phone.importCopy([])).toEqual({ status: 'added', count: 0 })
  })
})

describe('when a record was written, for display (ADR-0021)', () => {
  it("gives a held record's wall clock by event id, and nothing for one it does not hold", async () => {
    const runtime = new ManualRuntime(1)
    const o = options({ runtime })
    const r = await create(o)
    runtime.advance(5_000)
    const sam = await r.addMember('Sam')
    await r.createInvite(sam)
    const invite = r.getSnapshot().people.find((p) => p.member === sam)?.invites[0]
    expect(r.written(invite?.event ?? '')).toBe(5_000)
    expect(r.written(`${MAYA}:1`)).toBe(0)
    expect(r.written(`${MAYA}:99`)).toBeUndefined()
    expect(r.written('nonsense')).toBeUndefined()
  })
})

describe('the public surface', () => {
  it('offers exactly the intent methods, none taking or returning a version vector', async () => {
    const methods = Object.getOwnPropertyNames(Replica.prototype).filter((name) => name !== 'constructor').sort()
    expect(methods).toEqual(
      [
        'addExpense',
        'addMember',
        'after',
        'answerReopen',
        'barrier',
        'claimPayment',
        'confirmPayment',
        'createInvite',
        'decideDuplicate',
        'editExpense',
        'getSnapshot',
        'held',
        'importCopy',
        'recordPayment',
        'records',
        'removeExpense',
        'remainder',
        'removePhone',
        'renameMember',
        'requestReopen',
        'resolveExpense',
        'restoreExpense',
        'notYetPayment',
        'retractPayment',
        'revokeInvites',
        'sharesOf',
        'subscribe',
        'withdrawReopen',
        'written',
      ].sort(),
    )
    expect(Object.getOwnPropertyNames(Replica).filter((n) => typeof (Replica as unknown as { [k: string]: unknown })[n] === 'function').sort()).toEqual([
      'createGroup',
      'join',
      'open',
    ])
    const { r, input } = await setup()
    await r.addExpense(input(100))
    const json = JSON.stringify(r.getSnapshot())
    expect(json).not.toContain('deps')
    expect(json).not.toContain(`"${MAYA}"`)
  })
})
