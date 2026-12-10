import { describe, expect, it } from 'vitest'
import { type Dot, seqOf } from '../clock.ts'
import { splitEqually } from '../money.ts'
import type { Body, Record } from '../record.ts'
import { RecordSet } from '../set.ts'
import { draftAdd, draftEdit } from './expenses.ts'
import { fold, type View } from './index.ts'
import {
  afterOf,
  barrierOf,
  remainderOf,
  draftAnswerReopen,
  draftClaim,
  draftConfirm,
  draftDecideDuplicate,
  draftNotYet,
  draftRecord,
  draftRequestReopen,
  draftWithdrawReopen,
  draftRetract,
  type DuplicateView,
  PaymentError,
  type PaymentErrorReason,
  type PaymentView,
} from './payments.ts'

const HOUR = 3_600_000
const ALL = ['maya', 'sam', 'theo']

// A device: writes with deps = everything it holds, under its member, by its own clock.
class Peer {
  readonly set = new RecordSet()

  constructor(
    readonly replica: string,
    readonly member: string,
    private readonly skew = 0,
  ) {}

  write(body: Body): Dot {
    const deps = this.set.vector()
    const dot = { replica: this.replica, seq: seqOf(deps, this.replica) + 1 }
    const record: Record = { dot, deps, author: this.member, wall: this.skew + dot.seq, body }
    expect(this.set.ingest(record)).toBe('added')
    return dot
  }

  // Writes what a draft returns; a draft that throws writes nothing.
  draft(make: (records: ReturnType<RecordSet['records']>) => Body): Dot {
    return this.write(make(this.set.records()))
  }

  from(other: Peer): void {
    this.set.merge(other.set)
  }

  view(): View {
    return fold(this.set)
  }

  payment(id: string): PaymentView {
    const found = this.view().payments.find((p) => p.id === id)
    if (found === undefined) throw new Error(`no payment ${id}`)
    return found
  }

  inside(id: string): string[] | undefined {
    return barrierOf(
      this.set.records(),
      this.view().expenses.flatMap((e) => e.history.map((event) => event.id)),
      id,
    )
  }

  after(id: string): string[] | undefined {
    return afterOf(this.set.records(), this.view().expenses, id)
  }

  remainder(id: string): number | undefined {
    return remainderOf(this.set.records(), this.view(), id)
  }

  wall(dot: Dot): number {
    return this.set.get(dot)?.wall ?? Number.NaN
  }
}

const sync = (...peers: Peer[]): void => {
  for (const a of peers) for (const b of peers) if (a !== b) a.from(b)
}

const key = (dot: Dot): string => `${dot.replica}:${dot.seq}`

// Maya paid 90.00 for dinner, split three ways: Sam and Theo owe her 30.00 each.
function lisbon(): { maya: Peer; sam: Peer; theo: Peer; dinner: Dot } {
  const maya = new Peer('r-maya', 'maya')
  const sam = new Peer('r-sam', 'sam', -14 * HOUR)
  const theo = new Peer('r-theo', 'theo', 5 * HOUR)
  maya.write({ type: 'group.meta', name: 'Lisbon', currency: 'EUR' })
  for (const m of ALL) maya.write({ type: 'member.add', memberId: m, name: m })
  const dinner = maya.write(
    draftAdd('dinner', { money: { amountMinor: 9000, currency: 'EUR', payers: [{ member: 'maya', amountMinor: 9000 }], split: splitEqually(9000, ALL) }, words: { description: 'Dinner', date: '2026-11-16' } }),
  )
  sync(maya, sam, theo)
  return { maya, sam, theo, dinner }
}

const claim = (paymentId: string, from: string, to: string, amountMinor: number, note = ''): Body => ({ type: 'payment.claim', paymentId, from, to, amountMinor, note })
const confirm = (paymentId: string): Body => ({ type: 'payment.confirm', paymentId })
const retract = (paymentId: string): Body => ({ type: 'payment.retract', paymentId })
const notYet = (paymentId: string): Body => ({ type: 'payment.notyet', paymentId })
const request = (paymentId: string, requestId: string, note = ''): Body => ({ type: 'reopen.request', paymentId, requestId, note })
const answer = (requestId: string, accept: boolean): Body => ({ type: 'reopen.answer', requestId, accept })
const withdraw = (requestId: string): Body => ({ type: 'reopen.withdraw', requestId })
const received = (paymentId: string, from: string, to: string, amountMinor: number, note = ''): Body => ({ type: 'payment.record', paymentId, from, to, amountMinor, note })
const decide = (claimId: string, recordId: string, same: boolean): Body => ({ type: 'payment.duplicate', claim: claimId, record: recordId, same })

const netOf = (view: View, member: string): number | undefined => view.balances.net.find((b) => b.member === member)?.amountMinor
const nets = (view: View): number[] => ALL.map((m) => netOf(view, m) ?? Number.NaN)

const refused = (reason: PaymentErrorReason, write: () => unknown): void => {
  expect(write).toThrow(expect.objectContaining({ name: 'PaymentError', reason }))
}

