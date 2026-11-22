// The storage contract every StorageAdapter must pass (ADR-0010, I1, I15, I17). Framework-
// free: each case is a named async function that throws ContractError, so an adapter's
// own test file runs it under any runner.
import type { GroupId, StorageAdapter } from './adapters.ts'
import type { VersionVector } from './clock.ts'
import { SyncDriver } from './driver.ts'
import { ManualRuntime, MemoryHub, MemorySigner, MemoryStorage } from './memory.ts'
import { type Record, sameContent } from './record.ts'
import { identityKey, Replica, syncPort } from './replica.ts'
import { RecordSet } from './set.ts'

export interface StorageHarness {
  // A new, empty store, isolated from every other.
  open(): Promise<StorageAdapter>
  // The same store as a restarted app would find it. Anything an append resolved is there.
  reopen(storage: StorageAdapter): Promise<StorageAdapter>
  // A body value this store cannot persist, to make an append fail partway through a batch.
  readonly unstorable: unknown
}

export type ContractCase = { readonly name: string; run(): Promise<void> }

export class ContractError extends Error {}

const must = (holds: boolean, what: string): void => {
  if (!holds) throw new ContractError(what)
}

// Records that are causally closed in the order given, each having seen all before it.
export function causalRecords(count: number, replicas = 3, from: VersionVector = {}): Record[] {
  let seen: VersionVector = { ...from }
  const out: Record[] = []
  for (let i = 0; i < count; i++) {
    const replica = `r${i % replicas}`
    const seq = (seen[replica] ?? 0) + 1
    out.push({ dot: { replica, seq }, deps: seen, author: 'm', wall: i, body: { type: 'test.note', n: i } })
    seen = { ...seen, [replica]: seq }
  }
  return out
}

const all = async (storage: StorageAdapter, group: GroupId): Promise<Record[]> => {
  const out: Record[] = []
  for await (const batch of storage.load(group)) out.push(...batch)
  return out
}

const dots = (records: readonly Record[]): string => records.map((r) => `${r.dot.replica}:${r.dot.seq}`).join(' ')

const rejects = async (run: () => Promise<unknown>): Promise<boolean> => {
  try {
    await run()
    return false
  } catch {
    return true
  }
}

const withBody = (record: Record, body: Record['body']): Record => ({ ...record, body })

