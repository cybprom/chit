import { describe, expect, it } from 'vitest'
import { seqOf } from '../clock.ts'
import { deviceIdOf, fromBase64Url } from '../auth.ts'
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
const idOf = (key: string): string => deviceIdOf(fromBase64Url(key) ?? new Uint8Array())
const revokeDevice = (key: string): Body => ({ type: 'device.revoke', deviceId: idOf(key) })
const revokeInvite = (tokenHash = HASH): Body => ({ type: 'invite.revoke', tokenHash })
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
    expect(me?.phones).toEqual([{ event: adeBind, member: 'ade', device: 'key-ade', invite: null, was: null, removed: null, added: 3 }])
    expect(theo?.phones).toEqual([])
    expect(theo?.invites).toEqual([{ event: inv, member: 'theo', by: 'ade', hash: HASH, revoked: null }])
  })

  it('carries where each phone was bound in causal order, the same on every peer', () => {
    const { ade } = group()
    const theo = new Peer('r-theo')
    sync(ade, theo)
    theo.write('theo', bind('theo', 'key-theo', HASH))
    sync(ade, theo)
    for (const peer of [ade, theo]) {
      const [a, t] = foldPeople(peer.ordered()).map((p) => p.phones[0]?.added ?? 0)
      expect(t).toBeGreaterThan(a ?? Infinity)
    }
    expect(foldPeople(ade.ordered())).toEqual(foldPeople(theo.ordered()))
  })

  it('links a joining phone to the invite it came through, and says what the member was called before its rename', () => {
    const { ade, inv } = group()
    const theo = new Peer('r-theo')
    sync(ade, theo)
    const [joined] = theo.write('theo', bind('theo', 'key-theo', HASH), rename('theo', 'Theo Brandt'))
    sync(ade, theo)
    for (const peer of [ade, theo]) {
      const person = foldPeople(peer.ordered()).find((p) => p.member === 'theo')
      expect(person?.phones).toEqual([{ event: joined, member: 'theo', device: 'key-theo', invite: { event: inv, member: 'theo', by: 'ade', hash: HASH, revoked: null }, was: 'Theo B.', removed: null, added: expect.any(Number) }])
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

describe('removing a phone and revoking an invite (ADR-0022)', () => {
  // Theo joins on two phones through one link.
  const twoPhones = () => {
    const { ade, inv } = group()
    const real = new Peer('r-real')
    const other = new Peer('r-other')
    sync(ade, real)
    sync(ade, other)
    real.write('theo', bind('theo', 'key-real', HASH))
    other.write('theo', bind('theo', 'key-twin', HASH))
    sync(real, other)
    sync(ade, real)
    return { ade, real, other, inv }
  }
  const theoOf = (peer: Peer) => foldPeople(peer.ordered()).find((p) => p.member === 'theo')

  it('marks a phone removed by another phone of its own member, and only that phone', () => {
    const { ade, real } = twoPhones()
    const [revoke] = real.write('theo', revokeDevice('key-twin'))
    sync(ade, real)
    for (const peer of [ade, real]) {
      const phones = theoOf(peer)?.phones
      expect(phones?.map((p) => [p.device, p.removed])).toEqual([
        ['key-twin', revoke],
        ['key-real', null],
      ])
    }
  })

  it('lets a phone remove itself', () => {
    const { real } = twoPhones()
    const [revoke] = real.write('theo', revokeDevice('key-real'))
    expect(theoOf(real)?.phones.find((p) => p.device === 'key-real')?.removed).toBe(revoke)
  })

  // Stored and ignored, never dropped (I11).
  it('ignores a removal by another member, for a key nobody bound, or of the wrong shape', () => {
    const { ade, real } = twoPhones()
    ade.write('ade', revokeDevice('key-twin'))
    ade.write('theo', revokeDevice('key-nobody'))
    ade.write('theo', { type: 'device.revoke', deviceId: idOf('key-twin'), extra: 1 })
    ade.write('theo', { type: 'device.revoke', deviceId: idOf('key-twin').toUpperCase() })
    ade.write('theo', { type: 'device.revoke', deviceId: 'short' })
    sync(ade, real)
    expect(theoOf(ade)?.phones.map((p) => p.removed)).toEqual([null, null])
  })

  it('keeps the first removal, and a removed phone stays removed after a later bind', () => {
    const { ade, real, other } = twoPhones()
    real.write('theo', revokeDevice('key-twin'))
    // Concurrent at equal lamport: the lower replica's comes first.
    const [first] = other.write('theo', revokeDevice('key-twin'))
    other.write('theo', bind('theo', 'key-twin'))
    sync(real, other)
    sync(ade, real)
    const views = [ade, real, other].map((p) => theoOf(p)?.phones.find((x) => x.device === 'key-twin')?.removed)
    expect(views).toEqual([first, first, first])
  })

  it('counts two phones removing each other concurrently as both removed', () => {
    const { real, other } = twoPhones()
    real.write('theo', revokeDevice('key-twin'))
    other.write('theo', revokeDevice('key-real'))
    sync(real, other)
    expect(theoOf(real)?.phones.every((p) => p.removed !== null)).toBe(true)
    expect(foldPeople(other.ordered())).toEqual(foldPeople(real.ordered()))
  })

  it('marks an invite revoked by anyone, with who revoked it first, and the phone it bound keeps its invite', () => {
    const { ade, real, inv } = twoPhones()
    const [first] = ade.write('ade', revokeInvite())
    real.write('theo', revokeInvite())
    sync(ade, real)
    for (const peer of [ade, real]) {
      const theo = theoOf(peer)
      expect(theo?.invites).toEqual([{ event: inv, member: 'theo', by: 'ade', hash: HASH, revoked: { event: first, by: 'ade' } }])
      expect(theo?.phones.map((p) => p.invite?.revoked?.event)).toEqual([first, first])
    }
  })

  it('counts an invite revoke written before the invite reached it, and ignores a malformed one', () => {
    const ade = new Peer('r-ade')
    ade.write('ade', add('ade', 'Ade'), add('theo', 'Theo B.'))
    const [early] = ade.write('ade', revokeInvite(OTHER_HASH))
    ade.write('ade', invite('theo', OTHER_HASH))
    ade.write('ade', invite('theo'), { type: 'invite.revoke', tokenHash: 'short' }, { type: 'invite.revoke', tokenHash: HASH, extra: 1 })
    const invites = theoOf(ade)?.invites
    expect(invites?.map((i) => [i.hash, i.revoked?.event ?? null])).toEqual([
      [OTHER_HASH, early],
      [HASH, null],
    ])
  })

  it('gives the same answer whatever order the records are listed in', () => {
    const { ade, real, other } = twoPhones()
    real.write('theo', revokeDevice('key-twin'))
    other.write('theo', revokeDevice('key-real'), revokeInvite())
    ade.write('ade', revokeInvite())
    sync(real, other)
    sync(ade, real)
    expect(foldPeople(real.ordered().reverse())).toEqual(foldPeople(real.ordered()))
  })
})