describe('the reversal rule, case by case (DESIGN §4, ADR-0004)', () => {
  it('a claim alone moves nothing: it would move the balance in its author’s favour', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    expect(sam.payment('p1')).toMatchObject({ from: 'sam', to: 'maya', amountMinor: 3000, status: 'in-flight' })
    expect(nets(sam.view())).toEqual([6000, -3000, -3000])
    maya.from(sam)
    expect(maya.payment('p1').status).toBe('in-flight')
  })

  it('the payee confirms alone, at once: it moves the balance against them', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    expect(maya.payment('p1').status).toBe('confirmed')
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
  })

  it('a confirm by the payer, or by anyone but the payee, is stored and ignored', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sam.write(confirm('p1'))
    theo.from(sam)
    theo.write(confirm('p1'))
    sync(maya, sam, theo)
    expect(maya.set.size).toBe(sam.set.size)
    expect(maya.payment('p1').status).toBe('in-flight')
    expect(maya.payment('p1').history.map((e) => e.kind)).toEqual(['claimed'])
    expect(nets(maya.view())).toEqual([6000, -3000, -3000])
  })

  it('a confirm whose author had not seen the claim is ignored', () => {
    const { maya, sam } = lisbon()
    maya.write(confirm('p1'))
    sam.from(maya)
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    expect(maya.payment('p1').status).toBe('in-flight')
  })

  it('a claim is valid only from the payer it names, between two people, for a whole positive amount', () => {
    const { theo } = lisbon()
    theo.write(claim('p1', 'sam', 'maya', 3000))
    theo.write(claim('p2', 'theo', 'theo', 3000))
    theo.write(claim('p3', 'theo', 'maya', 0))
    theo.write(claim('p4', 'theo', 'maya', 12.5))
    theo.write({ ...claim('p5', 'theo', 'maya', 3000), currency: 'EUR' })
    theo.write({ type: 'payment.claim', paymentId: 'p6', from: 'theo', to: 'maya', amountMinor: 3000 })
    expect(theo.view().payments).toEqual([])
  })

  it('the payer retracts an unconfirmed claim alone: it is void', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sam.write(retract('p1'))
    maya.from(sam)
    expect(maya.payment('p1').status).toBe('void')
    expect(maya.payment('p1').history.map((e) => e.kind)).toEqual(['claimed', 'retracted'])
    expect(nets(maya.view())).toEqual([6000, -3000, -3000])
    expect(maya.view().balances.inFlight).toEqual([])
  })

  it('a retract by the payee or by anyone else is ignored', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sync(maya, sam, theo)
    maya.write(retract('p1'))
    theo.write(retract('p1'))
    sync(maya, sam, theo)
    expect(maya.payment('p1').status).toBe('in-flight')
  })

  it('a retract written after seeing the confirm is ignored: undoing an agreement takes both', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    sam.from(maya)
    sam.write(retract('p1'))
    maya.from(sam)
    expect(maya.payment('p1').status).toBe('confirmed')
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
  })

  it('a retract concurrent with the confirm is valid: the payment is void and the history shows both, unseen by each other', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    const confirmed = maya.write(confirm('p1'))
    const retracted = sam.write(retract('p1'))
    sync(maya, sam)
    for (const peer of [maya, sam]) {
      const p = peer.payment('p1')
      expect(p.status).toBe('void')
      expect(p.history.map((e) => [e.kind, e.unseen])).toEqual([
        ['claimed', []],
        ['confirmed', [key(retracted)]],
        ['retracted', [key(confirmed)]],
      ])
      expect(nets(peer.view())).toEqual([6000, -3000, -3000])
    }
  })

  it('a reopen request alone changes nothing: the payment stays confirmed until the other side answers', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    sam.from(maya)
    sam.write(request('p1', 'q1', 'Paid the wrong Maya'))
    maya.from(sam)
    const p = maya.payment('p1')
    expect(p.status).toBe('confirmed')
    expect(p.reopen).toEqual([{ id: 'q1', by: 'sam', note: 'Paid the wrong Maya', answer: 'pending' }])
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
  })

  it('either party may ask; the other party’s acceptance voids the payment', () => {
    for (const [asker, answerer] of [
      ['sam', 'maya'],
      ['maya', 'sam'],
    ] as const) {
      const peers = lisbon()
      const { maya, sam } = peers
      sam.write(claim('p1', 'sam', 'maya', 3000))
      maya.from(sam)
      maya.write(confirm('p1'))
      sam.from(maya)
      peers[asker].write(request('p1', 'q1'))
      peers[answerer].from(peers[asker])
      peers[answerer].write(answer('q1', true))
      sync(maya, sam)
      expect(maya.payment('p1').status).toBe('void')
      expect(maya.payment('p1').reopen[0]?.answer).toBe('accepted')
      expect(maya.payment('p1').history.map((e) => e.kind)).toEqual(['claimed', 'confirmed', 'reopen-requested', 'reopen-accepted'])
      expect(nets(maya.view())).toEqual([6000, -3000, -3000])
    }
  })

  it('a request by someone not party to the payment, or before it was confirmed, is ignored', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sam.write(request('p1', 'early'))
    sync(maya, sam, theo)
    maya.write(confirm('p1'))
    sync(maya, sam, theo)
    theo.write(request('p1', 'stranger'))
    sync(maya, sam, theo)
    maya.write(answer('early', true))
    maya.write(answer('stranger', true))
    expect(maya.payment('p1').status).toBe('confirmed')
    expect(maya.payment('p1').reopen).toEqual([])
  })

  it('an answer by the asker, by a stranger, or unseen by its request, is ignored', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    maya.write(answer('q1', true))
    sync(maya, sam, theo)
    sam.write(request('p1', 'q1'))
    sam.write(answer('q1', true))
    theo.from(sam)
    theo.write(answer('q1', true))
    sync(maya, sam, theo)
    expect(maya.payment('p1').status).toBe('confirmed')
    expect(maya.payment('p1').reopen[0]?.answer).toBe('pending')
  })

  it('a declined request leaves the payment confirmed; a later acceptance that had seen the refusal reopens it', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    sam.from(maya)
    sam.write(request('p1', 'q1'))
    maya.from(sam)
    maya.write(answer('q1', false))
    expect(maya.payment('p1').status).toBe('confirmed')
    expect(maya.payment('p1').reopen[0]?.answer).toBe('declined')
    maya.write(answer('q1', true))
    expect(maya.payment('p1').status).toBe('void')
  })

  it('concurrent yes and no to one request leave the barrier standing', () => {
    const { maya, sam } = lisbon()
    const phone = new Peer('r-maya-phone', 'maya')
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    sam.from(maya)
    sam.write(request('p1', 'q1'))
    sync(maya, sam, phone)
    maya.write(answer('q1', true))
    phone.write(answer('q1', false))
    sync(maya, sam, phone)
    expect(maya.payment('p1').status).toBe('confirmed')
    expect(maya.payment('p1').reopen[0]?.answer).toBe('declined')
  })

  it('a request reusing a request id already taken, even on another payment, is ignored', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sam.write(claim('p2', 'sam', 'maya', 1000))
    maya.from(sam)
    maya.write(confirm('p1'))
    maya.write(confirm('p2'))
    sam.from(maya)
    sam.write(request('p1', 'q1'))
    maya.from(sam)
    maya.write(request('p2', 'q1'))
    maya.write(answer('q1', true))
    expect(maya.payment('p1').status).toBe('void')
    expect(maya.payment('p2')).toMatchObject({ status: 'confirmed', reopen: [] })
  })

  it('a second claim under a taken payment id is ignored, whoever wrote it', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    theo.write(claim('p1', 'theo', 'maya', 100))
    sync(maya, sam, theo)
    // Both had seen the same five records; the lower dot comes first.
    expect(maya.view().payments).toHaveLength(1)
    expect(maya.payment('p1')).toMatchObject({ from: 'sam', amountMinor: 3000 })
  })
})