export function storageContract(harness: StorageHarness): ContractCase[] {
  const cases: ContractCase[] = []
  const test = (name: string, run: (storage: StorageAdapter) => Promise<void>): void => {
    cases.push({ name, run: async () => run(await harness.open()) })
  }

  test('starts empty', async (s) => {
    must(sameContent(await s.groups(), []), 'a new store lists no groups')
    must((await all(s, 'g')).length === 0, 'a new store loads nothing')
    must((await s.getMeta('k')) === undefined, 'a new store has no meta')
  })

  test('loads in append order, batch by batch and within a batch (ADR-0010)', async (s) => {
    const [a1, b1, a2, c1, b2] = causalRecords(5)
    if (!a1 || !b1 || !a2 || !c1 || !b2) throw new ContractError('unreachable')
    // Not dot order: an adapter that sorts by (replica, seq) fails here.
    await s.append('g', [b1, a1])
    await s.append('g', [c1, a2])
    await s.append('g', [b2])
    must(dots(await all(s, 'g')) === dots([b1, a1, c1, a2, b2]), `load order: ${dots(await all(s, 'g'))}`)
  })

  test('keeps a held dot in its first position with its first content (I1)', async (s) => {
    const [a, b, c] = causalRecords(3)
    if (!a || !b || !c) throw new ContractError('unreachable')
    await s.append('g', [a, b])
    await s.append('g', [withBody(a, { type: 'test.forged' }), c, withBody(b, { type: 'test.forged' })])
    const loaded = await all(s, 'g')
    must(dots(loaded) === dots([a, b, c]), `order after re-append: ${dots(loaded)}`)
    must(sameContent(loaded, [a, b, c]), 'a re-appended dot replaced its first content')
  })

  test('keeps the first of a dot repeated within one batch', async (s) => {
    const [a, b] = causalRecords(2)
    if (!a || !b) throw new ContractError('unreachable')
    await s.append('g', [a, withBody(a, { type: 'test.forged' }), b])
    must(sameContent(await all(s, 'g'), [a, b]), 'a dot repeated in a batch was stored twice or as the later copy')
  })

  test('is idempotent: the same batch twice changes nothing', async (s) => {
    const records = causalRecords(6)
    await s.append('g', records)
    const once = await all(s, 'g')
    const bytes = s.estimate ? (await s.estimate()).bytes : 0
    await s.append('g', records)
    must(sameContent(await all(s, 'g'), once), 'a repeated batch changed the log')
    if (s.estimate) must((await s.estimate()).bytes === bytes, 'a repeated batch grew the estimate')
  })

  test('appends nothing from a batch that fails, and keeps working (atomic)', async (s) => {
    const [a, b, c, d] = causalRecords(4)
    if (!a || !b || !c || !d) throw new ContractError('unreachable')
    await s.append('g', [a])
    const poisoned = withBody(c, { type: 'test.note', value: harness.unstorable } as Record['body'])
    must(await rejects(() => s.append('g', [b, poisoned, d])), 'an append with an unstorable record resolved')
    must(sameContent(await all(s, 'g'), [a]), `a failed append left part of its batch: ${dots(await all(s, 'g'))}`)
    await s.append('g', [b, c, d])
    must(sameContent(await all(s, 'g'), [a, b, c, d]), 'the store stopped working after a failed append')
  })

  test('lands appends issued without waiting in the order they were called', async (s) => {
    const records = causalRecords(12)
    await Promise.all([0, 3, 6, 9].map((i) => s.append('g', records.slice(i, i + 3))))
    must(dots(await all(s, 'g')) === dots(records), `concurrent appends reordered: ${dots(await all(s, 'g'))}`)
  })

  test('treats an empty batch as nothing', async (s) => {
    await s.append('g', [])
    must(sameContent(await s.groups(), []), 'an empty append created a group')
  })

  test('keeps groups apart and lists each once, in text order', async (s) => {
    const records = causalRecords(2)
    await s.append('g2', records)
    await s.append('g1', records.slice(0, 1))
    await s.append('g2', records)
    await s.setMeta('g3', 'meta is not a group')
    must(sameContent(await s.groups(), ['g1', 'g2']), `groups: ${JSON.stringify(await s.groups())}`)
    must((await all(s, 'g1')).length === 1 && (await all(s, 'g2')).length === 2, 'groups share a log')
  })

  test('stores copies: neither the caller nor a reader can change what is stored (I1)', async (s) => {
    const [a] = causalRecords(1)
    if (!a) throw new ContractError('unreachable')
    const mine: Record = JSON.parse(JSON.stringify(a))
    await s.append('g', [mine])
    const scribble = (record: Record | undefined, n: number) => {
      if (record) (record.body as unknown as { n: number }).n = n
    }
    scribble(mine, 99)
    scribble((await all(s, 'g'))[0], 98)
    must(sameContent(await all(s, 'g'), [a]), 'a stored record changed after append or load')
  })

  test('holds meta, last write wins per key', async (s) => {
    await s.setMeta('k', 'one')
    await s.setMeta('j', 'other')
    await s.setMeta('k', 'two')
    must((await s.getMeta('k')) === 'two' && (await s.getMeta('j')) === 'other', 'meta lost or crossed')
  })

  test('keeps everything an append or setMeta resolved across a reopen (I15)', async (s) => {
    const records = causalRecords(5)
    await s.append('g', records.slice(0, 2))
    await s.append('g', records.slice(2))
    await s.append('h', records.slice(0, 1))
    await s.setMeta('k', 'v')
    const again = await harness.reopen(s)
    must(sameContent(await all(again, 'g'), records), 'records lost or reordered across a reopen')
    must(sameContent(await again.groups(), ['g', 'h']), 'groups lost across a reopen')
    must((await again.getMeta('k')) === 'v', 'meta lost across a reopen')
    await again.append('g', records)
    must((await all(again, 'g')).length === 5, 'idempotence lost across a reopen')
  })

  test('rebuilds a record set that declines nothing from a large load (I17)', async (s) => {
    const records = causalRecords(2500, 5)
    for (let i = 0; i < records.length; i += 700) await s.append('g', records.slice(i, i + 700))
    const set = new RecordSet()
    let batches = 0
    for await (const batch of (await harness.reopen(s)).load('g')) {
      batches += 1
      for (const record of batch) must(set.ingest(record) === 'added', `load declined ${record.dot.replica}:${record.dot.seq}`)
    }
    must(set.size === records.length && batches > 0, `rebuilt ${set.size} of ${records.length}`)
  })

  test('grows its estimate, if it has one', async (s) => {
    if (!s.estimate) return
    const before = (await s.estimate()).bytes
    await s.append('g', causalRecords(3))
    must((await s.estimate()).bytes > before, 'estimate did not grow')
  })

  // Both write paths reach this store: local writes and chunks received through sync.
  test('reopens a replica to an identical view', async (s) => {
    const runtime = new ManualRuntime(7)
    const hub = new MemoryHub(runtime, { chunk: 2, faults: { duplicate: 0.3, delay: 40 } })
    const options = { transport: hub.transport(), runtime, url: 'memory://contract', chunk: 2 }
    const a = await Replica.createGroup({ storage: s, runtime, signer: new MemorySigner('ra') }, { name: 'Lisbon', currency: 'EUR', member: 'Maya' })
    const other = new MemoryStorage()
    await other.setMeta(identityKey(a.group), a.member)
    const b = await Replica.open({ storage: other, runtime, signer: new MemorySigner('rb') }, a.group)
    const drivers = [new SyncDriver(a, options), new SyncDriver(b, options)]
    for (const d of drivers) d.start()
    const spend = (amountMinor: number) => ({ amountMinor, payers: [{ member: a.member, amountMinor }], split: { kind: 'equal' as const, members: [a.member] }, description: `x${amountMinor}`, date: '2026-11-20' })
    const until = async (done: () => boolean) => {
      for (let i = 0; i < 400 && !done(); i++) {
        runtime.advance(20)
        for (const d of drivers) await d.idle()
      }
    }
    await a.addExpense(spend(300))
    await until(() => b.getSnapshot().expenses.length === 1)
    const sam = await b.addMember('Sam')
    const first = await b.addExpense(spend(1200))
    await until(() => a.getSnapshot().expenses.length === 2)
    await a.editExpense(first, { ...spend(1500), split: { kind: 'equal', members: [a.member, sam] } })
    await a.removeExpense(await a.addExpense(spend(50)))
    await until(() => JSON.stringify(a.getSnapshot()) === JSON.stringify(b.getSnapshot()))
    for (const d of drivers) d.stop()
    must(JSON.stringify(a.getSnapshot()) === JSON.stringify(b.getSnapshot()), 'the replicas did not converge')
    must(a.getSnapshot().expenses.length === 3, `expected 3 expenses, saw ${a.getSnapshot().expenses.length}`)
    const reopened = await Replica.open({ storage: await harness.reopen(s), runtime, signer: new MemorySigner('ra') }, a.group)
    must(JSON.stringify(reopened.getSnapshot()) === JSON.stringify(a.getSnapshot()), 'the reopened view differs')
    must(sameContent(syncPort(reopened).vector(), syncPort(a).vector()), 'the reopened vector differs')
    must(reopened.member === a.member, 'the reopened member differs')
  })

  return cases
}
