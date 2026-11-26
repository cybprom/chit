import { describe, expect, it } from 'vitest'
import { seqOf } from '../clock.ts'
import { type Body, forFold, type Record } from '../record.ts'
import { RecordSet } from '../set.ts'
import type { Ordered } from './members.ts'
import { foldPeople } from './people.ts'

class Peer {
  readonly set = new RecordSet()

  constructor(readonly replica: string) {}

  write(author: string, ...bodies: Body[]): string[] {
    return bodies.map((body) => {
      const deps = this.set.vector()
      const dot = { replica: this.replica, seq: seqOf(deps, this.replica) + 1 }
      const record: Record = { dot, deps, author, wall: 0, body }
      expect(this.set.ingest(record)).toBe('added')
      return `${dot.replica}:${dot.seq}`
    })
  }

  ordered(): Ordered[] {
    return this.set.records().map((record) => ({ ...forFold(record), lamport: this.set.lamportOf(record.dot) ?? 0 }))
  }
}

const sync = (a: Peer, b: Peer): void => {
  b.set.merge(a.set)
  a.set.merge(b.set)
}

const HASH = 'a'.repeat(64)
const OTHER_HASH = 'b'.repeat(64)
const add = (memberId: string, name: string): Body => ({ type: 'member.add', memberId, name })
const rename = (memberId: string, name: string): Body => ({ type: 'member.rename', memberId, name })
const invite = (memberId: string, tokenHash = HASH): Body => ({ type: 'invite.create', memberId, tokenHash })
const bind = (memberId: string, key: string, inviteHash?: string): Body => ({
  type: 'device.bind',
  memberId,
  devicePublicKey: key,
  ...(inviteHash === undefined ? {} : { invite: inviteHash }),
})

// Ade creates the group and adds Theo; Ade invites Theo.
const group = () => {
  const ade = new Peer('r-ade')
  const [, , adeBind] = ade.write('ade', add('ade', 'Ade'), add('theo', 'Theo B.'), bind('ade', 'key-ade'))
  const [inv] = ade.write('ade', invite('theo'))
  return { ade, adeBind: adeBind ?? '', inv: inv ?? '' }
}