describe('taking a reopen request back (ADR-0004, 2026-12-10)', () => {
  // Sam paid Maya 30.00, she confirmed, and Sam asked to reopen it: everyone has seen it all.
  const asked = () => {
    const peers = lisbon()
    const { maya, sam, theo } = peers
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    sam.from(maya)
    sam.write(request('p1', 'q1', 'Wrong account'))
    sync(maya, sam, theo)
    return peers
  }

  it('the asker takes it back: the payment stays confirmed, an answer written after seeing it counts for nothing, and they may ask again', () => {
    const { maya, sam } = asked()
    sam.write(withdraw('q1'))
    maya.from(sam)
    expect(maya.payment('p1')).toMatchObject({ status: 'confirmed', reopen: [{ id: 'q1', by: 'sam', note: 'Wrong account', answer: 'withdrawn' }] })
    maya.write(answer('q1', true))
    sam.from(maya)
    for (const peer of [maya, sam]) {
      expect(peer.payment('p1').status).toBe('confirmed')
      expect(peer.payment('p1').reopen[0]?.answer).toBe('withdrawn')
      expect(peer.payment('p1').history.map((e) => e.kind)).toEqual(['claimed', 'confirmed', 'reopen-requested', 'reopen-withdrawn'])
    }
    sam.draft((r) => draftRequestReopen(r, 'sam', 'p1', 'q2', ''))
    expect(sam.payment('p1').reopen.map((q) => q.answer)).toEqual(['withdrawn', 'pending'])
  })

  it('a withdraw concurrent with an accept wins: nothing moves, as with a retract and a confirm', () => {
    const { maya, sam, theo } = asked()
    sam.write(withdraw('q1'))
    maya.write(answer('q1', true))
    sync(maya, sam, theo)
    for (const peer of [maya, sam, theo]) {
      expect(peer.payment('p1').status).toBe('confirmed')
      expect(peer.payment('p1').reopen[0]?.answer).toBe('withdrawn')
      expect(nets(peer.view())).toEqual([3000, 0, -3000])
    }
    expect(maya.payment('p1').history.find((e) => e.kind === 'reopen-withdrawn')?.unseen).toHaveLength(1)
  })

  it('a withdraw written after seeing an accept counts for nothing: the payment stays void', () => {
    const { maya, sam } = asked()
    maya.write(answer('q1', true))
    sam.from(maya)
    sam.write(withdraw('q1'))
    maya.from(sam)
    expect(maya.payment('p1').status).toBe('void')
    expect(maya.payment('p1').reopen[0]?.answer).toBe('accepted')
    expect(maya.payment('p1').history.map((e) => e.kind)).not.toContain('reopen-withdrawn')
  })

  it('after a decline the asker may still take it back, and a later acceptance that had seen that counts for nothing', () => {
    const { maya, sam } = asked()
    maya.write(answer('q1', false))
    sam.from(maya)
    sam.write(withdraw('q1'))
    maya.from(sam)
    maya.write(answer('q1', true))
    expect(maya.payment('p1').status).toBe('confirmed')
    expect(maya.payment('p1').reopen[0]?.answer).toBe('withdrawn')
  })

  it('a withdraw by anyone but the asker, or unseen by its request, is ignored', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    maya.write(withdraw('q1'))
    sam.from(maya)
    // The asker's own withdraw, written before the request it names.
    sam.write(withdraw('q1'))
    sam.write(request('p1', 'q1'))
    sync(maya, sam, theo)
    maya.write(withdraw('q1'))
    theo.write(withdraw('q1'))
    sync(maya, sam, theo)
    expect(maya.payment('p1').reopen[0]?.answer).toBe('pending')
    maya.write(answer('q1', true))
    expect(maya.payment('p1').status).toBe('void')
  })

  it('the draft: only the asker, only while it waits for an answer', () => {
    const { maya, sam, theo } = asked()
    refused('unknown-request', () => draftWithdrawReopen(sam.set.records(), 'sam', 'nope'))
    refused('not-yours', () => draftWithdrawReopen(maya.set.records(), 'maya', 'q1'))
    refused('not-yours', () => draftWithdrawReopen(theo.set.records(), 'theo', 'q1'))
    sam.draft((r) => draftWithdrawReopen(r, 'sam', 'q1'))
    refused('answered', () => draftWithdrawReopen(sam.set.records(), 'sam', 'q1'))
    maya.from(sam)
    refused('withdrawn', () => draftAnswerReopen(maya.set.records(), 'maya', 'q1', true))
  })
})

describe('balances: confirmed payments count, claims in flight are shown apart (ADR-0004)', () => {
  it('in flight: listed per pair, moving no balance; confirmed: moves the balance and leaves the list', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 1000))
    sam.write(claim('p2', 'sam', 'maya', 2000))
    theo.write(claim('p3', 'theo', 'maya', 500))
    sync(maya, sam, theo)
    expect(maya.view().balances.inFlight).toEqual([
      { from: 'sam', to: 'maya', amountMinor: 3000 },
      { from: 'theo', to: 'maya', amountMinor: 500 },
    ])
    maya.write(confirm('p2'))
    const { balances } = maya.view()
    expect(balances.inFlight).toEqual([
      { from: 'sam', to: 'maya', amountMinor: 1000 },
      { from: 'theo', to: 'maya', amountMinor: 500 },
    ])
    expect(nets(maya.view())).toEqual([4000, -1000, -3000])
    expect(balances.pairwise).toEqual([
      { from: 'sam', to: 'maya', amountMinor: 1000 },
      { from: 'theo', to: 'maya', amountMinor: 3000 },
    ])
  })

  it('a confirmed payment larger than the debt turns it round', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 5000))
    maya.from(sam)
    maya.write(confirm('p1'))
    expect(maya.view().balances.pairwise).toContainEqual({ from: 'maya', to: 'sam', amountMinor: 2000 })
    expect(netOf(maya.view(), 'sam')).toBe(2000)
  })

  it('a payment naming someone not (yet) a member counts for nothing and says why', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'nkem', 3000))
    expect(sam.payment('p1').uncounted).toBe('unknown-member')
    expect(sam.view().balances.inFlight).toEqual([])
    sam.write({ type: 'member.add', memberId: 'nkem', name: 'Nkem' })
    expect(sam.payment('p1').uncounted).toBeUndefined()
    maya.from(sam)
    expect(maya.view().balances.inFlight).toEqual([{ from: 'sam', to: 'nkem', amountMinor: 3000 }])
  })

  it('a late expense changes the residual, never the payment', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(confirm('p1'))
    maya.write(draftEdit(maya.set.records(), 'dinner', { money: { amountMinor: 12000, currency: 'EUR', payers: [{ member: 'maya', amountMinor: 12000 }], split: splitEqually(12000, ALL) }, words: { description: 'Dinner', date: '2026-11-16' } }))
    expect(maya.payment('p1')).toMatchObject({ amountMinor: 3000, status: 'confirmed' })
    expect(netOf(maya.view(), 'sam')).toBe(-1000)
  })
})

