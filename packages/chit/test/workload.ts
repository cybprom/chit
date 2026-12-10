// The seeded workload: the convergence suite and bench/ draw from the same generator
// (ARCHITECTURE §11). Peers write only through the drafts, as a Replica does, and
// exchange records only within a partition, in random order.
import fc from 'fast-check'
import { deviceIdOf, fromBase64Url } from '../src/auth.ts'
import { compareDots, compareText, type ReplicaId } from '../src/clock.ts'
import {
  draftAdd,
  draftEdit,
  draftRemove,
  draftResolve,
  draftRestore,
  ExpenseError,
  type ExpenseId,
  type ExpenseView,
  expenseGraph,
  foldExpenses,
  type Values,
} from '../src/fold/expenses.ts'
import {
  draftAnswerReopen,
  draftWithdrawReopen,
  draftClaim,
  draftConfirm,
  draftDecideDuplicate,
  draftRecord,
  draftRequestReopen,
  draftRetract,
  draftNotYet,
  foldPayments,
  PaymentError,
  type PaymentView,
} from '../src/fold/payments.ts'
import { MoneyError, type Payer, payersOf, type Rate, splitEqually } from '../src/money.ts'
import { type Body, type FoldRecord, forFold, type MemberId, type Record } from '../src/record.ts'
import { type IngestResult, RecordSet } from '../src/set.ts'

export type Profile = 'contested' | 'steady'

type Edit = { amount: number | null; words: number | null; payer: number | null }

export type Op =
  // foreign: in a currency with no rate, uncounted. abroad: at the writing peer's own rate.
  | { t: 'add'; p: number; amount: number; words: number; payer: number; among: number; stranger: boolean; foreign: boolean; abroad: boolean }
  | { t: 'edit'; p: number; e: number; change: Edit }
  | { t: 'remove'; p: number; e: number }
  | { t: 'restore'; p: number; e: number; amount: number; words: number }
  | { t: 'resolve'; p: number; e: number; side: number | null }
  | { t: 'member'; p: number; name: number }
  | { t: 'rename'; p: number; m: number; name: number }
  // p invites q's member; q binds a phone through it and, unless `keep`, renames itself
  // next; `twice`: a second phone through the same link (ADR-0021); `unopened`: nobody opens it.
  | { t: 'join'; p: number; q: number; name: number; keep: boolean; twice: boolean; unopened: boolean }
  // p removes a phone it holds of its own member, or with `other`, one of another member's,
  // which the fold must ignore (ADR-0022).
  | { t: 'remove-phone'; p: number; pick: number; other: boolean }
  // p revokes an invite it holds, for anyone; `unused`: one no phone bound through (ADR-0022).
  | { t: 'revoke-invite'; p: number; pick: number; unused: boolean }
  | { t: 'currency'; p: number; foreign: boolean }
  // p and q change different groups and exchange them, then each changes the money
  // before they meet again: a contest on top of a merged state.
  | { t: 'merged-contest'; p: number; q: number; e: number; amount: number; other: number; words: number }
  // p and q make the same change; r overtakes p's unseen; q builds on both.
  | { t: 'agree'; p: number; q: number; r: number; e: number; amount: number; other: number; words: number }
  // p removes, q receives it, and each restores before they meet again.
  | { t: 'rival-restores'; p: number; q: number; e: number; amount: number; other: number; words: number }
  // Payments (ADR-0004), each through its draft; refused when p has nothing it may do.
  | { t: 'claim'; p: number; to: number; amount: number }
  | { t: 'confirm'; p: number; pay: number }
  | { t: 'retract'; p: number; pay: number }
  // The payee says a claim has not arrived yet.
  | { t: 'not-yet'; p: number; pay: number }
  // p claims to q's member; q says not yet; then q confirms it arrived, or p puts it back.
  | { t: 'not-yet-round'; p: number; q: number; amount: number; arrived: boolean }
  | { t: 'reopen'; p: number; pay: number }
  | { t: 'answer'; p: number; req: number; accept: boolean }
  // The asker takes back a request still waiting for an answer.
  | { t: 'withdraw'; p: number; req: number }
  // p claims to q's member and q receives it; then q confirms and p retracts, unseen by each other.
  | { t: 'race'; p: number; q: number; amount: number }
  // p claims to q's member and q confirms, or q records it; one asks to reopen, the other answers.
  // `taken`: 2, the asker takes it back and the other sees that; 3, takes it back unseen by the answer.
  | { t: 'reopen-round'; p: number; q: number; amount: number; payerAsks: boolean; accept: boolean; recorded: boolean; taken: number }
  // p records a payment received from another member; `seen`: one matching a claim p holds.
  | { t: 'record'; p: number; from: number; amount: number; seen: boolean }
  // p claims to q's member while q records it from p's member, neither having seen the
  // other; `differ`: one unit apart, so not a question.
  | { t: 'duplicate'; p: number; q: number; amount: number; differ: boolean }
  // p decides a contested duplicate it holds; `redecide`: then, past the draft, the opposite.
  | { t: 'decide'; p: number; pick: number; same: boolean; redecide: boolean }
  // A duplicate between p and q, exchanged; then each decides it differently, unseen.
  | { t: 'rival-decisions'; p: number; q: number; amount: number; same: boolean }
  // A payment record no draft would write, written anyway: the fold must ignore it.
  | { t: 'forge'; p: number; pay: number; kind: number }
  | { t: 'link'; p: number; q: number; seed: number }
  | { t: 'deliver'; p: number; q: number; limit: number; seed: number }
  | { t: 'gossip'; p: number; seed: number }
  | { t: 'split'; parts: number; seed: number }
  | { t: 'heal' }

export type Outcome = 'applied' | 'refused' | 'blocked'

