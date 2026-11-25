// One convergence run. Any interleaving converges to the same View, byte for byte (I3,
// I4, I17), and on every peer after every operation no expense shows an interim value
// without a contest and no change is dropped unseen (ADR-0016). Framework-free, so the
// same code runs under vitest and under Hermes.
import { compareText, concurrent, type Dot, inPast } from '../src/clock.ts'
import { foldBalances } from '../src/fold/balances.ts'
import { barrierOf } from '../src/fold/payments.ts'
import { expenseGraph, GROUPS, type Group } from '../src/fold/expenses.ts'
import { fold, type View } from '../src/fold/index.ts'
import { type FoldRecord, sameContent } from '../src/record.ts'
import { deliver, MAX_PEERS, type Op, Peer, World } from './workload.ts'

export const SHAPES = [
  'more than three peers',
  'six peers',
  'writes on both sides of a partition',
  'a plain contest: one head, then two versions that differ',
  'merged, then contested on top of both heads',
  'two agreeing current changes, then one is built on',
  'one of two agreeing changes built on, the other overtaken unseen',
  'two different restores of one removal',
  'two different resolutions of one contest',
  'a contested expense whose interim value is "removed"',
  'more than two heads',
  'a contest resolved',
  'a removed expense restored',
  'an expense uncounted: foreign currency',
  'an expense uncounted: unknown member',
  'an expense uncounted: a payer not a member',
  'an expense paid by two people',
  'an expense paid by three people',
  'several payers, shares that do not divide across them',
  'concurrent renames of one member',
  'a contested expense at the end of the run',
  'a payment confirmed',
  'a payment retracted, nobody confirming',
  'a retract and a confirm concurrent',
  'a reopen request still unanswered',
  'a reopen accepted',
  'a reopen declined',
  'a forged payment record, ignored',
  'an expense version inside a confirmed payment',
  'an expense version after a confirmed payment, older by its clock than the claim',
] as const
export type Shape = (typeof SHAPES)[number]

export type Tally = { shapes: Set<Shape>; applied: number; refused: number; blocked: number; records: number; versions: number }

export class Violation extends Error {}

const must = (holds: boolean, what: string): void => {
  if (!holds) throw new Violation(what)
}

const keyOf = (dot: Dot): string => `${dot.replica}:${dot.seq}`
type Version = FoldRecord
const changes = (v: Version, g: Group): boolean => v.body.type === 'expense.remove' || Object.hasOwn(v.body, g)
const setTo = (v: Version, g: Group): unknown => (v.body.type === 'expense.remove' ? null : v.body[g])
const unseenBy = (among: readonly Version[]): Version[] => among.filter((v) => !among.some((other) => inPast(v.dot, other)))

// Worked out from the records alone, not from the fold: every change to a group was seen
// by a later change to it or is one of the current ones, and they are contested iff they differ.
function expectNothingDropped(versions: readonly Version[], id: string, tally: Tally): void {
  const graph = expenseGraph(versions, id)
  if (graph === undefined) throw new Violation(`${id}: written but not in the fold`)
  for (const g of GROUPS) {
    const changers = versions.filter((v) => changes(v, g))
    const current = unseenBy(changers)
    must(sameContent(graph.current[g].map(keyOf), current.map((v) => keyOf(v.dot)).sort()), `${id}: ${g} current changes`)
    must(graph.contested.includes(g) === current.some((v) => !sameContent(setTo(v, g), setTo(current[0] ?? v, g))), `${id}: ${g} contested iff current changes differ`)
    for (const built of versions) {
      if (changes(built, g)) continue
      const under = unseenBy(changers.filter((v) => inPast(v.dot, built)))
      if (under.length < 2) continue
      tally.shapes.add('two agreeing current changes, then one is built on')
      const sees = (v: Version): number => under.filter((u) => inPast(u.dot, v)).length
      if (changers.some((v) => sees(v) > 0 && sees(v) < under.length)) tally.shapes.add('one of two agreeing changes built on, the other overtaken unseen')
    }
  }
}

