import { describe, expect, it } from 'vitest'
import type { GroupId, StorageAdapter } from './adapters.ts'
import { storageContract } from './contract.ts'
import { MemoryStorage } from './memory.ts'
import type { Record } from './record.ts'

describe('storage contract: MemoryStorage', () => {
  for (const c of storageContract({ open: async () => new MemoryStorage(), reopen: async (s) => s, unstorable: BigInt(1) })) it(c.name, c.run)
})

type Flaw = 'sorts' | 'overwrites' | 'duplicates' | 'partial' | 'shares' | 'forgets' | 'empty-group' | 'unsorted-groups' | 'meta-first-wins'

// A store with one deliberate flaw, to show the contract catches it.
class Flawed implements StorageAdapter {
  readonly logs = new Map<GroupId, Record[]>()
  readonly meta = new Map<string, string>()
  constructor(readonly flaw: Flaw) {}
  async groups(): Promise<GroupId[]> {
    const names = [...this.logs.keys()]
    return this.flaw === 'unsorted-groups' ? names : names.sort()
  }
  async *load(group: GroupId): AsyncIterable<Record[]> {
    const log = this.logs.get(group) ?? []
    const out = this.flaw === 'shares' ? log : log.map((r) => JSON.parse(JSON.stringify(r)))
    if (this.flaw === 'sorts') out.sort((a, b) => a.dot.replica.localeCompare(b.dot.replica) || a.dot.seq - b.dot.seq)
    if (out.length > 0) yield out
  }
  async append(group: GroupId, records: Record[]): Promise<void> {
    if (records.length === 0 && this.flaw !== 'empty-group') return
    const log = this.logs.get(group) ?? []
    this.logs.set(group, log)
    const copies = this.flaw === 'partial' ? null : records.map((r) => JSON.parse(JSON.stringify(r)))
    records.forEach((record, i) => {
      const copy = copies?.[i] ?? JSON.parse(JSON.stringify(record))
      const at = log.findIndex((r) => r.dot.replica === record.dot.replica && r.dot.seq === record.dot.seq)
      if (at >= 0 && this.flaw === 'overwrites') log[at] = copy
      else if (at < 0 || this.flaw === 'duplicates') log.push(this.flaw === 'shares' ? record : copy)
    })
  }
  async getMeta(key: string): Promise<string | undefined> {
    return this.meta.get(key)
  }
  async setMeta(key: string, value: string): Promise<void> {
    if (this.flaw === 'meta-first-wins' && this.meta.has(key)) return
    this.meta.set(key, value)
  }
}

const caught: { [F in Flaw]: string } = {
  sorts: 'loads in append order, batch by batch and within a batch (ADR-0010)',
  overwrites: 'keeps a held dot in its first position with its first content (I1)',
  duplicates: 'is idempotent: the same batch twice changes nothing',
  partial: 'appends nothing from a batch that fails, and keeps working (atomic)',
  shares: 'stores copies: neither the caller nor a reader can change what is stored (I1)',
  forgets: 'keeps everything an append or setMeta resolved across a reopen (I15)',
  'empty-group': 'treats an empty batch as nothing',
  'unsorted-groups': 'keeps groups apart and lists each once, in text order',
  'meta-first-wins': 'holds meta, last write wins per key',
}

describe('the storage contract fails a store with a flaw', () => {
  for (const flaw of Object.keys(caught) as Flaw[]) {
    it(flaw, async () => {
      const cases = storageContract({
        open: async () => new Flawed(flaw),
        reopen: async (s) => (flaw === 'forgets' ? new Flawed(flaw) : s),
        unstorable: BigInt(1),
      })
      const failed: string[] = []
      for (const c of cases) await c.run().catch(() => failed.push(c.name))
      expect(failed).toContain(caught[flaw])
    })
  }
})