export const MAX_PEERS = 6
const DATE = '2026-11-20'
const HOUR = 3_600_000
const STRANGER = 'm-stranger'
const NAMES = ['Ada', 'Bayo', 'Chen', 'Dara', 'Esi', 'Femi']

type Palette = { readonly amounts: readonly number[]; readonly words: readonly string[] }

// Few values in the contested profile, so concurrent changes agree as often as they differ.
const PALETTES: { readonly [p in Profile]: Palette } = {
  contested: { amounts: [12000, 15000, 18000], words: ['Dinner', "Dinner at Luca's", 'Supper'] },
  steady: {
    amounts: Array.from({ length: 40 }, (_, i) => 350 + ((i * 7919) % 24000)),
    words: ['Groceries', 'Taxi from the station', 'Dinner at Luca’s', 'Petrol', 'Cinema tickets', 'Coffee', 'Train to Leeds', 'Rent share', 'Pharmacy', 'Takeaway'],
  },
}

type Weights = { readonly [t in Op['t']]: number }

const WEIGHTS: { readonly [p in Profile]: Weights } = {
  contested: {
    add: 2,
    edit: 8,
    remove: 3,
    restore: 3,
    resolve: 6,
    member: 1,
    rename: 2,
    join: 1,
    'remove-phone': 2,
    'revoke-invite': 2,
    currency: 1,
    'merged-contest': 3,
    agree: 2,
    'rival-restores': 2,
    claim: 3,
    confirm: 3,
    retract: 1,
    'not-yet': 1,
    'not-yet-round': 1,
    reopen: 1,
    answer: 2,
    withdraw: 1,
    race: 1,
    'reopen-round': 1,
    record: 2,
    duplicate: 2,
    decide: 2,
    'rival-decisions': 1,
    forge: 1,
    link: 4,
    deliver: 5,
    gossip: 2,
    split: 1,
    heal: 1,
  },
  // Roughly how a group is used: mostly adds, some edits, conflicts rare.
  steady: {
    add: 30,
    edit: 20,
    remove: 4,
    restore: 2,
    resolve: 4,
    // A group is a handful of people: the peers' members, no more.
    member: 0,
    rename: 1,
    join: 0,
    'remove-phone': 0,
    'revoke-invite': 0,
    currency: 0,
    'merged-contest': 0,
    agree: 0,
    'rival-restores': 0,
    claim: 2,
    confirm: 2,
    retract: 0,
    'not-yet': 0,
    'not-yet-round': 0,
    reopen: 0,
    answer: 0,
    withdraw: 0,
    race: 0,
    'reopen-round': 0,
    record: 1,
    duplicate: 0,
    decide: 0,
    'rival-decisions': 0,
    forge: 0,
    link: 10,
    deliver: 15,
    gossip: 10,
    split: 2,
    heal: 3,
  },
}

export function opArb(profile: Profile): fc.Arbitrary<Op> {
  const peer = fc.nat(MAX_PEERS - 1)
  const index = fc.nat(1 << 16)
  const seed = fc.nat()
  // Mostly one group at a time, so concurrent edits merge as often as they clash.
  const edit: fc.Arbitrary<Edit> = fc.oneof(
    { weight: 4, arbitrary: fc.record({ amount: index, words: fc.constant(null), payer: fc.constant(null) }) },
    { weight: 4, arbitrary: fc.record({ amount: fc.constant(null), words: index, payer: fc.constant(null) }) },
    { weight: 1, arbitrary: fc.record({ amount: fc.constant(null), words: fc.constant(null), payer: index }) },
    { weight: 1, arbitrary: fc.record({ amount: index, words: index, payer: fc.constant(null) }) },
  )
  const rare = (freq: number) => fc.integer({ min: 1, max: freq }).map((n) => n === 1)
  const trio = { e: index, amount: index, other: index, words: index }
  const arbs: { readonly [t in Op['t']]: fc.Arbitrary<Op> } = {
    add: fc.record({ t: fc.constant('add'), p: peer, amount: index, words: index, payer: index, among: index, stranger: rare(10), foreign: rare(12), abroad: rare(2) }),
    edit: fc.record({ t: fc.constant('edit'), p: peer, e: index, change: edit }),
    remove: fc.record({ t: fc.constant('remove'), p: peer, e: index }),
    restore: fc.record({ t: fc.constant('restore'), p: peer, e: index, amount: index, words: index }),
    resolve: fc.record({ t: fc.constant('resolve'), p: peer, e: index, side: fc.option(fc.nat(2), { freq: 3, nil: null }) }),
    member: fc.record({ t: fc.constant('member'), p: peer, name: index }),
    rename: fc.record({ t: fc.constant('rename'), p: peer, m: index, name: index }),
    join: fc.record({ t: fc.constant('join'), p: peer, q: peer, name: index, keep: rare(3), twice: rare(3), unopened: rare(3) }),
    'remove-phone': fc.record({ t: fc.constant('remove-phone'), p: peer, pick: index, other: rare(2) }),
    'revoke-invite': fc.record({ t: fc.constant('revoke-invite'), p: peer, pick: index, unused: fc.boolean() }),
    currency: fc.record({ t: fc.constant('currency'), p: peer, foreign: fc.boolean() }),
    'merged-contest': fc.record({ t: fc.constant('merged-contest'), p: peer, q: peer, ...trio }),
    agree: fc.record({ t: fc.constant('agree'), p: peer, q: peer, r: peer, ...trio }),
    'rival-restores': fc.record({ t: fc.constant('rival-restores'), p: peer, q: peer, ...trio }),
    claim: fc.record({ t: fc.constant('claim'), p: peer, to: index, amount: index }),
    confirm: fc.record({ t: fc.constant('confirm'), p: peer, pay: index }),
    retract: fc.record({ t: fc.constant('retract'), p: peer, pay: index }),
    'not-yet': fc.record({ t: fc.constant('not-yet'), p: peer, pay: index }),
    'not-yet-round': fc.record({ t: fc.constant('not-yet-round'), p: peer, q: peer, amount: index, arrived: fc.boolean() }),
    reopen: fc.record({ t: fc.constant('reopen'), p: peer, pay: index }),
    answer: fc.record({ t: fc.constant('answer'), p: peer, req: index, accept: fc.boolean() }),
    withdraw: fc.record({ t: fc.constant('withdraw'), p: peer, req: index }),
    race: fc.record({ t: fc.constant('race'), p: peer, q: peer, amount: index }),
    'reopen-round': fc.record({ t: fc.constant('reopen-round'), p: peer, q: peer, amount: index, payerAsks: fc.boolean(), accept: fc.boolean(), recorded: rare(3), taken: fc.integer({ min: 0, max: 3 }) }),
    record: fc.record({ t: fc.constant('record'), p: peer, from: index, amount: index, seen: rare(3) }),
    duplicate: fc.record({ t: fc.constant('duplicate'), p: peer, q: peer, amount: index, differ: rare(4) }),
    decide: fc.record({ t: fc.constant('decide'), p: peer, pick: index, same: fc.boolean(), redecide: rare(4) }),
    'rival-decisions': fc.record({ t: fc.constant('rival-decisions'), p: peer, q: peer, amount: index, same: fc.boolean() }),
    forge: fc.record({ t: fc.constant('forge'), p: peer, pay: index, kind: fc.nat(8) }),
    link: fc.record({ t: fc.constant('link'), p: peer, q: peer, seed }),
    deliver: fc.record({ t: fc.constant('deliver'), p: peer, q: peer, limit: fc.integer({ min: 1, max: 4 }), seed }),
    gossip: fc.record({ t: fc.constant('gossip'), p: peer, seed }),
    split: fc.record({ t: fc.constant('split'), parts: fc.integer({ min: 2, max: 3 }), seed }),
    heal: fc.record({ t: fc.constant('heal') }),
  }
  const weights = WEIGHTS[profile]
  const kinds = (Object.keys(arbs) as Op['t'][]).filter((t) => weights[t] > 0)
  return fc.oneof(...kinds.map((t) => ({ weight: weights[t], arbitrary: arbs[t] })))
}