describe('the barrier: inside iff in the claim’s causal past, whatever the clocks say (ADR-0004)', () => {
  it('an expense older by its author’s clock but unseen by the payer lands after; one the payer had seen is inside', () => {
    const { maya, sam, theo, dinner } = lisbon()
    // Sam is offline, his clock 19 hours behind Theo's.
    const taxi = sam.write(
      draftAdd('taxi', { money: { amountMinor: 3000, currency: 'EUR', payers: [{ member: 'sam', amountMinor: 3000 }], split: splitEqually(3000, ALL) }, words: { description: 'Taxi', date: '2026-11-16' } }),
    )
    const claimed = theo.write(claim('p1', 'theo', 'maya', 3000))
    maya.from(theo)
    maya.write(confirm('p1'))
    sync(maya, sam, theo)
    expect(maya.wall(taxi)).toBeLessThan(maya.wall(claimed) - 18 * HOUR)
    expect(maya.inside('p1')).toEqual([key(dinner)])
  })

  it('works on versions: an edit to an inside expense made after the claim is not inside', () => {
    const { maya, sam, dinner } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    const edit = maya.write(draftEdit(maya.set.records(), 'dinner', { money: { amountMinor: 9900, currency: 'EUR', payers: [{ member: 'maya', amountMinor: 9900 }], split: splitEqually(9900, ALL) }, words: { description: 'Dinner', date: '2026-11-16' } }))
    sync(maya, sam)
    maya.write(confirm('p1'))
    expect(maya.inside('p1')).toEqual([key(dinner)])
    expect(maya.inside('p1')).not.toContain(key(edit))
  })

  it('after: the versions written having seen it settled; one written without seeing it is a late arrival, in neither', () => {
    const { maya, sam, theo, dinner } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    expect(maya.after('p1')).toEqual([])
    // Theo, offline, adds a taxi; Maya confirms without seeing it.
    const taxi = theo.write(
      draftAdd('taxi', { money: { amountMinor: 3000, currency: 'EUR', payers: [{ member: 'theo', amountMinor: 3000 }], split: splitEqually(3000, ALL) }, words: { description: 'Taxi', date: '2026-11-15' } }),
    )
    maya.write(confirm('p1'))
    const lunch = maya.write(
      draftAdd('lunch', { money: { amountMinor: 1500, currency: 'EUR', payers: [{ member: 'maya', amountMinor: 1500 }], split: splitEqually(1500, ALL) }, words: { description: 'Lunch', date: '2026-11-17' } }),
    )
    sync(maya, sam, theo)
    for (const peer of [maya, sam, theo]) {
      expect(peer.inside('p1')).toEqual([key(dinner)])
      expect(peer.after('p1')).toEqual([key(lunch)])
    }
    expect(maya.inside('p1')).not.toContain(key(taxi))
    expect(maya.after('p1')).not.toContain(key(taxi))
  })

  it('after a record: the record itself is the settling event', () => {
    const { maya } = lisbon()
    maya.write(received('r1', 'sam', 'maya', 3000))
    const lunch = maya.write(
      draftAdd('lunch', { money: { amountMinor: 1500, currency: 'EUR', payers: [{ member: 'maya', amountMinor: 1500 }], split: splitEqually(1500, ALL) }, words: { description: 'Lunch', date: '2026-11-17' } }),
    )
    expect(maya.after('r1')).toEqual([key(lunch)])
    expect(maya.after('nope')).toBeUndefined()
  })

  it('answers for any event asked about: a phone bound before the claim is inside, one bound without seeing it is not', () => {
    const { maya, sam, theo } = lisbon()
    const bind = (key: string): Body => ({ type: 'device.bind', memberId: 'theo', devicePublicKey: key })
    const early = theo.write(bind('key-early'))
    sync(maya, sam, theo)
    const late = theo.write(bind('key-late'))
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sync(maya, sam, theo)
    expect(barrierOf(maya.set.records(), [key(early), key(late)], 'p1')).toEqual([key(early)])
  })

  it('is the same on every peer, and is not part of the view', () => {
    const { maya, sam, theo, dinner } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    theo.write(claim('p2', 'theo', 'maya', 3000))
    sync(maya, sam, theo)
    for (const peer of [maya, sam, theo]) expect([peer.inside('p1'), peer.inside('p2')]).toEqual([[key(dinner)], [key(dinner)]])
    expect(maya.inside('nope')).toBeUndefined()
    expect(JSON.stringify(maya.view())).not.toContain('inside')
    expect(JSON.stringify(sam.view())).toBe(JSON.stringify(theo.view()))
    expect(JSON.stringify(sam.view())).toBe(JSON.stringify(maya.view()))
  })
})

