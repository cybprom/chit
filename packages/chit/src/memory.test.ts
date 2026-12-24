import { describe, expect, it } from 'vitest'
import { parseChallenge, TOKEN_BYTES, toBase64Url } from './auth.ts'
import { SyncDriver } from './driver.ts'
import { ManualRuntime, MemoryHub, MemorySigner, MemoryStorage } from './memory.ts'
import type { Record } from './record.ts'
import { Replica } from './replica.ts'

const rec = (replica: string, seq: number, note = ''): Record => ({
  dot: { replica, seq },
  deps: seq > 1 ? { [replica]: seq - 1 } : {},
  author: 'm',
  wall: 0,
  body: { type: 'x', note },
})

const all = async (s: MemoryStorage, group: string): Promise<Record[]> => {
  const out: Record[] = []
  for await (const batch of s.load(group)) out.push(...batch)
  return out
}

describe('MemoryStorage', () => {
  it('loads in append order across batches (ADR-0010)', async () => {
    const s = new MemoryStorage()
    await s.append('g', [rec('b', 1), rec('a', 1)])
    await s.append('g', [rec('a', 2)])
    expect((await all(s, 'g')).map((r) => `${r.dot.replica}${r.dot.seq}`)).toEqual(['b1', 'a1', 'a2'])
  })

  it('keeps a held dot in its first position with its first content', async () => {
    const s = new MemoryStorage()
    await s.append('g', [rec('a', 1, 'first'), rec('b', 1)])
    await s.append('g', [rec('a', 1, 'second'), rec('a', 2)])
    const records = await all(s, 'g')
    expect(records.map((r) => r.body.note)).toEqual(['first', '', ''])
    expect(records).toHaveLength(3)
  })

  it('keeps groups apart and lists them', async () => {
    const s = new MemoryStorage()
    await s.append('g2', [rec('a', 1)])
    await s.append('g1', [rec('a', 1)])
    expect(await s.groups()).toEqual(['g1', 'g2'])
    expect(await all(s, 'none')).toEqual([])
  })

  it('stores copies, not the caller objects', async () => {
    const s = new MemoryStorage()
    const r = rec('a', 1)
    await s.append('g', [r])
    ;(r.body as unknown as { note: string }).note = 'changed'
    expect((await all(s, 'g'))[0]?.body.note).toBe('')
  })

  it('appends nothing from a batch when it fails', async () => {
    const s = new MemoryStorage()
    s.failNext = true
    await expect(s.append('g', [rec('a', 1)])).rejects.toThrow()
    expect(await all(s, 'g')).toEqual([])
    await s.append('g', [rec('a', 1)])
    expect(await all(s, 'g')).toHaveLength(1)
  })

  it('holds meta and estimates its size', async () => {
    const s = new MemoryStorage()
    expect(await s.getMeta('k')).toBeUndefined()
    await s.setMeta('k', 'v')
    expect(await s.getMeta('k')).toBe('v')
    const empty = (await s.estimate()).bytes
    await s.append('g', [rec('a', 1)])
    expect((await s.estimate()).bytes).toBeGreaterThan(empty)
  })
})

describe('ManualRuntime', () => {
  it('moves time only when told and fires timers in order', () => {
    const rt = new ManualRuntime(7)
    const fired: string[] = []
    rt.setTimer(20, () => fired.push('b'))
    rt.setTimer(10, () => fired.push('a'))
    const c = rt.setTimer(15, () => fired.push('c'))
    rt.clearTimer(c)
    expect(rt.now()).toBe(0)
    rt.advance(30)
    expect(rt.now()).toBe(30)
    expect(fired).toEqual(['a', 'b'])
  })

  it('gives the same bytes for the same seed', () => {
    const a = new ManualRuntime(42).randomBytes(16)
    const b = new ManualRuntime(42).randomBytes(16)
    const c = new ManualRuntime(43).randomBytes(16)
    expect([...a]).toEqual([...b])
    expect([...a]).not.toEqual([...c])
    expect(a).toHaveLength(16)
  })
})