// Peer counts are uniform, so runs with more than three peers are three in five.
// size 'max': without it fast-check keeps arrays near ten long and most histories trivial.
export const runArb = (profile: Profile = 'contested') =>
  fc.record({
    peers: fc.integer({ min: 2, max: MAX_PEERS }),
    ops: fc.array(opArb(profile), { minLength: 8, maxLength: 80, size: 'max' }),
    settleSeed: fc.nat(),
  })

// An endless seeded stream of operations, for bench/.
export function* operations(seed: number, profile: Profile): Generator<Op> {
  for (let chunk = 0; ; chunk++) yield* fc.sample(opArb(profile), { seed: seed + chunk, numRuns: 1000 })
}

export function shuffled<T>(xs: readonly T[], seed: number): T[] {
  const out = [...xs]
  let s = seed >>> 0
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    const j = s % (i + 1)
    const a = out[i]
    const b = out[j]
    if (a !== undefined && b !== undefined) [out[i], out[j]] = [b, a]
  }
  return out
}

const at = <T>(xs: readonly T[], i: number): T | undefined => xs[i % Math.max(xs.length, 1)]

// What a replica does when it writes, and an index so a draft reads one expense, not the set.
export class Peer {
  readonly set = new RecordSet()
  readonly #expenses = new Map<ExpenseId, FoldRecord[]>()
  readonly #ids: ExpenseId[] = []
  readonly #members: MemberId[] = []
  readonly #metas: Record[] = []
  readonly #payments: FoldRecord[] = []

  constructor(
    readonly replica: ReplicaId,
    readonly member: MemberId,
    // Wall clocks hours apart, some running backwards. Nothing may notice.
    private readonly skew: number,
  ) {}

  receive(record: Record): IngestResult {
    const result = this.set.ingest(record)
    if (result === 'added') this.#index(record)
    return result
  }

  write(body: Body): Record {
    const deps = this.set.vector()
    const seq = (deps[this.replica] ?? 0) + 1
    const record: Record = { dot: { replica: this.replica, seq }, deps, author: this.member, wall: this.skew + (this.skew < 0 ? -seq : seq), body }
    if (this.receive(record) !== 'added') throw new Error('write: not added')
    return record
  }

  get nextSeq(): number {
    return (this.set.vector()[this.replica] ?? 0) + 1
  }

  expenseIds(): readonly ExpenseId[] {
    return this.#ids
  }

  members(): readonly MemberId[] {
    return this.#members
  }

  records(id: ExpenseId): readonly FoldRecord[] {
    return this.#expenses.get(id) ?? []
  }

  expense(id: ExpenseId): ExpenseView | undefined {
    return foldExpenses(this.records(id))[0]
  }

  paymentRecords(): readonly FoldRecord[] {
    return this.#payments
  }