const dotOf = (id: string): Dot => {
  const at = id.lastIndexOf(':')
  return { replica: id.slice(0, at), seq: Number(id.slice(at + 1)) }
}

// ADR-0004, worked out from the records rather than the fold: who may write each event,
// what status follows from them, where the barrier falls, and what the balances count.
function expectPaymentRules(peer: Peer, view: View, tally: Tally, forged: ReadonlySet<string>): void {
  const record = (id: string) => {
    const r = peer.set.get(dotOf(id))
    if (r === undefined) throw new Violation(`${id}: an event with no record`)
    return r
  }
  const known = new Set(view.members.map((m) => m.id))
  const expected = new Map(foldBalances(view.expenses, view.members, view.group).net.map((b) => [b.member, b.amountMinor]))
  const flight = new Map<string, number>()
  const versions = view.expenses.flatMap((e) => e.history.map((event) => event.id))
  for (const p of view.payments) {
    const [first, ...rest] = p.history
    must(first?.kind === 'claimed' && first.author === p.from && rest.every((e) => e.kind !== 'claimed'), `${p.id}: one claim, by the payer`)
    if (first === undefined) continue
    const claim = record(first.id)
    must(claim.body.amountMinor === p.amountMinor && claim.body.to === p.to, `${p.id}: the amount and payee are the claim's (I10)`)
    for (const e of p.history) {
      must(!forged.has(e.id), `${p.id}: a forged record counted`)
      must(e === first || inPast(claim.dot, record(e.id)), `${p.id}: ${e.kind} before the claim`)
      if (e.kind === 'confirmed') must(e.author === p.to, `${p.id}: confirmed by someone not the payee`)
      if (e.kind === 'retracted') must(e.author === p.from, `${p.id}: retracted by someone not the payer`)
      if (e.kind === 'reopen-requested') must(e.author === p.from || e.author === p.to, `${p.id}: reopen asked by a stranger`)
      if (e.kind === 'reopen-accepted' || e.kind === 'reopen-declined') {
        const asked = p.reopen.find((q) => q.id === record(e.id).body.requestId)
        must(asked !== undefined && asked.by !== e.author && (e.author === p.from || e.author === p.to), `${p.id}: answered by the asker or a stranger`)
      }
    }
    const confirms = p.history.filter((e) => e.kind === 'confirmed')
    const retracts = p.history.filter((e) => e.kind === 'retracted')
    for (const r of retracts) must(!confirms.some((c) => inPast(dotOf(c.id), record(r.id))), `${p.id}: a retract counted after a confirm its author had seen`)
    for (const q of p.history.filter((e) => e.kind === 'reopen-requested')) must(confirms.some((c) => inPast(dotOf(c.id), record(q.id))), `${p.id}: a reopen asked before any confirm`)
    const reopened = p.reopen.some((q) => q.answer === 'accepted')
    const status = retracts.length > 0 || reopened ? 'void' : confirms.length > 0 ? 'confirmed' : 'in-flight'
    must(p.status === status, `${p.id}: status ${p.status}, the events say ${status}`)
    const inside = barrierOf(peer.set.records(), view.expenses, p.id) ?? []
    must(sameContent(inside, versions.filter((id) => inPast(dotOf(id), claim))), `${p.id}: inside is the claim's causal past`)

    if (p.status === 'confirmed') tally.shapes.add('a payment confirmed')
    if (retracts.some((r) => !confirms.some((c) => r.unseen.includes(c.id)))) tally.shapes.add('a payment retracted, nobody confirming')
    if (retracts.some((r) => confirms.some((c) => r.unseen.includes(c.id) && c.unseen.includes(r.id)))) tally.shapes.add('a retract and a confirm concurrent')
    if (p.reopen.some((q) => q.answer === 'pending')) tally.shapes.add('a reopen request still unanswered')
    if (reopened) tally.shapes.add('a reopen accepted')
    if (p.reopen.some((q) => q.answer === 'declined')) tally.shapes.add('a reopen declined')
    if (p.status === 'confirmed' && inside.length > 0) tally.shapes.add('an expense version inside a confirmed payment')
    if (p.status === 'confirmed' && versions.some((id) => !inside.includes(id) && record(id).wall < claim.wall)) tally.shapes.add('an expense version after a confirmed payment, older by its clock than the claim')

    if (p.status === 'void' || !known.has(p.from) || !known.has(p.to)) continue
    if (p.status === 'confirmed') {
      expected.set(p.from, (expected.get(p.from) ?? 0) + p.amountMinor)
      expected.set(p.to, (expected.get(p.to) ?? 0) - p.amountMinor)
    } else {
      const k = `${p.from} ${p.to}`
      flight.set(k, (flight.get(k) ?? 0) + p.amountMinor)
    }
  }
  must(sameContent(view.balances.net.map((b) => [b.member, b.amountMinor]), [...expected.entries()].sort(([a], [b]) => (a < b ? -1 : 1))), 'net is expenses plus confirmed payments')
  must(sameContent(view.balances.inFlight.map((d) => `${d.from} ${d.to} ${d.amountMinor}`), [...flight.entries()].map(([k, n]) => `${k} ${n}`).sort(compareText)), 'in flight is the unconfirmed claims, per direction')
  if (peer.set.records().some((r) => forged.has(`${r.dot.replica}:${r.dot.seq}`))) tally.shapes.add('a forged payment record, ignored')
}