describe('drafts refuse what the fold would ignore, writing nothing (ADR-0004)', () => {
  const confirmedP1 = () => {
    const peers = lisbon()
    peers.sam.write(claim('p1', 'sam', 'maya', 3000))
    peers.maya.from(peers.sam)
    peers.maya.write(confirm('p1'))
    peers.sam.from(peers.maya)
    peers.theo.from(peers.maya)
    return peers
  }

  it('a claim: two different people, a whole positive amount', () => {
    expect(draftClaim('p1', 'sam', 'maya', 3000, '')).toEqual(claim('p1', 'sam', 'maya', 3000))
    refused('values', () => draftClaim('p1', 'sam', 'sam', 3000, ''))
    refused('values', () => draftClaim('p1', 'sam', 'maya', 0, ''))
    refused('values', () => draftClaim('p1', 'sam', 'maya', 1.5, ''))
  })

  it('confirm: only the payee, only while in flight', () => {
    const { maya, sam, theo } = lisbon()
    refused('unknown-payment', () => draftConfirm(maya.set.records(), 'maya', 'p1'))
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sync(maya, sam, theo)
    refused('not-yours', () => draftConfirm(sam.set.records(), 'sam', 'p1'))
    refused('not-yours', () => draftConfirm(theo.set.records(), 'theo', 'p1'))
    maya.draft((r) => draftConfirm(r, 'maya', 'p1'))
    refused('confirmed', () => draftConfirm(maya.set.records(), 'maya', 'p1'))
  })

  it('retract: only the payer, only while in flight', () => {
    const { maya, sam } = confirmedP1()
    refused('not-yours', () => draftRetract(maya.set.records(), 'maya', 'p1'))
    refused('confirmed', () => draftRetract(sam.set.records(), 'sam', 'p1'))
    sam.write(claim('p2', 'sam', 'maya', 100))
    sam.draft((r) => draftRetract(r, 'sam', 'p2'))
    refused('void', () => draftRetract(sam.set.records(), 'sam', 'p2'))
    refused('void', () => draftConfirm(sam.set.records(), 'maya', 'p2'))
  })

  it('reopen request: either party, only once confirmed, one open request at a time', () => {
    const { maya, sam, theo } = confirmedP1()
    refused('not-yours', () => draftRequestReopen(theo.set.records(), 'theo', 'p1', 'q1', ''))
    sam.write(claim('p2', 'sam', 'maya', 100))
    refused('not-confirmed', () => draftRequestReopen(sam.set.records(), 'sam', 'p2', 'q2', ''))
    sam.draft((r) => draftRequestReopen(r, 'sam', 'p1', 'q1', 'wrong amount'))
    refused('pending', () => draftRequestReopen(sam.set.records(), 'sam', 'p1', 'q3', ''))
    maya.from(sam)
    refused('pending', () => draftRequestReopen(maya.set.records(), 'maya', 'p1', 'q3', ''))
  })

  it('reopen answer: only the other party, not the same answer twice, nothing after the payment is void', () => {
    const { maya, sam, theo } = confirmedP1()
    sam.draft((r) => draftRequestReopen(r, 'sam', 'p1', 'q1', ''))
    sync(maya, sam, theo)
    refused('unknown-request', () => draftAnswerReopen(maya.set.records(), 'maya', 'nope', true))
    refused('not-yours', () => draftAnswerReopen(sam.set.records(), 'sam', 'q1', true))
    refused('not-yours', () => draftAnswerReopen(theo.set.records(), 'theo', 'q1', true))
    maya.draft((r) => draftAnswerReopen(r, 'maya', 'q1', false))
    refused('answered', () => draftAnswerReopen(maya.set.records(), 'maya', 'q1', false))
    maya.draft((r) => draftAnswerReopen(r, 'maya', 'q1', true))
    refused('void', () => draftAnswerReopen(maya.set.records(), 'maya', 'q1', true))
    refused('void', () => draftRequestReopen(maya.set.records(), 'maya', 'p1', 'q2', ''))
  })

  it('throws a PaymentError', () => {
    expect(() => draftClaim('p1', 'sam', 'sam', 1, '')).toThrow(PaymentError)
  })
})

describe('the payee records a payment received (ADR-0004, second amendment)', () => {
  it('counts at once and alone: it moves the balance against its author', () => {
    const { maya, sam } = lisbon()
    maya.write(received('r1', 'sam', 'maya', 3000, 'Cash'))
    expect(maya.payment('r1')).toMatchObject({ kind: 'record', from: 'sam', to: 'maya', amountMinor: 3000, note: 'Cash', status: 'confirmed', held: false, duplicates: [] })
    expect(maya.payment('r1').history.map((e) => [e.kind, e.author])).toEqual([['recorded', 'maya']])
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
    expect(maya.view().balances.inFlight).toEqual([])
    sam.from(maya)
    expect(nets(sam.view())).toEqual([3000, 0, -3000])
  })

  it('a record by the payer, or by anyone but the payee, is stored and ignored', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(received('r1', 'sam', 'maya', 3000))
    theo.write(received('r2', 'sam', 'maya', 3000))
    sync(maya, sam, theo)
    expect(maya.view().payments).toEqual([])
    expect(nets(maya.view())).toEqual([6000, -3000, -3000])
  })

  it('a record is read as strictly as a claim', () => {
    const { maya } = lisbon()
    maya.write(received('r1', 'maya', 'maya', 3000))
    maya.write(received('r2', 'sam', 'maya', 0))
    maya.write(received('r3', 'sam', 'maya', 12.5))
    maya.write({ ...received('r4', 'sam', 'maya', 3000), currency: 'EUR' })
    maya.write({ type: 'payment.record', paymentId: 'r5', from: 'sam', to: 'maya', amountMinor: 3000 })
    expect(maya.view().payments).toEqual([])
  })

  it('claims and records share one id space: the first of either takes an id', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(received('p1', 'sam', 'maya', 5000))
    maya.write(received('p2', 'sam', 'maya', 1000))
    sam.from(maya)
    sam.write(claim('p2', 'sam', 'maya', 7000))
    maya.from(sam)
    expect(maya.view().payments.map((p) => [p.id, p.kind, p.amountMinor])).toEqual([
      ['p1', 'claim', 3000],
      ['p2', 'record', 1000],
    ])
  })

  it('a confirm or a retract naming a record is ignored, whoever writes it', () => {
    const { maya, sam } = lisbon()
    maya.write(received('r1', 'sam', 'maya', 3000))
    sam.from(maya)
    maya.write(confirm('r1'))
    maya.write(retract('r1'))
    sam.write(retract('r1'))
    sync(maya, sam)
    expect(maya.payment('r1').status).toBe('confirmed')
    expect(maya.payment('r1').history.map((e) => e.kind)).toEqual(['recorded'])
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
  })

  it('is undone as a confirmed payment is: either party asks, the other accepts', () => {
    for (const [asker, answerer] of [
      ['sam', 'maya'],
      ['maya', 'sam'],
    ] as const) {
      const peers = lisbon()
      const { maya, sam } = peers
      maya.write(received('r1', 'sam', 'maya', 3000))
      sam.from(maya)
      peers[asker].write(request('r1', 'q1'))
      peers[answerer].from(peers[asker])
      expect(peers[answerer].payment('r1').status).toBe('confirmed')
      peers[answerer].write(answer('q1', true))
      sync(maya, sam)
      expect(maya.payment('r1').status).toBe('void')
      expect(maya.payment('r1').history.map((e) => e.kind)).toEqual(['recorded', 'reopen-requested', 'reopen-accepted'])
      expect(nets(maya.view())).toEqual([6000, -3000, -3000])
    }
  })

  it('a request whose author had not seen the record is ignored', () => {
    const { maya, sam } = lisbon()
    sam.write(request('r1', 'q1'))
    maya.from(sam)
    maya.write(received('r1', 'sam', 'maya', 3000))
    sam.from(maya)
    sam.write(answer('q1', true))
    maya.from(sam)
    expect(maya.payment('r1')).toMatchObject({ status: 'confirmed', reopen: [] })
  })

  it('its barrier is its own causal past', () => {
    const { maya, sam, dinner } = lisbon()
    const taxi = sam.write(
      draftAdd('taxi', { money: { amountMinor: 3000, currency: 'EUR', payers: [{ member: 'sam', amountMinor: 3000 }], split: splitEqually(3000, ALL) }, words: { description: 'Taxi', date: '2026-11-16' } }),
    )
    maya.write(received('r1', 'sam', 'maya', 3000))
    sync(maya, sam)
    expect(maya.inside('r1')).toEqual([key(dinner)])
    expect(maya.inside('r1')).not.toContain(key(taxi))
  })
})