  payments(): PaymentView[] {
    return foldPayments(this.#payments)
  }

  values(id: ExpenseId): Values | undefined {
    const state = expenseGraph(this.records(id), id)?.state
    return state?.status === 'live' ? { money: state.money, words: state.words } : undefined
  }

  // Last writer by (lamport, dot), as the fold reads it.
  currency(): string {
    const top = [...this.#metas].sort((a, b) => (this.set.lamportOf(a.dot) ?? 0) - (this.set.lamportOf(b.dot) ?? 0) || compareDots(a.dot, b.dot)).at(-1)
    return typeof top?.body.currency === 'string' ? top.body.currency : 'EUR'
  }

  #index(record: Record): void {
    const { body } = record
    if (body.type === 'group.meta') this.#metas.push(record)
    if (PAYMENT_TYPES.includes(body.type)) this.#payments.push(forFold(record))
    if (body.type === 'member.add' && typeof body.memberId === 'string' && !this.#members.includes(body.memberId)) insertSorted(this.#members, body.memberId)
    if ((body.type === 'expense.rev' || body.type === 'expense.remove') && typeof body.expenseId === 'string') {
      const held = this.#expenses.get(body.expenseId)
      if (held === undefined) {
        this.#expenses.set(body.expenseId, [forFold(record)])
        insertSorted(this.#ids, body.expenseId)
      } else held.push(forFold(record))
    }
  }
}

const PAYMENT_TYPES = ['payment.claim', 'payment.record', 'payment.duplicate', 'payment.confirm', 'payment.retract', 'payment.notyet', 'reopen.request', 'reopen.answer', 'reopen.withdraw']

const insertSorted = (xs: string[], x: string): void => {
  const i = xs.findIndex((y) => compareText(x, y) < 0)
  xs.splice(i === -1 ? xs.length : i, 0, x)
}

// Offers records in a random order; ones the receiver cannot take yet are offered again.
export function deliver(from: Peer, to: Peer, limit: number, seed: number): number {
  let pending = shuffled(from.set.delta(to.set.vector()), seed)
  let sent = 0
  for (let progress = true; progress && sent < limit; ) {
    progress = false
    const next: Record[] = []
    for (const record of pending) {
      if (sent < limit && to.receive(record) === 'added') {
        sent++
        progress = true
      } else next.push(record)
    }
    pending = next
  }
  return sent
}

const refusal = (error: unknown): boolean => error instanceof ExpenseError || error instanceof MoneyError || error instanceof PaymentError

const attempt = (write: () => void): boolean => {
  try {
    write()
    return true
  } catch (error) {
    if (refusal(error)) return false
    throw error
  }
}

// forged: dots of records written past the drafts, which no payment may count.
export type WorldStats = { writes: number; partitionedWrites: boolean; resolved: number; restored: number; forged: string[] }

export class World {
  readonly peers: Peer[]
  readonly palette: Palette
  readonly stats: WorldStats = { writes: 0, partitionedWrites: false, resolved: 0, restored: 0, forged: [] }
  #side: number[]
  #writersThisSplit = new Set<number>()

  // Peer 0 creates the group, adds every peer's member and, in the contested profile, one
  // expense; everyone then holds that.
  constructor(count: number, profile: Profile = 'contested') {
    this.palette = PALETTES[profile]
    this.peers = Array.from({ length: count }, (_, i) => new Peer(`r${i}`, `m${i}`, (i % 2 === 0 ? i : -i) * HOUR))
    this.#side = this.peers.map(() => 0)
    const [first, ...rest] = this.peers
    if (first === undefined) throw new Error('World: no peers')
    first.write({ type: 'group.meta', name: 'Flat 4', currency: 'EUR' })
    for (const [i, peer] of this.peers.entries()) first.write({ type: 'member.add', memberId: peer.member, name: NAMES[i] ?? peer.member })
    if (profile === 'contested') this.#apply({ t: 'add', p: 0, amount: 0, words: 0, payer: 0, among: 0, stranger: false, foreign: false, abroad: false }, first)
    for (const peer of rest) deliver(first, peer, Number.POSITIVE_INFINITY, 0)
  }

  connected(a: Peer, b: Peer): boolean {
    return this.#side[this.peers.indexOf(a)] === this.#side[this.peers.indexOf(b)]
  }

  partitioned(): boolean {
    return this.#side.some((s) => s !== this.#side[0])
  }

  // A refused write throws a draft's error and writes nothing.
  apply(op: Op): Outcome {
    const p = this.#peer(op.t === 'split' || op.t === 'heal' ? 0 : op.p)
    try {
      return this.#apply(op, p)
    } catch (error) {
      if (refusal(error)) return 'refused'
      throw error
    }
  }

  // Heal, then exchange in random order until every peer holds the same set.
  settle(seed: number): void {
    this.#side = this.peers.map(() => 0)
    const pairs = this.peers.flatMap((a) => this.peers.filter((b) => b !== a).map((b) => [a, b] as const))
    for (let round = 0; round <= this.peers.length; round++) {
      for (const [a, b] of shuffled(pairs, seed + round)) deliver(a, b, Number.POSITIVE_INFINITY, seed + round)
    }
  }

  #peer(i: number): Peer {
    const peer = at(this.peers, i)
    if (peer === undefined) throw new Error('World: no peers')
    return peer
  }

  #target(p: Peer, e: number): ExpenseId {
    const id = at(p.expenseIds(), e)
    if (id === undefined) throw new ExpenseError('unknown-expense')
    return id
  }

  #others(p: Peer): MemberId[] {
    return this.peers.map((x) => x.member).filter((m) => m !== p.member)
  }