// The required properties, on one peer's whole View.
function check(peer: Peer, view: View, tally: Tally, atEnd: boolean, forged: ReadonlySet<string> = new Set()): void {
  expectPaymentRules(peer, view, tally, forged)
  must(view.balances.net.reduce((sum, b) => sum + b.amountMinor, 0) === 0, 'net balances sum to zero (I8)')
  must(sameContent(view.expenses.map((e) => e.id), peer.expenseIds()), 'every expense written is in the view')
  for (const e of view.expenses) {
    must(e.interim.length === 0 || e.contested.length > 0, `${e.id}: interim value without a contest`)
    must(e.contested.every((g) => e.interim.includes(g)), `${e.id}: a contested group not counted at its interim value`)
    const versions = peer.records(e.id)
    expectNothingDropped(versions, e.id, tally)
    if (e.uncounted === 'foreign-currency') tally.shapes.add('an expense uncounted: foreign currency')
    if (e.uncounted === 'unknown-member') tally.shapes.add('an expense uncounted: unknown member')
    if (e.money !== null) {
      const { amountMinor, payers, split } = e.money
      if (e.uncounted === 'unknown-member' && payers.some((x) => !view.members.some((m) => m.id === x.member))) tally.shapes.add('an expense uncounted: a payer not a member')
      if (payers.length === 2) tally.shapes.add('an expense paid by two people')
      if (payers.length === 3) tally.shapes.add('an expense paid by three people')
      if (payers.length > 1 && split.shares.some((sh) => payers.some((x) => (sh.amountMinor * x.amountMinor) % amountMinor !== 0))) tally.shapes.add('several payers, shares that do not divide across them')
    }
    const graph = expenseGraph(versions, e.id)
    if (graph === undefined) continue
    if (graph.heads.length > 2) tally.shapes.add('more than two heads')
    if (e.contested.length === 0) continue
    if (atEnd) tally.shapes.add('a contested expense at the end of the run')
    if (e.status === 'removed') tally.shapes.add('a contested expense whose interim value is "removed"')
    const common = versions.filter((v) => graph.heads.every((h) => inPast(v.dot, h)))
    const merged = (expenseGraph(common, e.id)?.heads.length ?? 0) > 1
    tally.shapes.add(merged ? 'merged, then contested on top of both heads' : 'a plain contest: one head, then two versions that differ')
  }
}