// Sam says he sent 30.00 while Maya, not having seen that, records 30.00 arriving.
function duplicate(): ReturnType<typeof lisbon> {
  const peers = lisbon()
  peers.sam.write(claim('c1', 'sam', 'maya', 3000))
  peers.maya.write(received('r1', 'sam', 'maya', 3000))
  sync(peers.maya, peers.sam, peers.theo)
  return peers
}

const question = (peer: Peer, claimId: string, recordId: string): DuplicateView => {
  const found = peer.payment(claimId).duplicates.find((d) => d.record === recordId)
  if (found === undefined) throw new Error(`no question ${claimId} ${recordId}`)
  return found
}

const choose = (peer: Peer, claimId: string, recordId: string, same: boolean): Dot => {
  const handle = question(peer, claimId, recordId)[same ? 'same' : 'two']
  if (handle === null) throw new Error('no handle')
  return peer.draft((r) => draftDecideDuplicate(r, handle))
}

describe('a claim and a record of one payment (ADR-0004, second amendment)', () => {
  it('concurrent, same people, same amount: counts once and is contested, on every peer', () => {
    const { maya, sam, theo } = duplicate()
    for (const peer of [maya, sam, theo]) {
      const q = question(peer, 'c1', 'r1')
      expect(q).toMatchObject({ claim: 'c1', record: 'r1', decision: 'contested' })
      expect(typeof q.same === 'string' && typeof q.two === 'string' && q.same !== q.two).toBe(true)
      expect(peer.payment('r1').duplicates).toEqual([q])
      expect(peer.payment('c1')).toMatchObject({ status: 'in-flight', held: true })
      expect(peer.payment('r1')).toMatchObject({ status: 'confirmed', held: false })
      expect(nets(peer.view())).toEqual([3000, 0, -3000])
      expect(peer.view().balances.inFlight).toEqual([])
    }
    expect(JSON.stringify(sam.view())).toBe(JSON.stringify(maya.view()))
  })

  it('counts once when the claim was already confirmed: a record arriving late moves no balance', () => {
    const { maya, sam } = lisbon()
    const phone = new Peer('r-maya-phone', 'maya')
    sync(maya, phone)
    sam.write(claim('c1', 'sam', 'maya', 3000))
    phone.from(sam)
    phone.write(confirm('c1'))
    maya.write(received('r1', 'sam', 'maya', 3000))
    sam.from(phone)
    expect(nets(sam.view())).toEqual([3000, 0, -3000])
    sam.from(maya)
    expect(sam.payment('c1')).toMatchObject({ status: 'confirmed', held: true })
    expect(question(sam, 'c1', 'r1').decision).toBe('contested')
    expect(nets(sam.view())).toEqual([3000, 0, -3000])
  })

  it('different amounts are separate payments, with no question', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('c1', 'sam', 'maya', 3000))
    maya.write(received('r1', 'sam', 'maya', 2000))
    sync(maya, sam)
    expect(maya.view().payments.map((p) => [p.id, p.held, p.duplicates.length])).toEqual([
      ['r1', false, 0],
      ['c1', false, 0],
    ])
    expect(nets(maya.view())).toEqual([4000, -1000, -3000])
    expect(maya.view().balances.inFlight).toEqual([{ from: 'sam', to: 'maya', amountMinor: 3000 }])
  })

  it('a different pair of people is no question either: another payer, or another payee', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('c1', 'sam', 'maya', 3000))
    maya.write(received('r1', 'theo', 'maya', 3000))
    theo.write(received('r2', 'sam', 'theo', 3000))
    sync(maya, sam, theo)
    expect(maya.view().payments.every((p) => p.duplicates.length === 0 && !p.held)).toBe(true)
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
  })

  it('a record written having seen the claim, or a claim having seen the record, is a separate payment', () => {
    const one = lisbon()
    one.sam.write(claim('c1', 'sam', 'maya', 3000))
    one.maya.from(one.sam)
    one.maya.write(received('r1', 'sam', 'maya', 3000))
    one.sam.from(one.maya)
    expect(one.sam.view().payments.every((p) => p.duplicates.length === 0 && !p.held)).toBe(true)
    expect(nets(one.sam.view())).toEqual([3000, 0, -3000])
    expect(one.sam.view().balances.inFlight).toEqual([{ from: 'sam', to: 'maya', amountMinor: 3000 }])

    const two = lisbon()
    two.maya.write(received('r1', 'sam', 'maya', 3000))
    two.sam.from(two.maya)
    two.sam.write(claim('c1', 'sam', 'maya', 3000))
    two.maya.from(two.sam)
    expect(two.maya.view().payments.every((p) => p.duplicates.length === 0 && !p.held)).toBe(true)
  })

  it('decided "same payment" by anyone: counts once for good, and both histories say so', () => {
    const { maya, sam, theo } = duplicate()
    const decided = choose(theo, 'c1', 'r1', true)
    sync(maya, sam, theo)
    for (const peer of [maya, sam, theo]) {
      expect(question(peer, 'c1', 'r1')).toEqual({ claim: 'c1', record: 'r1', decision: 'same', same: null, two: null })
      expect(peer.payment('c1').held).toBe(true)
      expect(nets(peer.view())).toEqual([3000, 0, -3000])
      expect(peer.view().balances.inFlight).toEqual([])
      for (const id of ['c1', 'r1']) expect(peer.payment(id).history.at(-1)).toMatchObject({ id: key(decided), kind: 'same-payment', author: 'theo' })
    }
    refused('duplicate', () => draftConfirm(maya.set.records(), 'maya', 'c1'))
    refused('duplicate', () => draftRetract(sam.set.records(), 'sam', 'c1'))
    // Written past the draft: still counted once.
    maya.write(confirm('c1'))
    expect(maya.payment('c1')).toMatchObject({ status: 'confirmed', held: true })
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
  })

  it('decided "two payments": the claim follows its own course and counts once confirmed', () => {
    const { maya, sam } = duplicate()
    choose(sam, 'c1', 'r1', false)
    maya.from(sam)
    expect(question(maya, 'c1', 'r1').decision).toBe('two')
    expect(maya.payment('c1')).toMatchObject({ status: 'in-flight', held: false })
    expect(maya.view().balances.inFlight).toEqual([{ from: 'sam', to: 'maya', amountMinor: 3000 }])
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
    maya.draft((r) => draftConfirm(r, 'maya', 'c1'))
    expect(nets(maya.view())).toEqual([0, 3000, -3000])
    expect(maya.payment('c1').history.map((e) => e.kind)).toEqual(['claimed', 'two-payments', 'confirmed'])
  })

  it('two different decisions written concurrently contest it again; one that saw both decides', () => {
    const { maya, sam, theo } = duplicate()
    const offered = question(theo, 'c1', 'r1').same
    const same = choose(maya, 'c1', 'r1', true)
    const two = choose(sam, 'c1', 'r1', false)
    sync(maya, sam, theo)
    const q = question(theo, 'c1', 'r1')
    expect(q.decision).toBe('contested')
    expect(q.same).not.toBe(offered)
    expect(theo.payment('c1').held).toBe(true)
    expect(nets(theo.view())).toEqual([3000, 0, -3000])
    expect(theo.payment('r1').history.map((e) => [e.kind, e.unseen])).toEqual([
      ['recorded', []],
      ['same-payment', [key(two)]],
      ['two-payments', [key(same)]],
    ])
    // A handle offered before the rival decisions arrived is stale.
    if (offered === null) throw new Error('no handle')
    refused('stale-view', () => draftDecideDuplicate(theo.set.records(), offered))
    choose(theo, 'c1', 'r1', false)
    sync(maya, sam, theo)
    expect(question(maya, 'c1', 'r1').decision).toBe('two')
    expect(maya.payment('c1').held).toBe(false)
  })

  it('two identical decisions written concurrently agree', () => {
    const { maya, sam, theo } = duplicate()
    choose(maya, 'c1', 'r1', true)
    choose(sam, 'c1', 'r1', true)
    sync(maya, sam, theo)
    expect(question(theo, 'c1', 'r1').decision).toBe('same')
  })

  it('a decision written on top of a decided question is ignored: re-deciding could drop a counted payment', () => {
    const { maya, sam } = duplicate()
    choose(sam, 'c1', 'r1', false)
    maya.from(sam)
    maya.draft((r) => draftConfirm(r, 'maya', 'c1'))
    sam.from(maya)
    refused('stale-view', () => draftDecideDuplicate(maya.set.records(), JSON.stringify(['c1', 'r1', [], true]) as never))
    maya.write(decide('c1', 'r1', true))
    sam.from(maya)
    expect(question(sam, 'c1', 'r1').decision).toBe('two')
    expect(sam.payment('c1').history.map((e) => e.kind)).toEqual(['claimed', 'two-payments', 'confirmed'])
    expect(nets(sam.view())).toEqual([0, 3000, -3000])
  })

  it('a decision whose author had not seen both, naming no question, or malformed, is ignored', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('c1', 'sam', 'maya', 3000))
    sam.write(decide('c1', 'r1', false))
    maya.write(received('r1', 'sam', 'maya', 3000))
    maya.write(received('r2', 'sam', 'maya', 2000))
    // Maya decides on her own record before Sam's claim reaches her.
    maya.write(decide('c1', 'r1', true))
    sync(maya, sam, theo)
    theo.write(decide('c1', 'r2', false))
    theo.write({ type: 'payment.duplicate', claim: 'c1', record: 'r1', same: 'no' })
    theo.write({ type: 'payment.duplicate', claim: 'c1', record: 'r1', same: false, note: '' })
    theo.write(decide('r1', 'c1', false))
    expect(question(theo, 'c1', 'r1').decision).toBe('contested')
    expect(theo.payment('c1').history.map((e) => e.kind)).toEqual(['claimed'])
    expect(theo.payment('r2').duplicates).toEqual([])
  })

  it('one claim and two records are two questions: the claim counts only when both are "two payments"', () => {
    const { maya, sam, theo } = lisbon()
    const phone = new Peer('r-maya-phone', 'maya')
    sync(maya, phone)
    sam.write(claim('c1', 'sam', 'maya', 3000))
    maya.write(received('r1', 'sam', 'maya', 3000))
    sync(maya, sam, theo)
    choose(theo, 'c1', 'r1', false)
    sync(maya, sam, theo)
    expect(theo.payment('c1').held).toBe(false)
    // Maya's phone, offline all along, recorded it too.
    phone.write(received('r0', 'sam', 'maya', 3000))
    sync(maya, sam, theo, phone)
    expect(theo.payment('c1').duplicates.map((d) => [d.record, d.decision])).toEqual([
      ['r0', 'contested'],
      ['r1', 'two'],
    ])
    expect(theo.payment('c1').held).toBe(true)
    expect(nets(theo.view())).toEqual([0, 3000, -3000])
    choose(theo, 'c1', 'r0', false)
    expect(theo.payment('c1').held).toBe(false)
  })
})

