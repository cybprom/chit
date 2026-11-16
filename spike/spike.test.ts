// Three peers, random operations, random delivery order. Every run must end with
// byte-identical views. Prints how often each shape from ADR-0003's amendment occurred.
//
//   pnpm tsx spike/spike.test.ts [runs] [seed]

import fc from 'fast-check'
import { ALL, GROUPS, Peer, Refused, canon, inPast, isVersion, key, resolve, valueOf, world } from './spike.ts'
import type { Group, Rec, Resolved, Version, View } from './spike.ts'

const AMOUNTS = [12000, 15000, 18000]
const WORDS = ['Dinner', "Dinner at Luca's", 'Supper']
const HOUR = 3_600_000

type Change = { amount: number | null; words: number | null }
type Op =
  | { t: 'add'; p: number; amount: number; words: number; payer: number; among: number }
  | { t: 'edit'; p: number; e: number; change: Change }
  | { t: 'restore'; p: number; e: number; change: Change | null }
  | { t: 'remove'; p: number; e: number }
  | { t: 'resolve'; p: number; e: number; side: number | null }
  | { t: 'claim'; p: number; to: number; amount: number }
  | { t: 'confirm'; p: number; i: number }
  | { t: 'sync'; p: number; q: number }
  | { t: 'deliver'; p: number; q: number; limit: number; seed: number }

const peer = fc.nat(2)
const amount = fc.nat(AMOUNTS.length - 1)
const words = fc.nat(WORDS.length - 1)
// Mostly one group at a time, so concurrent edits merge as often as they clash.
const change: fc.Arbitrary<Change> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ amount, words: fc.constant(null) }) },
  { weight: 4, arbitrary: fc.record({ amount: fc.constant(null), words }) },
  { weight: 1, arbitrary: fc.record({ amount, words }) },
)
const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 1, arbitrary: fc.record({ t: fc.constant('add' as const), p: peer, amount, words, payer: peer, among: fc.integer({ min: 1, max: 7 }) }) },
  { weight: 9, arbitrary: fc.record({ t: fc.constant('edit' as const), p: peer, e: fc.nat(3), change }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('restore' as const), p: peer, e: fc.nat(3), change: fc.option(change) }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant('remove' as const), p: peer, e: fc.nat(3) }) },
  { weight: 6, arbitrary: fc.record({ t: fc.constant('resolve' as const), p: peer, e: fc.nat(3), side: fc.option(fc.nat(2), { freq: 2 }) }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('claim' as const), p: peer, to: peer, amount }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('confirm' as const), p: peer, i: fc.nat(3) }) },
  { weight: 5, arbitrary: fc.record({ t: fc.constant('sync' as const), p: peer, q: peer }) },
  { weight: 5, arbitrary: fc.record({ t: fc.constant('deliver' as const), p: peer, q: peer, limit: fc.integer({ min: 1, max: 4 }), seed: fc.nat() }) },
)
const skew = fc.integer({ min: -12, max: 12 }).map((h) => h * HOUR)
const runArb = fc.record({
  ops: fc.array(opArb, { minLength: 8, maxLength: 60, size: 'max' }),
  skews: fc.tuple(skew, skew, skew),
  otherSkews: fc.tuple(skew, skew, skew),
  finalSeed: fc.nat(),
})

// ---------- delivery ----------