// Concurrent pairs whose authors had seen exactly the same versions.
function classifyPairs(world: World, tally: Tally): void {
  const peer = world.peers[0]
  if (peer === undefined) return
  for (const id of peer.expenseIds()) {
    const vs = peer.records(id)
    tally.versions = Math.max(tally.versions, vs.length)
    for (const a of vs) {
      for (const b of vs) {
        if (keyOf(a.dot) >= keyOf(b.dot) || !concurrent(a, b)) continue
        const past = vs.filter((v) => inPast(v.dot, a))
        if (past.length !== vs.filter((v) => inPast(v.dot, b)).length || !past.every((v) => inPast(v.dot, b))) continue
        const differ = GROUPS.some((g) => changes(a, g) && changes(b, g) && !sameContent(setTo(a, g), setTo(b, g)))
        const before = expenseGraph(past, id)
        if (!differ || before === undefined) continue
        if (before.contested.length > 0) tally.shapes.add('two different resolutions of one contest')
        else if (before.state.status === 'removed' && a.body.type === 'expense.rev' && b.body.type === 'expense.rev') tally.shapes.add('two different restores of one removal')
      }
    }
  }
  const renames = peer.set.records().filter((r) => r.body.type === 'member.rename')
  if (renames.some((a) => renames.some((b) => a !== b && a.body.memberId === b.body.memberId && concurrent(a, b)))) tally.shapes.add('concurrent renames of one member')
}

// Returns the settled view's JSON.
export function run(count: number, ops: readonly Op[], settleSeed: number, tally: Tally): string {
  const world = new World(count)
  // A set only grows, so a peer whose size has not changed holds the same set, and the
  // fold is pure: its last view still stands and has been checked.
  const seen = world.peers.map(() => ({ size: -1, text: '' }))
  const checkAll = (atEnd: boolean): void => {
    const byVector = new Map<string, string>()
    world.peers.forEach((peer, i) => {
      const last = seen[i]
      if (last === undefined) return
      if (last.size !== peer.set.size) {
        const view = fold(peer.set)
        check(peer, view, tally, atEnd, new Set(world.stats.forged))
        last.size = peer.set.size
        last.text = JSON.stringify(view)
      }
      // Mid-run too: peers holding the same records show the same bytes.
      const vector = JSON.stringify(peer.set.vector())
      const other = byVector.get(vector)
      must(other === undefined || other === last.text, 'two peers with the same records show different views')
      byVector.set(vector, last.text)
    })
  }

  checkAll(false)
  for (const op of ops) {
    tally[world.apply(op)]++
    checkAll(false)
  }

  world.settle(settleSeed)
  for (const last of seen) last.size = -1
  checkAll(true)
  const [first, ...rest] = world.peers
  if (first === undefined) return ''
  for (const peer of rest) {
    must(sameContent(peer.set.vector(), first.set.vector()), 'settled peers hold different records')
    must(seen[world.peers.indexOf(peer)]?.text === seen[0]?.text, 'settled peers show different views')
  }
  // The fold reads the set, not the order it arrived in: one more set built from the
  // records in a random order shows the same bytes.
  const late = new Peer('late', 'm-late', 0)
  deliver(first, late, Number.POSITIVE_INFINITY, settleSeed + 1)
  must(late.set.size === first.set.size, 'a random delivery order did not complete')
  must(JSON.stringify(fold(late.set)) === seen[0]?.text, 'a set built in another order shows a different view')

  tally.records = Math.max(tally.records, first.set.size)
  if (world.stats.partitionedWrites) tally.shapes.add('writes on both sides of a partition')
  if (world.stats.resolved > 0) tally.shapes.add('a contest resolved')
  if (world.stats.restored > 0) tally.shapes.add('a removed expense restored')
  if (count > 3) tally.shapes.add('more than three peers')
  if (count === MAX_PEERS) tally.shapes.add('six peers')
  classifyPairs(world, tally)
  return seen[0]?.text ?? ''
}

export const newTally = (): Tally => ({ shapes: new Set(), applied: 0, refused: 0, blocked: 0, records: 0, versions: 0 })