describe('drafts for records and duplicates refuse what the fold would ignore (ADR-0004, second amendment)', () => {
  it('a record: two different people, a whole positive amount', () => {
    expect(draftRecord('r1', 'sam', 'maya', 3000, 'Cash')).toEqual(received('r1', 'sam', 'maya', 3000, 'Cash'))
    refused('values', () => draftRecord('r1', 'maya', 'maya', 3000, ''))
    refused('values', () => draftRecord('r1', 'sam', 'maya', 0, ''))
    refused('values', () => draftRecord('r1', 'sam', 'maya', 1.5, ''))
  })

  it('a held claim can be neither confirmed, retracted nor reopened; a record cannot be confirmed or retracted', () => {
    const phone = new Peer('r-maya-phone', 'maya')
    const { maya, sam } = lisbon()
    sync(maya, phone)
    sam.write(claim('c1', 'sam', 'maya', 3000))
    phone.from(sam)
    phone.write(confirm('c1'))
    maya.write(received('r1', 'sam', 'maya', 3000))
    sync(maya, sam, phone)
    refused('duplicate', () => draftRequestReopen(sam.set.records(), 'sam', 'c1', 'q1', ''))
    sam.write(claim('c2', 'sam', 'maya', 500))
    maya.write(received('r2', 'sam', 'maya', 500))
    sync(maya, sam)
    refused('duplicate', () => draftConfirm(maya.set.records(), 'maya', 'c2'))
    refused('duplicate', () => draftRetract(sam.set.records(), 'sam', 'c2'))
    refused('confirmed', () => draftConfirm(maya.set.records(), 'maya', 'r1'))
    refused('not-yours', () => draftRetract(maya.set.records(), 'maya', 'r1'))
    refused('confirmed', () => draftRetract(sam.set.records(), 'sam', 'r1'))
    sam.draft((r) => draftRequestReopen(r, 'sam', 'r1', 'q1', ''))
  })

  it('a decision: only from a handle that still matches what the writer holds', () => {
    const { maya, sam } = duplicate()
    refused('stale-view', () => draftDecideDuplicate(maya.set.records(), 'garbage' as never))
    refused('stale-view', () => draftDecideDuplicate(maya.set.records(), JSON.stringify(['c1', 'nope', [], true]) as never))
    const handle = question(maya, 'c1', 'r1').two
    if (handle === null) throw new Error('no handle')
    expect(draftDecideDuplicate(maya.set.records(), handle)).toEqual(decide('c1', 'r1', false))
    choose(sam, 'c1', 'r1', true)
    maya.from(sam)
    refused('stale-view', () => draftDecideDuplicate(maya.set.records(), handle))
  })
})

