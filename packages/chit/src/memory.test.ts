import { describe, expect, it } from 'vitest'
import { ManualRuntime, MemoryStorage } from './memory.ts'
import type { Record } from './record.ts'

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
