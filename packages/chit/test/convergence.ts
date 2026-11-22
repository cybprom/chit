// One convergence run. Any interleaving converges to the same View, byte for byte (I3,
// I4, I17), and on every peer after every operation no expense shows an interim value
// without a contest and no change is dropped unseen (ADR-0016). Framework-free, so the
// same code runs under vitest and under Hermes.
import { concurrent, type Dot, inPast } from '../src/clock.ts'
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

// The required properties, on one peer's whole View.
function check(peer: Peer, view: View, tally: Tally, atEnd: boolean): void {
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
        check(peer, view, tally, atEnd)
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