describe('the payee says it has not arrived yet (ADR-0004, 2026-12-08 amendment)', () => {
  it('moves nothing; the claim stays in flight and both phones read “not arrived”', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    expect(maya.payment('p1').notArrived).toBe(false)
    maya.write(notYet('p1'))
    expect(maya.payment('p1')).toMatchObject({ status: 'in-flight', notArrived: true })
    expect(nets(maya.view())).toEqual([6000, -3000, -3000])
    sam.from(maya)
    expect(sam.payment('p1').notArrived).toBe(true)
    expect(sam.payment('p1').history.map((e) => e.kind)).toEqual(['claimed', 'not-yet'])
  })

  it('from anyone but the payee, or without having seen the claim, it is stored and ignored', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sam.write(notYet('p1'))
    theo.from(sam)
    theo.write(notYet('p1'))
    maya.write(notYet('p1'))
    sync(maya, sam, theo)
    expect(maya.payment('p1').notArrived).toBe(false)
    expect(maya.payment('p1').history.map((e) => e.kind)).toEqual(['claimed'])
  })

  it('on a record it means nothing: the payee wrote that the money arrived', () => {
    const { maya } = lisbon()
    maya.write(received('r1', 'sam', 'maya', 3000))
    maya.write(notYet('r1'))
    expect(maya.payment('r1')).toMatchObject({ status: 'confirmed', notArrived: false })
    expect(maya.payment('r1').history.map((e) => e.kind)).toEqual(['recorded'])
  })

  it('“It’s arrived now” is a confirm: it counts, and “not arrived” no longer reads', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(notYet('p1'))
    maya.write(confirm('p1'))
    expect(maya.payment('p1')).toMatchObject({ status: 'confirmed', notArrived: false })
    expect(nets(maya.view())).toEqual([3000, 0, -3000])
  })

  it('put back after it: void, and not arrived no longer reads', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(notYet('p1'))
    sam.from(maya)
    sam.write(retract('p1'))
    expect(sam.payment('p1')).toMatchObject({ status: 'void', notArrived: false })
  })

  it('a not-yet concurrent with the payee’s own confirm from another phone: confirmed wins', () => {
    const { maya, sam } = lisbon()
    const phone = new Peer('r-maya-2', 'maya')
    sync(maya, phone)
    sam.write(claim('p1', 'sam', 'maya', 3000))
    sync(maya, sam, phone)
    maya.write(notYet('p1'))
    phone.write(confirm('p1'))
    sync(maya, sam, phone)
    expect(sam.payment('p1')).toMatchObject({ status: 'confirmed', notArrived: false })
  })

  it('drafts: only the payee, only on a claim in flight, once', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    refused('not-yours', () => draftNotYet(sam.set.records(), 'sam', 'p1'))
    refused('unknown-payment', () => draftNotYet(maya.set.records(), 'maya', 'nope'))
    expect(draftNotYet(maya.set.records(), 'maya', 'p1')).toEqual(notYet('p1'))
    maya.draft((r) => draftNotYet(r, 'maya', 'p1'))
    refused('answered', () => draftNotYet(maya.set.records(), 'maya', 'p1'))
    maya.write(confirm('p1'))
    refused('confirmed', () => draftNotYet(maya.set.records(), 'maya', 'p1'))
    maya.write(received('r1', 'sam', 'maya', 500))
    refused('confirmed', () => draftNotYet(maya.set.records(), 'maya', 'r1'))
  })
})

describe('what a payment left between its two people (ADR-0004, 2026-12-08)', () => {
  it('nothing when it clears what was between them; the rest when it does not', () => {
    const { maya, sam, theo } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    theo.write(claim('p2', 'theo', 'maya', 1000))
    sync(maya, sam, theo)
    maya.write(confirm('p1'))
    maya.write(confirm('p2'))
    expect(maya.remainder('p1')).toBe(0)
    expect(maya.remainder('p2')).toBe(2000)
  })

  it('reads the balance as it stood: a later expense, or an edit after the claim, changes nothing', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 3000))
    maya.from(sam)
    maya.write(draftEdit(maya.set.records(), 'dinner', { money: { amountMinor: 12000, currency: 'EUR', payers: [{ member: 'maya', amountMinor: 12000 }], split: splitEqually(12000, ALL) }, words: { description: 'Dinner', date: '2026-11-16' } }))
    maya.write(confirm('p1'))
    maya.write(draftAdd('lunch', { money: { amountMinor: 1500, currency: 'EUR', payers: [{ member: 'maya', amountMinor: 1500 }], split: splitEqually(1500, ALL) }, words: { description: 'Lunch', date: '2026-11-17' } }))
    expect(maya.remainder('p1')).toBe(0)
  })

  it('counts the payments before it: a second payment that clears the rest leaves nothing', () => {
    const { maya, sam } = lisbon()
    sam.write(claim('p1', 'sam', 'maya', 1000))
    maya.from(sam)
    maya.write(confirm('p1'))
    sam.from(maya)
    sam.write(claim('p2', 'sam', 'maya', 2000))
    maya.from(sam)
    maya.write(confirm('p2'))
    expect([maya.remainder('p1'), maya.remainder('p2')]).toEqual([2000, 0])
  })

  it('a record reads the same way; an unknown payment is undefined', () => {
    const { maya } = lisbon()
    maya.write(received('r1', 'sam', 'maya', 3000))
    expect(maya.remainder('r1')).toBe(0)
    expect(maya.remainder('nope')).toBeUndefined()
  })
})