describe('people (ADR-0021)', () => {
  it('says who added each member, in member order', () => {
    const { ade } = group()
    const people = foldPeople(ade.ordered())
    expect(people.map((p) => [p.member, p.addedBy])).toEqual([
      ['ade', 'ade'],
      ['theo', 'ade'],
    ])
  })

  it("lists the creator's phone with no invite, and an invite with who wrote it", () => {
    const { ade, adeBind, inv } = group()
    const [me, theo] = foldPeople(ade.ordered())
    expect(me?.phones).toEqual([{ event: adeBind, member: 'ade', device: 'key-ade', invite: null, was: null }])
    expect(theo?.phones).toEqual([])
    expect(theo?.invites).toEqual([{ event: inv, member: 'theo', by: 'ade' }])
  })

  it('links a joining phone to the invite it came through, and says what the member was called before its rename', () => {
    const { ade, inv } = group()
    const theo = new Peer('r-theo')
    sync(ade, theo)
    const [joined] = theo.write('theo', bind('theo', 'key-theo', HASH), rename('theo', 'Theo Brandt'))
    sync(ade, theo)
    for (const peer of [ade, theo]) {
      const person = foldPeople(peer.ordered()).find((p) => p.member === 'theo')
      expect(person?.phones).toEqual([{ event: joined, member: 'theo', device: 'key-theo', invite: { event: inv, member: 'theo', by: 'ade' }, was: 'Theo B.' }])
    }
  })

  it('has no "was" when the joining phone keeps the name, or writes something else next', () => {
    const { ade } = group()
    const same = new Peer('r-same')
    sync(ade, same)
    same.write('theo', bind('theo', 'key-same', HASH), rename('theo', 'Theo B.'))
    expect(foldPeople(same.ordered()).find((p) => p.member === 'theo')?.phones[0]?.was).toBeNull()
    const other = new Peer('r-other')
    sync(ade, other)
    other.write('theo', bind('theo', 'key-other', HASH), add('sam', 'Sam'), rename('theo', 'Theo Brandt'))
    expect(foldPeople(other.ordered()).find((p) => p.member === 'theo')?.phones[0]?.was).toBeNull()
  })

  it('binds two phones through one link to the same member, in causal order (double redemption)', () => {
    const { ade } = group()
    const one = new Peer('r-one')
    const two = new Peer('r-two')
    sync(ade, one)
    sync(ade, two)
    two.write('theo', bind('theo', 'key-two', HASH))
    one.write('theo', bind('theo', 'key-one', HASH))
    sync(one, two)
    sync(ade, two)
    sync(ade, one)
    const views = [ade, one, two].map((p) => foldPeople(p.ordered()))
    expect(views[1]).toEqual(views[0])
    expect(views[2]).toEqual(views[0])
    expect(views[0]?.map((p) => p.member)).toEqual(['ade', 'theo'])
    // Concurrent, equal lamport: by replica.
    expect(views[0]?.find((p) => p.member === 'theo')?.phones.map((p) => p.device)).toEqual(['key-one', 'key-two'])
  })

  it('lists one key once, at its first bind', () => {
    const { ade } = group()
    const theo = new Peer('r-theo')
    sync(ade, theo)
    const [first] = theo.write('theo', bind('theo', 'key-theo', HASH))
    theo.write('theo', bind('theo', 'key-theo'))
    expect(foldPeople(theo.ordered()).find((p) => p.member === 'theo')?.phones.map((p) => p.event)).toEqual([first])
  })

  it('names no invite for a hash nobody wrote, or one written for someone else', () => {
    const { ade } = group()
    ade.write('ade', add('sam', 'Sam'), invite('sam', OTHER_HASH))
    const theo = new Peer('r-theo')
    sync(ade, theo)
    theo.write('theo', bind('theo', 'key-a', 'c'.repeat(64)))
    theo.write('theo', bind('theo', 'key-b', OTHER_HASH))
    const phones = foldPeople(theo.ordered()).find((p) => p.member === 'theo')?.phones
    expect(phones?.map((p) => p.invite)).toEqual([null, null])
  })

  // Stored and ignored, never dropped (I11).
  it('ignores a bind by someone else, for a member nobody added, or of the wrong shape; and a malformed invite', () => {
    const { ade } = group()
    ade.write('ade', bind('theo', 'key-forged'))
    ade.write('ghost', bind('ghost', 'key-ghost'))
    ade.write('ade', { type: 'device.bind', memberId: 'ade', devicePublicKey: 'k2', extra: 1 })
    ade.write('ade', { type: 'device.bind', memberId: 'ade', devicePublicKey: 'k3', invite: 'not-a-hash' })
    ade.write('ade', { type: 'device.bind', memberId: 'ade', devicePublicKey: '' })
    ade.write('ade', { type: 'invite.create', memberId: 'theo', tokenHash: 'short' })
    ade.write('ade', { type: 'invite.create', memberId: 'theo', tokenHash: OTHER_HASH, hint: 'x' })
    ade.write('ade', { type: 'invite.create', memberId: 'nobody', tokenHash: HASH })
    const people = foldPeople(ade.ordered())
    expect(people.map((p) => p.member)).toEqual(['ade', 'theo'])
    expect(people.flatMap((p) => p.phones.map((x) => x.device))).toEqual(['key-ade'])
    expect(people.find((p) => p.member === 'theo')?.invites).toHaveLength(1)
  })

  it('gives the same answer whatever order the records are listed in', () => {
    const { ade } = group()
    const theo = new Peer('r-theo')
    sync(ade, theo)
    theo.write('theo', bind('theo', 'key-theo', HASH), rename('theo', 'Theo Brandt'))
    ade.write('ade', invite('theo', OTHER_HASH))
    sync(ade, theo)
    expect(foldPeople(theo.ordered().reverse())).toEqual(foldPeople(theo.ordered()))
  })
})