// The hub answers a redeem from the invites it holds, as the relay does from its table, so a
// Node run can join through the real Replica.join (ADR-0010 amendment 2026-12-24, ADR-0019).
describe('MemoryHub.joins', () => {
  const setup = async () => {
    const runtime = new ManualRuntime(5)
    const hub = new MemoryHub(runtime)
    const ada = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('ada') }, { name: 'Lisbon', currency: 'EUR', member: 'Ada' })
    const tobi = await ada.addMember('Tobi')
    const token = await ada.createInvite(tobi)
    const driver = new SyncDriver(ada, { transport: hub.transport(), runtime, url: 'memory://g' })
    const drivers = [driver]
    // Runs the clock until `p` settles.
    const run = async <T>(p: Promise<T>): Promise<T> => {
      let done = false
      const out = p.finally(() => {
        done = true
      })
      for (let i = 0; i < 400 && !done; i++) {
        runtime.advance(50)
        for (const d of drivers) await d.idle()
        for (let k = 0; k < 5; k++) await Promise.resolve()
      }
      return out
    }
    // Ada's phone online until the hub holds all she wrote.
    const synced = async () => {
      driver.start()
      for (let i = 0; i < 100 && hub.set.size < ada.records().length; i++) {
        runtime.advance(50)
        await driver.idle()
      }
      expect(hub.set.size).toBe(ada.records().length)
    }
    const join = (t: string, signer = 'tobi') => Replica.join({ storage: new MemoryStorage(), runtime, signer: new MemorySigner(signer), transport: hub.joins(), url: 'memory://g' }, { group: ada.group, token: t })
    return { runtime, hub, ada, tobi, token, drivers, run, synced, join }
  }

  it('joins as the invited member once the hub holds the invite, and the joiner then syncs', async () => {
    const { runtime, hub, ada, tobi, token, drivers, run, synced, join } = await setup()
    await synced()
    const result = await run(join(token))
    if (result.status !== 'joined') throw new Error(result.status)
    expect(result.replica.member).toBe(tobi)
    const theirs = new SyncDriver(result.replica, { transport: hub.transport(), runtime, url: 'memory://g' })
    drivers.push(theirs)
    theirs.start()
    await run(new Promise((resolve) => runtime.setTimer(3000, () => resolve(undefined))))
    const phones = (replica: Replica) => replica.getSnapshot().people.map((p) => [p.member === tobi, p.phones.length])
    expect(result.replica.getSnapshot().group?.name).toBe('Lisbon')
    expect(phones(result.replica)).toEqual([[false, 1], [true, 1]])
    expect(phones(ada), 'his bind reached her').toEqual([[false, 1], [true, 1]])
  })

  it('says not-known for a token whose invite has not reached it', async () => {
    const { token, run, join } = await setup()
    expect(await run(join(token))).toEqual({ status: 'waiting', reason: 'not-known', since: expect.any(Number) })
  })

  it('says not-known for a token it holds no invite for, beside one it does', async () => {
    const { synced, run, join } = await setup()
    await synced()
    expect(await run(join(toBase64Url(new Uint8Array(TOKEN_BYTES).fill(7))))).toEqual({ status: 'waiting', reason: 'not-known', since: expect.any(Number) })
  })

  it('refuses a revoked invite as cancelled', async () => {
    const { ada, tobi, token, run, synced, join } = await setup()
    await ada.revokeInvites(tobi)
    await synced()
    expect(await run(join(token))).toEqual({ status: 'refused', reason: 'cancelled' })
  })

  it('is offline with the hub', async () => {
    const { hub, token, run, join } = await setup()
    hub.online = false
    expect(await run(join(token))).toEqual({ status: 'waiting', reason: 'offline', since: expect.any(Number) })
  })

  it('closes on anything but a redeem', async () => {
    const { runtime, hub } = await setup()
    const heard: string[] = []
    let closed = ''
    const link = hub.joins().connect('memory://g', { open: () => undefined, message: (t) => heard.push(t), close: (r) => (closed = r) })
    runtime.advance(5)
    expect(parseChallenge(heard[0] ?? '')).toBeDefined()
    link.send('{"t":"hello"}')
    runtime.advance(5)
    expect(closed).toBe('malformed')
  })
})