  #payment(p: Peer, i: number, may: (x: PaymentView) => boolean): PaymentView {
    const pay = at(p.payments().filter(may), i)
    if (pay === undefined) throw new PaymentError('unknown-payment')
    return pay
  }

  // A third of an expense, so a payment is sometimes less than a debt and sometimes more.
  #payAmount(i: number): number {
    return Math.floor(this.#amount(i) / 3) + (i % 7)
  }

  #write(p: Peer, body: Body): void {
    p.write(body)
    this.stats.writes++
    if (this.partitioned()) {
      this.#writersThisSplit.add(this.#side[this.peers.indexOf(p)] ?? 0)
      if (this.#writersThisSplit.size > 1) this.stats.partitionedWrites = true
    }
  }

  // p claims to q's member and q records it from p's member, before either sees the other.
  #duplicate(p: Peer, q: Peer, amount: number, differ: boolean): [string, string] {
    const claimId = `pay-${p.replica}:${p.nextSeq}`
    const recordId = `pay-${q.replica}:${q.nextSeq}`
    const amountMinor = this.#payAmount(amount)
    this.#write(p, draftClaim(claimId, p.member, q.member, amountMinor, ''))
    this.#write(q, draftRecord(recordId, p.member, q.member, amountMinor + (differ ? 1 : 0), ''))
    return [claimId, recordId]
  }

  #link(a: Peer, b: Peer, seed: number): void {
    if (!this.connected(a, b)) return
    deliver(a, b, Number.POSITIVE_INFINITY, seed)
    deliver(b, a, Number.POSITIVE_INFINITY, seed + 1)
  }

  // An equal split, rotated by the new record's seq as the Replica does.
  #money(p: Peer, amountMinor: number, payers: readonly Payer[], among: readonly MemberId[], currency: string, rate?: Rate): Values['money'] {
    return { amountMinor, currency, payers, split: splitEqually(amountMinor, among, p.nextSeq), ...(rate && { rate }) }
  }

  // Each peer's local cache holds its own rate, refreshed now and then (ADR-0006).
  #rate(p: Peer, to: string): Rate {
    return { to, numerator: 10_631 + 97 * this.peers.indexOf(p) + 13 * (p.nextSeq % 4), denominator: 9_973 }
  }

  // One, two or three payers in equal measure, drawn from `i`; a stranger sometimes among them.
  #payers(p: Peer, i: number, stranger = false): MemberId[] {
    const known = p.members()
    const count = Math.min(1 + ((i >> 10) % 3), Math.max(known.length, 1))
    const chosen = Array.from({ length: count }, (_, k) => at(known, i + k) ?? p.member)
    const distinct = [...new Set(chosen)]
    if (stranger && i % 2 === 0) distinct[distinct.length - 1] = STRANGER
    return [...new Set(distinct)]
  }

  // Uneven amounts in proportion to `weights`, each at least one unit, summing to the amount.
  #paid(amountMinor: number, who: readonly MemberId[], weights: readonly number[]): Payer[] {
    const n = Math.min(who.length, amountMinor)
    const ws = who.slice(0, n).map((_, k) => Math.max(1, weights[k] ?? 1))
    const total = ws.reduce((a, b) => a + b, 0)
    const amounts = ws.map((w) => Math.max(1, Math.floor((amountMinor * w) / total)))
    const rest = amountMinor - amounts.slice(0, -1).reduce((a, b) => a + b, 0)
    if (rest < 1) return [{ member: who[0] ?? STRANGER, amountMinor }]
    amounts[n - 1] = rest
    // In member order, as the Replica writes them.
    return payersOf(
      amountMinor,
      who.slice(0, n).map((member, k) => ({ member, amountMinor: amounts[k] ?? 0 })),
    )
  }

  #fresh(p: Peer, amountMinor: number, i: number, stranger = false): Payer[] {
    return this.#paid(amountMinor, this.#payers(p, i, stranger), [1 + (i % 5), 1 + ((i >> 3) % 5), 1 + ((i >> 6) % 5)])
  }

  #words(i: number): Values['words'] {
    return { description: at(this.palette.words, i) ?? '', date: DATE }
  }

  #amount(i: number): number {
    return at(this.palette.amounts, i) ?? 1
  }

  // An amount other than what p sees and than `avoid`, so a compound step is not a no-op
  // and its two rival edits differ.
  #differing(p: Peer, id: ExpenseId, i: number, avoid: number | null = null): number {
    const seen = p.values(id)?.money.amountMinor
    return at(
      this.palette.amounts.filter((a) => a !== seen && a !== avoid),
      i,
    ) ?? this.#amount(i)
  }

  #edit(p: Peer, id: ExpenseId, change: Edit, amountMinor?: number): void {
    // A draft refuses a removed or contested expense before it reads the values.
    const base = p.values(id) ?? { money: this.#money(p, 1, [{ member: p.member, amountMinor: 1 }], [p.member], 'EUR'), words: this.#words(0) }
    amountMinor ??= change.amount === null ? base.money.amountMinor : this.#amount(change.amount)
    // New payers, or the same payers in the same proportions at the new amount.
    const payers =
      change.payer !== null
        ? this.#fresh(p, amountMinor, change.payer)
        : amountMinor === base.money.amountMinor
          ? base.money.payers
          : this.#paid(
              amountMinor,
              base.money.payers.map((x) => x.member),
              base.money.payers.map((x) => x.amountMinor),
            )
    const money =
      amountMinor === base.money.amountMinor
        ? { ...base.money, payers }
        : this.#money(
            p,
            amountMinor,
            payers,
            base.money.split.shares.map((s) => s.member),
            base.money.currency,
            // A new amount is converted at the editor's own rate: rival edits can differ in rate alone.
            base.money.rate && this.#rate(p, base.money.rate.to),
          )
    const words = change.words === null ? base.words : this.#words(change.words)
    this.#write(p, draftEdit(p.records(id), id, { money, words }))
  }

  #restore(p: Peer, id: ExpenseId, amountMinor: number, words: number): void {
    this.#write(p, draftRestore(p.records(id), id, { money: this.#money(p, amountMinor, this.#fresh(p, amountMinor, words), p.members(), p.currency()), words: this.#words(words) }))
    this.stats.restored++
  }

  #apply(op: Op, p: Peer): Outcome {
    switch (op.t) {
      case 'add': {
        const known = p.members()
        const chosen = known.filter((_, i) => ((op.among >> i) & 1) === 1)
        const among = [...(chosen.length > 0 ? chosen : known), ...(op.stranger ? [STRANGER] : [])]
        const amountMinor = this.#amount(op.amount)
        const currency = op.foreign ? 'USD' : op.abroad ? 'CHF' : p.currency()
        const rate = !op.foreign && op.abroad ? this.#rate(p, p.currency()) : undefined
        const id = `e-${p.replica}:${p.nextSeq}`
        this.#write(p, draftAdd(id, { money: this.#money(p, amountMinor, this.#fresh(p, amountMinor, op.payer, op.stranger), among, currency, rate), words: this.#words(op.words) }))
        return 'applied'
      }
      case 'edit':
        this.#edit(p, this.#target(p, op.e), op.change)
        return 'applied'
      case 'remove': {
        const id = this.#target(p, op.e)
        this.#write(p, draftRemove(p.records(id), id))
        return 'applied'
      }
      case 'restore':
        this.#restore(p, this.#target(p, op.e), this.#amount(op.amount), op.words)
        return 'applied'
      case 'resolve': {
        const id = this.#target(p, op.e)
        const e = p.expense(id)
        const choice = op.side === null ? e?.removal : at(e?.sides ?? [], op.side)?.choose
        if (choice === undefined || choice === null) throw new ExpenseError('stale-view')
        this.#write(p, draftResolve(p.records(id), choice))
        this.stats.resolved++
        return 'applied'
      }
      case 'member':
        this.#write(p, { type: 'member.add', memberId: `m-${p.replica}-${p.nextSeq}`, name: at(NAMES, op.name) ?? 'Someone' })
        return 'applied'
      case 'rename': {
        // Two members only, so renames of one member are concurrent often enough to test.
        const memberId = at(p.members().slice(0, 2), op.m)
        if (memberId === undefined) return 'refused'
        this.#write(p, { type: 'member.rename', memberId, name: at(NAMES, op.name) ?? 'Someone' })
        return 'applied'
      }
      case 'join': {
        const q = this.#peer(op.q)
        // A joining phone has caught up with everything the server held, the invite included.
        if (q !== p && !this.connected(p, q)) return 'blocked'
        const tokenHash = [...`${p.replica}:${p.nextSeq}`].map((c) => c.charCodeAt(0).toString(16)).join('').padEnd(64, '0').slice(0, 64)
        this.#write(p, { type: 'invite.create', memberId: q.member, tokenHash })
        if (op.unopened) return 'applied'
        if (q !== p) deliver(p, q, Number.POSITIVE_INFINITY, op.name)
        for (let phone = 0; phone < (op.twice ? 2 : 1); phone++) {
          // A decodable key, so its device id can be named by a removal.
          const key = `k${q.replica}x${q.nextSeq}`
          this.#write(q, { type: 'device.bind', memberId: q.member, devicePublicKey: key.padEnd(Math.ceil(key.length / 4) * 4, 'A'), invite: tokenHash })
          if (!op.keep) this.#write(q, { type: 'member.rename', memberId: q.member, name: at(NAMES, op.name + phone) ?? 'Someone' })
        }
        return 'applied'
      }
      case 'remove-phone': {
        const bindsOf = (x: Peer) => x.set.records().filter((r) => r.body.type === 'device.bind' && typeof r.body.devicePublicKey === 'string' && (r.body.memberId === x.member) !== op.other)
        // Few peers hold a phone of their own member, so the first from p on that does.
        const writer = [...this.peers.slice(op.p % this.peers.length), ...this.peers].find((x) => bindsOf(x).length > 0)
        const key = writer === undefined ? undefined : at(bindsOf(writer), op.pick)?.body.devicePublicKey
        if (writer === undefined || typeof key !== 'string') return 'refused'
        this.#write(writer, { type: 'device.revoke', deviceId: deviceIdOf(fromBase64Url(key) ?? new Uint8Array()) })
        return 'applied'
      }
      case 'revoke-invite': {
        const held = p.set.records()
        const used = new Set(held.filter((r) => r.body.type === 'device.bind').map((r) => r.body.invite))
        const hash = at(held.filter((r) => r.body.type === 'invite.create' && (!op.unused || !used.has(r.body.tokenHash))), op.pick)?.body.tokenHash
        if (typeof hash !== 'string') return 'refused'
        this.#write(p, { type: 'invite.revoke', tokenHash: hash })
        return 'applied'
      }
      case 'currency':
        this.#write(p, { type: 'group.meta', name: 'Flat 4', currency: op.foreign ? 'GBP' : 'EUR' })
        return 'applied'
      case 'merged-contest': {
        const q = this.#peer(op.q)
        const id = this.#target(p, op.e)
        // Any step may be refused, q may not hold the expense, and p and q may be one peer.
        const amountOnly = { amount: null, words: null, payer: null }
        attempt(() => this.#edit(p, id, { ...amountOnly, words: op.words }))
        if (q.records(id).length > 0) attempt(() => this.#edit(q, id, amountOnly, this.#differing(q, id, op.amount)))
        this.#link(p, q, op.e)
        const ours = this.#differing(p, id, op.other)
        attempt(() => this.#edit(p, id, amountOnly, ours))
        if (q.records(id).length > 0) attempt(() => this.#edit(q, id, amountOnly, this.#differing(q, id, op.amount, ours)))
        return 'applied'
      }
      case 'agree': {
        const q = this.#peer(op.q)
        const r = this.#peer(op.r)
        const id = this.#target(p, op.e)
        const amountOnly = { amount: null, words: null, payer: null }
        const agreed = this.#differing(p, id, op.amount)
        attempt(() => this.#edit(p, id, amountOnly, agreed))
        if (q.records(id).length > 0) attempt(() => this.#edit(q, id, amountOnly, agreed))
        this.#link(p, r, op.e)
        if (r.records(id).length > 0) attempt(() => this.#edit(r, id, amountOnly, this.#differing(r, id, op.other)))
        this.#link(p, q, op.e + 1)
        if (q.records(id).length > 0) attempt(() => this.#edit(q, id, { ...amountOnly, words: op.words }))
        return 'applied'
      }
      case 'rival-restores': {
        const q = this.#peer(op.q)
        const id = this.#target(p, op.e)
        attempt(() => this.#write(p, draftRemove(p.records(id), id)))
        this.#link(p, q, op.e)
        const ours = this.#amount(op.amount)
        attempt(() => this.#restore(p, id, ours, op.words))
        if (q.records(id).length > 0) attempt(() => this.#restore(q, id, this.#differing(q, id, op.other, ours), op.words))
        return 'applied'
      }
      case 'claim': {
        const to = at(this.#others(p), op.to)
        if (to === undefined) return 'refused'
        this.#write(p, draftClaim(`pay-${p.replica}:${p.nextSeq}`, p.member, to, this.#payAmount(op.amount), ''))
        return 'applied'
      }
      case 'confirm': {
        const pay = this.#payment(p, op.pay, (x) => x.to === p.member && x.status === 'in-flight' && !x.held)
        this.#write(p, draftConfirm(p.paymentRecords(), p.member, pay.id))
        return 'applied'
      }
      case 'retract': {
        const pay = this.#payment(p, op.pay, (x) => x.from === p.member && x.status === 'in-flight' && !x.held)
        this.#write(p, draftRetract(p.paymentRecords(), p.member, pay.id))
        return 'applied'
      }
      case 'not-yet': {
        const pay = this.#payment(p, op.pay, (x) => x.to === p.member && x.kind === 'claim' && x.status === 'in-flight' && !x.held && !x.notArrived)
        this.#write(p, draftNotYet(p.paymentRecords(), p.member, pay.id))
        return 'applied'
      }
      case 'not-yet-round': {
        const q = this.#peer(op.q)
        if (q === p || p.member === q.member || !this.connected(p, q)) return 'blocked'
        const id = `pay-${p.replica}:${p.nextSeq}`
        this.#write(p, draftClaim(id, p.member, q.member, this.#payAmount(op.amount), ''))
        this.#link(p, q, op.amount)
        this.#write(q, draftNotYet(q.paymentRecords(), q.member, id))
        this.#link(p, q, op.amount + 1)
        if (op.arrived) this.#write(q, draftConfirm(q.paymentRecords(), q.member, id))
        else this.#write(p, draftRetract(p.paymentRecords(), p.member, id))
        return 'applied'
      }
      case 'reopen': {
        const pay = this.#payment(p, op.pay, (x) => (x.from === p.member || x.to === p.member) && x.status === 'confirmed' && !x.held)
        this.#write(p, draftRequestReopen(p.paymentRecords(), p.member, pay.id, `req-${p.replica}:${p.nextSeq}`, ''))
        return 'applied'
      }
      case 'answer': {
        const asked = p
          .payments()
          .filter((x) => x.status === 'confirmed' && (x.from === p.member || x.to === p.member))
          .flatMap((x) => x.reopen.filter((q) => q.by !== p.member))
        const request = at(asked, op.req)
        if (request === undefined) return 'refused'
        this.#write(p, draftAnswerReopen(p.paymentRecords(), p.member, request.id, op.accept))
        return 'applied'
      }
      case 'withdraw': {
        const mine = p
          .payments()
          .flatMap((x) => x.reopen)
          .filter((q) => q.by === p.member && q.answer === 'pending')
        const request = at(mine, op.req)
        if (request === undefined) return 'refused'
        this.#write(p, draftWithdrawReopen(p.paymentRecords(), p.member, request.id))
        return 'applied'
      }
      case 'race': {
        const q = this.#peer(op.q)
        if (q === p || !this.connected(p, q)) return 'blocked'
        const id = `pay-${p.replica}:${p.nextSeq}`
        this.#write(p, draftClaim(id, p.member, q.member, this.#payAmount(op.amount), ''))
        deliver(p, q, Number.POSITIVE_INFINITY, op.amount)
        this.#write(q, draftConfirm(q.paymentRecords(), q.member, id))
        this.#write(p, draftRetract(p.paymentRecords(), p.member, id))
        return 'applied'
      }
      case 'reopen-round': {
        const q = this.#peer(op.q)
        if (q === p || !this.connected(p, q)) return 'blocked'
        const id = `pay-${(op.recorded ? q : p).replica}:${(op.recorded ? q : p).nextSeq}`
        if (op.recorded) this.#write(q, draftRecord(id, p.member, q.member, this.#payAmount(op.amount), ''))
        else {
          this.#write(p, draftClaim(id, p.member, q.member, this.#payAmount(op.amount), ''))
          this.#link(p, q, op.amount)
          this.#write(q, draftConfirm(q.paymentRecords(), q.member, id))
        }
        this.#link(p, q, op.amount + 1)
        const [asker, answerer] = op.payerAsks ? [p, q] : [q, p]
        const requestId = `req-${asker.replica}:${asker.nextSeq}`
        this.#write(asker, draftRequestReopen(asker.paymentRecords(), asker.member, id, requestId, ''))
        if (op.taken === 2) this.#write(asker, draftWithdrawReopen(asker.paymentRecords(), asker.member, requestId))
        this.#link(p, q, op.amount + 2)
        if (op.taken === 3) this.#write(asker, draftWithdrawReopen(asker.paymentRecords(), asker.member, requestId))
        if (op.taken !== 2) this.#write(answerer, draftAnswerReopen(answerer.paymentRecords(), answerer.member, requestId, op.accept))
        return 'applied'
      }
      case 'record': {
        const claimed = at(
          p.payments().filter((x) => x.kind === 'claim' && x.to === p.member && x.status === 'in-flight'),
          op.amount,
        )
        const [from, amountMinor] = op.seen && claimed !== undefined ? [claimed.from, claimed.amountMinor] : [at(this.#others(p), op.from), this.#payAmount(op.amount)]
        if (from === undefined) return 'refused'
        this.#write(p, draftRecord(`pay-${p.replica}:${p.nextSeq}`, from, p.member, amountMinor, ''))
        return 'applied'
      }
      case 'duplicate': {
        const q = this.#peer(op.q)
        if (q === p) return 'blocked'
        this.#duplicate(p, q, op.amount, op.differ)
        this.#link(p, q, op.amount)
        return 'applied'
      }
      case 'decide': {
        const open = p.payments().flatMap((x) => (x.kind === 'claim' ? x.duplicates.filter((d) => d.decision === 'contested') : []))
        const question = at(open, op.pick)
        const handle = question?.[op.same ? 'same' : 'two']
        if (question === undefined || handle === undefined || handle === null) return 'refused'
        this.#write(p, draftDecideDuplicate(p.paymentRecords(), handle))
        if (op.redecide) {
          this.stats.forged.push(`${p.replica}:${p.nextSeq}`)
          this.#write(p, { type: 'payment.duplicate', claim: question.claim, record: question.record, same: !op.same })
        }
        return 'applied'
      }
      case 'rival-decisions': {
        const q = this.#peer(op.q)
        if (q === p || !this.connected(p, q)) return 'blocked'
        const [claimId, recordId] = this.#duplicate(p, q, op.amount, false)
        this.#link(p, q, op.amount)
        for (const [who, same] of [
          [p, op.same],
          [q, !op.same],
        ] as const) {
          const handle = who.payments().find((x) => x.id === claimId)?.duplicates.find((d) => d.record === recordId)?.[same ? 'same' : 'two']
          if (handle === undefined || handle === null) throw new Error('rival-decisions: no handle')
          this.#write(who, draftDecideDuplicate(who.paymentRecords(), handle))
        }
        return 'applied'
      }
      case 'forge': {
        const pay = at(p.payments(), op.pay)
        if (pay === undefined) return 'refused'
        const party = p.member === pay.from || p.member === pay.to
        const forged = [
          // A confirm by anyone but the payee.
          p.member !== pay.to ? { type: 'payment.confirm', paymentId: pay.id } : undefined,
          // A retract by anyone but the payer, or by the payer after seeing a confirm.
          p.member !== pay.from || pay.status === 'confirmed' ? { type: 'payment.retract', paymentId: pay.id } : undefined,
          // A not-yet by anyone but the payee.
          p.member !== pay.to ? { type: 'payment.notyet', paymentId: pay.id } : undefined,
          // A reopen request by a stranger, or by a party before the payment was confirmed.
          !party || pay.status === 'in-flight' ? { type: 'reopen.request', paymentId: pay.id, requestId: `forged-${p.replica}:${p.nextSeq}`, note: '' } : undefined,
          // An answer by the asker, or by a stranger.
          pay.reopen.filter((q) => q.by === p.member || !party).map((q) => ({ type: 'reopen.answer', requestId: q.id, accept: true }))[0],
          // A withdraw by anyone but the asker.
          pay.reopen.filter((q) => q.by !== p.member).map((q) => ({ type: 'reopen.withdraw', requestId: q.id }))[0],
          // A claim in someone else's name.
          { type: 'payment.claim', paymentId: `forged-${p.replica}:${p.nextSeq}`, from: pay.to === p.member ? pay.from : pay.to, to: p.member, amountMinor: 100, note: '' },
          // A record by someone other than the payee it names.
          { type: 'payment.record', paymentId: `forged-${p.replica}:${p.nextSeq}`, from: p.member, to: pay.to === p.member ? pay.from : pay.to, amountMinor: 100, note: '' },
          // A decision written having seen the question decided.
          pay.duplicates.filter((d) => d.decision !== 'contested').map((d) => ({ type: 'payment.duplicate', claim: d.claim, record: d.record, same: d.decision !== 'same' }))[0],
        ]
        const body = at(forged, op.kind)
        if (body === undefined) return 'refused'
        this.stats.forged.push(`${p.replica}:${p.nextSeq}`)
        this.#write(p, body)
        return 'applied'
      }
      case 'link': {
        const q = this.#peer(op.q)
        if (!this.connected(p, q)) return 'blocked'
        this.#link(p, q, op.seed)
        return 'applied'
      }
      case 'deliver': {
        const q = this.#peer(op.q)
        if (!this.connected(p, q)) return 'blocked'
        deliver(q, p, op.limit, op.seed)
        return 'applied'
      }
      case 'gossip':
        for (const q of shuffled(this.peers, op.seed)) this.#link(p, q, op.seed)
        return 'applied'
      case 'split': {
        let s = op.seed >>> 0
        this.#side = this.peers.map(() => {
          s = (Math.imul(s, 1664525) + 1013904223) >>> 0
          return (s >>> 16) % op.parts
        })
        this.#writersThisSplit = new Set()
        return 'applied'
      }
      case 'heal':
        this.#side = this.peers.map(() => 0)
        return 'applied'
    }
  }
}