function shuffled<T>(xs: T[], seed: number): T[] {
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

// Offers records in a random order. Ones the receiver cannot take yet are offered again.
function deliver(from: Peer, to: Peer, limit: number, seed: number, tally: Tally): void {
  let pending = shuffled(from.missingFrom(to), seed)
  let sent = 0
  for (let progress = true; progress && sent < limit; ) {
    progress = false
    const next: Rec[] = []
    for (const r of pending) {
      if (sent < limit && to.ingest(r)) {
        sent++
        progress = true
      } else {
        if (sent < limit) tally.declined++
        next.push(r)
      }
    }
    pending = next
  }
}

// ---------- what was generated ----------

const SHAPES = [
  'a. concurrent removals of one expense',
  'b. concurrent identical edits to one group',
  'c. merged silently, then contested on top of both heads',
  'd. two different resolutions of one contest',
  'e. money contested while a concurrent words edit merges',
  'a removed expense restored',
  'a contested expense at the end of the run',
  'a late expense landing after a confirmed payment',
  'a confirm from someone who is not the payee, ignored',
  'a contested expense whose interim value is "removed"',
  'two different restores of one removal',
] as const
type Shape = (typeof SHAPES)[number]
type Tally = { shapes: Set<Shape>; declined: number; refused: number; applied: number }

function expect(ok: boolean, what: string): void {
  if (!ok) throw new Error(`expectation failed: ${what}`)
}

const concurrent = (a: Version, b: Version) => !inPast(a.dot, b) && !inPast(b.dot, a)
const changes = (v: Version, g: Group) => v.body.type === 'expense.remove' || key(v.body.stamps[g]) === key(v.dot)
const stateOf = (r: Resolved, g: Group) => (r.state.status === 'live' ? canon(r.state[g]) : 'removed')

function graphs(recs: Rec[]): Version[][] {
  const by = new Map<string, Version[]>()
  for (const r of recs) if (isVersion(r)) by.set(r.body.expenseId, [...(by.get(r.body.expenseId) ?? []), r])
  return [...by.values()]
}

// Shapes a to d are pairs of concurrent versions. Where both authors had seen exactly the
// same graph, the amendment says what the pair must fold to, and that is checked.
function classifyPairs(recs: Rec[], tally: Tally): void {
  for (const vs of graphs(recs)) {
    for (const a of vs) {
      for (const b of vs) {
        if (key(a.dot) >= key(b.dot) || !concurrent(a, b)) continue
        const past = vs.filter((v) => inPast(v.dot, a))
        const samePast = canon(past.map((v) => key(v.dot)).sort()) === canon(vs.filter((v) => inPast(v.dot, b)).map((v) => key(v.dot)).sort())
        const before = resolve(past)
        const after = samePast ? resolve([...past, a, b]) : null
        const same = GROUPS.filter((g) => changes(a, g) && changes(b, g) && valueOf(a, g) === valueOf(b, g))
        const differ = GROUPS.some((g) => changes(a, g) && changes(b, g) && valueOf(a, g) !== valueOf(b, g))
        const interimHeld = (r: Resolved) => r.contested.length > 0 && r.open.every((g) => stateOf(r, g) === stateOf(before, g))

        if (a.body.type === 'expense.remove' && b.body.type === 'expense.remove') {
          tally.shapes.add(SHAPES[0])
          if (after) expect(after.state.status === 'removed' && after.contested.length === 0, 'concurrent removals are a removal')
        }
        if (a.body.type === 'expense.rev' && b.body.type === 'expense.rev' && same.length > 0) {
          tally.shapes.add(SHAPES[1])
          if (after) expect(same.every((g) => !after.contested.includes(g)), 'identical concurrent edits are not contested')
          // Seed 584103811: the other group can be contested at an interim value of "removed",
          // and an expense is removed as a whole. The agreed group is then decided but not shown.
          if (after) expect(same.every((g) => after.open.includes(g) || after.state.status === 'removed' || stateOf(after, g) === valueOf(a, g)), 'identical concurrent edits take effect')
        }
        if (samePast && differ && before.heads.length > 1 && before.contested.length === 0) {
          tally.shapes.add(SHAPES[2])
          if (after) expect(interimHeld(after), 'contested on a merged state counts the merged state')
        }
        if (samePast && differ && before.contested.length === 0 && before.state.status === 'removed') {
          tally.shapes.add(SHAPES[10])
          if (after) expect(interimHeld(after) && after.state.status === 'removed', 'different restores of a removal everyone saw count as removed')
        }
        if (samePast && differ && before.contested.length > 0) {
          tally.shapes.add(SHAPES[3])
          if (after) expect(interimHeld(after), 'different resolutions keep the interim value of the contest they resolved')
        }
      }
    }
  }
}

function classifyState(recs: Rec[], tally: Tally, atEnd: boolean): void {
  for (const vs of graphs(recs)) {
    const r = resolve(vs)
    // Otherwise it would show an interim value with nothing for anyone to resolve.
    expect(r.open.length === 0 || r.contested.length > 0, 'only a contested expense shows an interim value')
    if (r.contested.length === 0) continue
    if (r.state.status === 'removed') tally.shapes.add(SHAPES[9])
    if (atEnd) tally.shapes.add(SHAPES[6])
    const w = r.state.status === 'live' ? r.state.stamps.words : null
    const heads = vs.filter((v) => r.heads.some((h) => key(h) === key(v.dot)))
    if (w && canon(r.open) === canon(['money']) && heads.some((h) => key(h.dot) !== key(w) && !inPast(w, h))) tally.shapes.add(SHAPES[4])
  }
}

function classifyView(v: View, recs: Rec[], tally: Tally): void {
  if (v.payments.some((p) => p.status === 'confirmed' && p.after.length > 0)) tally.shapes.add(SHAPES[7])
  for (const p of v.payments) {
    const strangers = recs.filter((r) => r.body.type === 'payment.confirm' && r.body.paymentId === p.id && r.author !== p.to)
    const payee = recs.some((r) => r.body.type === 'payment.confirm' && r.body.paymentId === p.id && r.author === p.to)
    if (strangers.length > 0) tally.shapes.add(SHAPES[8])
    expect((p.status === 'confirmed') === payee, 'a payment is confirmed iff its payee confirmed it')
  }
}

// ---------- one run ----------

function apply(op: Op, peers: Peer[], tally: Tally): void {
  const p = peers[op.p] ?? peers[0]
  if (!p) return
  const pick = <T>(xs: T[], i: number): T => {
    const x = xs[i % Math.max(xs.length, 1)]
    if (x === undefined) throw new Refused('nothing there yet')
    return x
  }
  const expense = (i: number) => pick(p.view().expenses, i).id
  const edit = (c: Change) => ({
    ...(c.amount === null ? {} : { amountMinor: pick(AMOUNTS, c.amount) }),
    ...(c.words === null ? {} : { description: pick(WORDS, c.words) }),
  })
  switch (op.t) {
    case 'add':
      p.addExpense({ description: pick(WORDS, op.words), amountMinor: pick(AMOUNTS, op.amount), paidBy: pick(ALL, op.payer), among: ALL.filter((_, i) => (op.among >> i) & 1) })
      return
    case 'edit':
      return p.editExpense(expense(op.e), edit(op.change))
    case 'restore':
      p.restoreExpense(expense(op.e), op.change ? edit(op.change) : {})
      tally.shapes.add(SHAPES[5])
      return
    case 'remove':
      return p.removeExpense(expense(op.e))
    case 'resolve':
      return p.resolveExpense(expense(op.e), op.side ?? 'remove')
    case 'claim':
      p.claimPayment({ to: pick(ALL, op.to), amountMinor: pick(AMOUNTS, op.amount) / 4 })
      return
    case 'confirm':
      return p.confirmPayment(pick(p.view().payments, op.i).id)
    case 'sync':
      return deliverAll(p, pick(peers, op.q), op.p * 31 + op.q, tally)
    case 'deliver':
      return deliver(pick(peers, op.q), p, op.limit, op.seed, tally)
  }
}

function deliverAll(a: Peer, b: Peer, seed: number, tally: Tally): void {
  deliver(a, b, Infinity, seed, tally)
  deliver(b, a, Infinity, seed + 1, tally)
}

function run(ops: Op[], skews: [number, number, number], finalSeed: number, tally: Tally): string {
  const w = world(skews)
  const peers = [w.maya, w.theo, w.sam]
  w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
  deliverAll(w.maya, w.theo, 1, tally)
  deliverAll(w.maya, w.sam, 2, tally)

  for (const op of ops) {
    try {
      apply(op, peers, tally)
      tally.applied++
    } catch (e) {
      if (!(e instanceof Refused)) throw e
      tally.refused++
    }
    // Every peer can fold whatever it holds, mid-sync included.
    for (const p of peers) {
      const v = p.view()
      expect(v.balances.reduce((n, b) => n + b.netMinor, 0) === 0, 'net balances sum to zero')
      classifyState(p.records(), tally, false)
    }
  }

  const pairs = shuffled([[0, 1], [1, 2], [2, 0], [1, 0], [2, 1], [0, 2]], finalSeed)
  for (let round = 0; round < 3; round++) {
    for (const [i, j] of pairs) {
      const a = peers[i ?? 0]
      const b = peers[j ?? 0]
      if (a && b) deliver(a, b, Infinity, finalSeed + round, tally)
    }
  }

  const views = peers.map((p) => JSON.stringify(p.view()))
  expect(views[1] === views[0] && views[2] === views[0], 'all three peers hold byte-identical views')
  expect(peers.every((p) => p.records().length === w.maya.records().length), 'all three peers hold every record')
  const recs = w.maya.records()
  classifyPairs(recs, tally)
  classifyState(recs, tally, true)
  classifyView(w.maya.view(), recs, tally)
  return views[0] ?? ''
}

// ---------- the property ----------

const argv = (globalThis as { process?: { argv?: string[] } }).process?.argv ?? []
const numRuns = Number(argv[2] ?? 10_000)
const seed = argv[3] === undefined ? undefined : Number(argv[3])

const counts = new Map<Shape, number>(SHAPES.map((s) => [s, 0]))
const totals = { runs: 0, applied: 0, refused: 0, declined: 0 }

fc.assert(
  fc.property(runArb, ({ ops, skews, otherSkews, finalSeed }) => {
    const tally: Tally = { shapes: new Set(), declined: 0, refused: 0, applied: 0 }
    const view = run(ops, skews, finalSeed, tally)
    // Same operations, different clocks, different final delivery order: same bytes.
    const again = run(ops, otherSkews, finalSeed + 7, { shapes: new Set(), declined: 0, refused: 0, applied: 0 })
    expect(view === again, 'the view does not depend on any wall clock')
    totals.runs++
    totals.applied += tally.applied
    totals.refused += tally.refused
    totals.declined += tally.declined
    for (const s of tally.shapes) counts.set(s, (counts.get(s) ?? 0) + 1)
  }),
  { numRuns, ...(seed === undefined ? {} : { seed }) },
)

console.log(`${totals.runs} runs, all byte-identical across three peers and across two sets of clocks`)
console.log(`${totals.applied} operations applied, ${totals.refused} refused by the API, ${totals.declined} deliveries declined until their past arrived`)
console.log('\nruns in which each shape occurred:')
for (const s of SHAPES) console.log(`  ${String(counts.get(s) ?? 0).padStart(6)}  ${s}`)
if ([...counts.values()].some((n) => n === 0)) throw new Error('a shape never occurred, so it was not tested')
