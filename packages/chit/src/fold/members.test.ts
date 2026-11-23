import { describe, expect, it } from 'vitest'
import { seqOf } from '../clock.ts'
import { type Body, forFold, type Record } from '../record.ts'
import { RecordSet } from '../set.ts'
import { foldGroup, foldMembers, type Ordered } from './members.ts'

class Peer {
  readonly set = new RecordSet()

  constructor(readonly replica: string) {}

  write(body: Body): void {
    const deps = this.set.vector()
    const dot = { replica: this.replica, seq: seqOf(deps, this.replica) + 1 }
    const record: Record = { dot, deps, author: 'm', wall: 0, body }
    expect(this.set.ingest(record)).toBe('added')
  }

  ordered(): Ordered[] {
    return this.set.records().map((record) => ({ ...forFold(record), lamport: this.set.lamportOf(record.dot) ?? 0 }))
  }
}

const sync = (a: Peer, b: Peer): void => {
  b.set.merge(a.set)
  a.set.merge(b.set)
}

const add = (memberId: string, name: string): Body => ({ type: 'member.add', memberId, name })
const rename = (memberId: string, name: string): Body => ({ type: 'member.rename', memberId, name })
const meta = (name: string, currency = 'EUR'): Body => ({ type: 'group.meta', name, currency })

describe('members', () => {
  // A person's colour is their place in this list, so the order must never change once
  // someone is in it: the order they were added, not their random id.
  it('lists added members in the order they were added, with their names', () => {
    const p = new Peer('r1')
    p.write(add('theo', 'Theo'))
    p.write(add('maya', 'Maya'))
    p.write(add('anna', 'Anna'))
    expect(foldMembers(p.ordered())).toEqual([
      { id: 'theo', name: 'Theo' },
      { id: 'maya', name: 'Maya' },
      { id: 'anna', name: 'Anna' },
    ])
    expect(foldMembers(p.ordered().reverse())).toEqual(foldMembers(p.ordered()))
  })

  it('orders members added concurrently by lamport, then replica, the same on every peer', () => {
    const a = new Peer('r-a')
    const b = new Peer('r-b')
    a.write(add('ade', 'Ade'))
    sync(a, b)
    b.write(add('abe', 'Abe'))
    a.write(add('zoe', 'Zoe'))
    sync(a, b)
    // Equal lamports: the lower replica first, wherever the records arrived from. By id the
    // order would be abe, ade, zoe.
    const order = [
      { id: 'ade', name: 'Ade' },
      { id: 'zoe', name: 'Zoe' },
      { id: 'abe', name: 'Abe' },
    ]
    expect(foldMembers(a.ordered())).toEqual(order)
    expect(foldMembers(b.ordered())).toEqual(order)
  })

  it('keeps a member in the place of their first add, and a later add or rename does not move them', () => {
    const p = new Peer('r1')
    p.write(add('maya', 'Maya'))
    p.write(add('theo', 'Theo'))
    p.write(add('maya', 'Maya again'))
    p.write(rename('maya', 'M'))
    expect(foldMembers(p.ordered()).map((m) => m.id)).toEqual(['maya', 'theo'])
  })

  it('takes the later rename of a member', () => {
    const p = new Peer('r1')
    p.write(add('maya', 'Maya'))
    p.write(rename('maya', 'Maya O.'))
    p.write(rename('maya', 'M'))
    expect(foldMembers(p.ordered())).toEqual([{ id: 'maya', name: 'M' }])
  })

  it('settles concurrent renames by lamport, then replica, the same on every peer', () => {
    const a = new Peer('r-a')
    const b = new Peer('r-b')
    a.write(add('maya', 'Maya'))
    sync(a, b)
    a.write(rename('maya', 'from a'))
    b.write(rename('maya', 'from b'))
    sync(a, b)
    // Equal lamports: the higher replica id wins, however the records are listed.
    expect(foldMembers(a.ordered())).toEqual([{ id: 'maya', name: 'from b' }])
    expect(foldMembers(a.ordered().reverse())).toEqual(foldMembers(a.ordered()))
    expect(foldMembers(b.ordered())).toEqual(foldMembers(a.ordered()))
  })

  it('lets a rename with a higher lamport win over a concurrent one from a higher replica', () => {
    const a = new Peer('r-a')
    const b = new Peer('r-b')
    a.write(add('maya', 'Maya'))
    sync(a, b)
    a.write(add('theo', 'Theo'))
    a.write(rename('maya', 'from a'))
    b.write(rename('maya', 'from b'))
    sync(a, b)
    expect(foldMembers(a.ordered()).find((m) => m.id === 'maya')?.name).toBe('from a')
  })

  it('ignores a rename whose author had not seen the member added', () => {
    const a = new Peer('r-a')
    const b = new Peer('r-b')
    b.write(rename('maya', 'early'))
    a.write(add('maya', 'Maya'))
    sync(a, b)
    expect(foldMembers(a.ordered())).toEqual([{ id: 'maya', name: 'Maya' }])
  })

  it('stores and ignores malformed member bodies', () => {
    const p = new Peer('r1')
    p.write({ type: 'member.add', memberId: 'maya' })
    p.write({ type: 'member.add', memberId: '', name: 'X' })
    p.write({ type: 'member.add', memberId: 'sam', name: '' })
    p.write({ type: 'member.add', memberId: 'theo', name: 'Theo', extra: 1 })
    p.write(add('ok', 'Ok'))
    p.write({ type: 'member.rename', memberId: 'ok', name: 7 })
    expect(p.set.size).toBe(6)
    expect(foldMembers(p.ordered())).toEqual([{ id: 'ok', name: 'Ok' }])
  })
})

describe('the group', () => {
  it('is null until a group.meta is held', () => {
    const p = new Peer('r1')
    expect(foldGroup(p.ordered())).toBeNull()
    p.write(meta('Lisbon'))
    expect(foldGroup(p.ordered())).toEqual({ name: 'Lisbon', currency: 'EUR' })
  })

  it('takes the last writer of group.meta by lamport, then replica', () => {
    const a = new Peer('r-a')
    const b = new Peer('r-b')
    a.write(meta('Lisbon'))
    sync(a, b)
    a.write(meta('Porto'))
    b.write(meta('Faro'))
    sync(a, b)
    expect(foldGroup(a.ordered())).toEqual({ name: 'Faro', currency: 'EUR' })
    expect(foldGroup(a.ordered().reverse())).toEqual(foldGroup(a.ordered()))
    expect(foldGroup(b.ordered())).toEqual(foldGroup(a.ordered()))
  })

  it('ignores a malformed group.meta', () => {
    const p = new Peer('r1')
    p.write(meta('Lisbon'))
    p.write({ type: 'group.meta', name: 'Bad' })
    p.write({ type: 'group.meta', name: '', currency: 'EUR' })
    p.write({ type: 'group.meta', name: 'Bad', currency: '' })
    p.write({ type: 'group.meta', name: 'Bad', currency: 'EUR', extra: 1 })
    expect(foldGroup(p.ordered())).toEqual({ name: 'Lisbon', currency: 'EUR' })
  })

  it('gives the same answer whatever order the records are listed in', () => {
    const p = new Peer('r1')
    p.write(meta('Lisbon'))
    p.write(add('maya', 'Maya'))
    p.write(meta('Porto'))
    p.write(rename('maya', 'M'))
    const reversed = p.ordered().reverse()
    expect(foldGroup(reversed)).toEqual(foldGroup(p.ordered()))
    expect(foldMembers(reversed)).toEqual(foldMembers(p.ordered()))
  })
})
