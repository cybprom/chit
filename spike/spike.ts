// Spike: can a pure fold over a grow-only record set express the expense merge
// policy and the payment barrier, and converge? Three in-memory peers, fourteen scripted
// scenarios here, random interleavings in spike.test.ts.
// Deliberately ugly. See docs/decisions/0001, 0002, 0003, 0004.
//
//   pnpm tsx spike/spike.ts
//   pnpm tsx spike/spike.test.ts

// ---------- records, dots, version vectors ----------

type Dot = { replica: string; seq: number }
type VV = { [replica: string]: number }

type Share = { member: string; amountMinor: number }
type Money = { amountMinor: number; currency: string; paidBy: string; split: { kind: 'equal'; shares: Share[] } }
type Words = { description: string; date: string }
type Stamps = { money: Dot; words: Dot }

type MemberAdd = { type: 'member.add'; memberId: string; name: string }
type ExpenseRev = { type: 'expense.rev'; expenseId: string; money: Money; words: Words; stamps: Stamps }
type ExpenseRemove = { type: 'expense.remove'; expenseId: string; note: string }
type PaymentClaim = { type: 'payment.claim'; paymentId: string; from: string; to: string; amountMinor: number }
type PaymentConfirm = { type: 'payment.confirm'; paymentId: string }
type Body = MemberAdd | ExpenseRev | ExpenseRemove | PaymentClaim | PaymentConfirm

export type Rec = { dot: Dot; deps: VV; lamport: number; author: string; wall: number; body: Body }
// The fold's input has no wall clock, so no merge decision can read it.
export type FoldRec = Omit<Rec, 'wall'>
export type Version = FoldRec & { body: ExpenseRev | ExpenseRemove }

export const key = (d: Dot) => `${d.replica}:${d.seq}`
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const cmpDot = (a: Dot, b: Dot) => cmpStr(a.replica, b.replica) || a.seq - b.seq
export const inPast = (a: Dot, b: FoldRec) => a.seq <= (b.deps[a.replica] ?? 0)
export const isVersion = (r: FoldRec): r is Version => r.body.type === 'expense.rev' || r.body.type === 'expense.remove'

// ---------- the fold: a pure function of the set ----------

export type Group = 'money' | 'words'
export const GROUPS: Group[] = ['money', 'words']

type State = { status: 'live'; money: Money; words: Words; stamps: Stamps } | { status: 'removed' }
type Part<G extends Group> = { value: { money: Money; words: Words }[G]; stamp: Dot } | null
// contested: groups whose heads disagree. open: groups showing the interim value,
// which is what a resolution decides. parts: each group's value before they are joined.
export type Resolved = { heads: Dot[]; contested: Group[]; open: Group[]; state: State; parts: { money: Part<'money'>; words: Part<'words'> } }

// A removal counts as changing every group.
const stampOf = (v: Version, g: Group): Dot => (v.body.type === 'expense.remove' ? v.dot : v.body.stamps[g])

export function canon(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`
  if (typeof x === 'object' && x !== null) {
    const o = x as { [k: string]: unknown }
    return `{${Object.keys(o).sort(cmpStr).map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`
  }
  return JSON.stringify(x)
}
export const valueOf = (h: Version, g: Group): string => (h.body.type === 'expense.remove' ? 'removed' : canon(h.body[g]))

const concurrent = (a: Version, b: Version) => !inPast(a.dot, b) && !inPast(b.dot, a)

// `all` is the whole expense. It stays the same while `versions` shrinks to a common past.
export function resolve(versions: Version[], all: Version[] = versions): Resolved {
  const byKey = new Map(versions.map((v) => [key(v.dot), v]))
  // A head is a version no other version had seen.
  const heads = versions.filter((v) => !versions.some((w) => inPast(v.dot, w))).sort((a, b) => cmpDot(a.dot, b.dot))

  // Per group: the stamps across heads that no other stamp has seen, each with a head carrying it.
  const maximal = (g: Group): { stamp: Dot; head: Version }[] => {
    const carried = [...new Map(heads.map((h) => [key(stampOf(h, g)), { stamp: stampOf(h, g), head: h }])).values()]
    return carried
      .filter((s) => !carried.some((t) => key(t.stamp) !== key(s.stamp) && inPast(s.stamp, byKey.get(key(t.stamp)) ?? never())))
      .sort((a, b) => cmpDot(a.stamp, b.stamp))
  }
  const max = { money: maximal('money'), words: maximal('words') }

  // Agreement is not a conflict: contested only if the maximal stamps carry different values.
  const contested = GROUPS.filter((g) => new Set(max[g].map((m) => valueOf(m.head, g))).size > 1)
  const removed = (g: Group) => max[g].length > 0 && max[g].every((m) => m.head.body.type === 'expense.remove')
  // In a common past, a removal has not taken effect if a live version outside it is
  // concurrent: someone was contesting it and not every head had seen that (scenario 12).
  const challenged = (r: Version) => all.some((v) => v.body.type === 'expense.rev' && !byKey.has(key(v.dot)) && concurrent(v, r))
  const pending = (g: Group) => max[g].every((m) => challenged(m.head))
  // Nor has a removal that is one side of a contest among these heads.
  const open = GROUPS.filter((g) => contested.includes(g) || (removed(g) && (contested.length > 0 || pending(g))))

  // Interim: the fold of the versions every head had seen. Strictly smaller, so it terminates.
  const common = versions.filter((v) => heads.every((h) => inPast(v.dot, h)))
  const interim: State = open.length > 0 && common.length > 0 ? resolve(common, all).state : { status: 'removed' }

  const group = <G extends Group>(g: G): Part<G> => {
    if (open.includes(g)) return interim.status === 'live' ? { value: interim[g], stamp: interim.stamps[g] } : null
    const m = max[g][0] ?? never()
    return m.head.body.type === 'expense.remove' ? null : { value: m.head.body[g], stamp: m.stamp }
  }
  const money = group('money')
  const words = group('words')
  const state: State =
    money && words ? { status: 'live', money: money.value, words: words.value, stamps: { money: money.stamp, words: words.stamp } } : { status: 'removed' }
  return { heads: heads.map((h) => h.dot), contested, open, state, parts: { money, words } }
}

// sides: while contested, what each head holds. A resolution picks one by position.
type Side = 'removed' | { description: string; amountMinor: number }
type ExpenseView = {
  id: string
  status: 'live' | 'removed'
  contested: boolean
  contestedGroups: Group[]
  description: string | null
  amountMinor: number | null
  sides: Side[]
}
// inside / after: which side of the barrier each expense is on. Set once confirmed.
type PaymentView = {
  id: string
  from: string
  to: string
  amountMinor: number
  status: 'in flight' | 'confirmed'
  inside: string[]
  after: string[]
}
export type View = {
  members: { id: string; name: string }[]
  expenses: ExpenseView[]
  payments: PaymentView[]
  balances: { member: string; netMinor: number }[]
}

function fold(input: FoldRec[]): View {
  const recs = [...input].sort((a, b) => cmpDot(a.dot, b.dot))

  const names = new Map<string, string>()
  for (const r of recs) if (r.body.type === 'member.add' && !names.has(r.body.memberId)) names.set(r.body.memberId, r.body.name)
  const members = [...names.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => cmpStr(a.id, b.id))

  const graphs = new Map<string, Version[]>()
  for (const r of recs) if (isVersion(r)) graphs.set(r.body.expenseId, [...(graphs.get(r.body.expenseId) ?? []), r])

  const net = new Map(members.map((m) => [m.id, 0]))
  const add = (member: string, n: number) => net.set(member, (net.get(member) ?? 0) + n)

  const expenses: ExpenseView[] = []
  for (const id of [...graphs.keys()].sort(cmpStr)) {
    const versions = graphs.get(id) ?? never()
    const r = resolve(versions)
    const live = r.state.status === 'live' ? r.state : null
    const side = (h: Version): Side => (h.body.type === 'expense.remove' ? 'removed' : { description: h.body.words.description, amountMinor: h.body.money.amountMinor })
    expenses.push({
      id,
      status: r.state.status,
      contested: r.contested.length > 0,
      contestedGroups: r.contested,
      description: live ? live.words.description : null,
      amountMinor: live ? live.money.amountMinor : null,
      sides: r.contested.length > 0 ? r.heads.map((h) => side(versions.find((v) => key(v.dot) === key(h)) ?? never())) : [],
    })
    if (live) {
      add(live.money.paidBy, live.money.amountMinor)
      for (const s of live.money.split.shares) add(s.member, -s.amountMinor)
    }
  }

  // Validity comes from author. An invalid claim or confirm stays in the set and is ignored.
  const claims = new Map<string, { rec: FoldRec; body: PaymentClaim }>()
  for (const r of recs) {
    const b = r.body
    if (b.type !== 'payment.claim' || claims.has(b.paymentId)) continue
    const valid = r.author === b.from && b.from !== b.to && names.has(b.from) && names.has(b.to) && Number.isInteger(b.amountMinor) && b.amountMinor > 0
    if (valid) claims.set(b.paymentId, { rec: r, body: b })
  }
  const payments: PaymentView[] = []
  for (const id of [...claims.keys()].sort(cmpStr)) {
    const { rec: claim, body } = claims.get(id) ?? never()
    const confirmed = recs.some((r) => r.body.type === 'payment.confirm' && r.body.paymentId === id && r.author === body.to && inPast(claim.dot, r))
    // The barrier: inside iff the claim's author had seen the expense. It moves no number.
    const seen = (expenseId: string) => (graphs.get(expenseId) ?? never()).some((v) => inPast(v.dot, claim))
    const ids = confirmed ? expenses.map((e) => e.id) : []
    payments.push({
      id,
      from: body.from,
      to: body.to,
      amountMinor: body.amountMinor,
      status: confirmed ? 'confirmed' : 'in flight',
      inside: ids.filter(seen),
      after: ids.filter((e) => !seen(e)),
    })
    if (confirmed) {
      add(body.from, body.amountMinor)
      add(body.to, -body.amountMinor)
    }
  }

  const balances = [...net.entries()].map(([member, netMinor]) => ({ member, netMinor })).sort((a, b) => cmpStr(a.member, b.member))
  return { members, expenses, payments, balances }
}

// ---------- money: integer minor units only ----------

function equalSplit(amountMinor: number, among: string[]): Share[] {
  const ids = [...among].sort(cmpStr)
  const base = Math.floor(amountMinor / ids.length)
  const extra = amountMinor - base * ids.length
  return ids.map((member, i) => ({ member, amountMinor: base + (i < extra ? 1 : 0) }))
}

// ---------- a peer: a grow-only set plus intent methods ----------
// Callers never pass or see a dot or a vector.

// The API declining an intent. Anything else thrown is a bug.
export class Refused extends Error {}

export class Peer {
  private recs = new Map<string, Rec>()
  private vector: VV = {}
  private lamport = 0

  constructor(
    readonly replica: string,
    readonly member: string,
    private readonly clockSkewMs = 0,
  ) {}

  private write(make: (dot: Dot) => Body): Rec {
    const dot = { replica: this.replica, seq: (this.vector[this.replica] ?? 0) + 1 }
    const rec: Rec = {
      dot,
      deps: { ...this.vector },
      lamport: this.lamport + 1,
      author: this.member,
      wall: 1_800_000_000_000 + this.clockSkewMs + dot.seq,
      body: make(dot),
    }
    if (!this.ingest(rec)) never()
    return rec
  }

  // Idempotent by dot. Declines a gap, so a vector always describes the set, and declines
  // a record whose author had seen something this peer lacks, so "had seen" stays transitive.
  ingest(rec: Rec): boolean {
    const have = this.vector[rec.dot.replica] ?? 0
    if (rec.dot.seq <= have) return true
    if (rec.dot.seq !== have + 1) return false
    if (CAUSAL_INGEST && Object.keys(rec.deps).some((r) => (rec.deps[r] ?? 0) > (this.vector[r] ?? 0))) return false
    this.recs.set(key(rec.dot), rec)
    this.vector[rec.dot.replica] = rec.dot.seq
    this.lamport = Math.max(this.lamport, rec.lamport)
    return true
  }

  // Lamport order puts every record after everything its author had seen.
  missingFrom(other: Peer): Rec[] {
    return [...this.recs.values()]
      .filter((r) => r.dot.seq > (other.vector[r.dot.replica] ?? 0))
      .sort((a, b) => a.lamport - b.lamport || cmpDot(a.dot, b.dot))
  }

  // Transport-facing, like ingest. The test reads it to classify what was generated.
  records(): Rec[] {
    return [...this.recs.values()]
  }

  private foldInput(): FoldRec[] {
    return [...this.recs.values()].map(({ wall: _wall, ...rest }) => rest)
  }

  view(): View {
    return fold(this.foldInput())
  }

  private versions(expenseId: string): Version[] {
    return this.foldInput().filter(isVersion).filter((v) => v.body.expenseId === expenseId)
  }

  private graph(expenseId: string): Resolved {
    return resolve(this.versions(expenseId))
  }

  private current(expenseId: string): Resolved {
    const r = this.graph(expenseId)
    if (r.contested.length > 0) throw new Refused('contested: resolve it, do not edit it')
    return r
  }

  addMember(memberId: string, name: string): void {
    this.write(() => ({ type: 'member.add', memberId, name }))
  }

  addExpense(e: { description: string; amountMinor: number; paidBy: string; among: string[] }): string {
    const rec = this.write((dot) => ({
      type: 'expense.rev',
      expenseId: `e-${key(dot)}`,
      money: { amountMinor: e.amountMinor, currency: 'EUR', paidBy: e.paidBy, split: { kind: 'equal', shares: equalSplit(e.amountMinor, e.among) } },
      words: { description: e.description, date: '2026-11-16' },
      stamps: { money: dot, words: dot },
    }))
    return rec.body.type === 'expense.rev' ? rec.body.expenseId : never()
  }

  // A value that does not change is not an edit: it stamps nothing.
  editExpense(expenseId: string, change: { amountMinor?: number; description?: string }): void {
    const cur = this.current(expenseId)
    const s = cur.state
    if (s.status !== 'live') throw new Refused('removed')
    const among = s.money.split.shares.map((x) => x.member)
    const amount = change.amountMinor === s.money.amountMinor ? undefined : change.amountMinor
    const description = change.description === s.words.description ? undefined : change.description
    if (amount === undefined && description === undefined) throw new Refused('no change')
    this.write((dot) => ({
      type: 'expense.rev',
      expenseId,
      money: amount === undefined ? s.money : { ...s.money, amountMinor: amount, split: { kind: 'equal', shares: equalSplit(amount, among) } },
      words: description === undefined ? s.words : { ...s.words, description },
      stamps: { money: amount === undefined ? s.stamps.money : dot, words: description === undefined ? s.stamps.words : dot },
    }))
  }

  removeExpense(expenseId: string): void {
    const cur = this.current(expenseId)
    if (cur.state.status !== 'live') throw new Refused('removed')
    this.write(() => ({ type: 'expense.remove', expenseId, note: '' }))
  }

  // "Change it back": a live version on top of a removal. It starts from what was removed,
  // which is the fold of what every head had seen, and stamps both groups.
  restoreExpense(expenseId: string, change: { amountMinor?: number; description?: string } = {}): void {
    const cur = this.current(expenseId)
    if (cur.state.status === 'live') throw new Refused('not removed')
    const all = this.versions(expenseId)
    const heads = all.filter((v) => cur.heads.some((h) => key(h) === key(v.dot)))
    const seen = all.filter((v) => heads.every((h) => inPast(v.dot, h)))
    const s = seen.length > 0 ? resolve(seen, all).state : never()
    if (s.status !== 'live') throw new Refused('spike: nothing live under the removal to restore')
    const among = s.money.split.shares.map((x) => x.member)
    const amount = change.amountMinor ?? s.money.amountMinor
    this.write((dot) => ({
      type: 'expense.rev',
      expenseId,
      money: { ...s.money, amountMinor: amount, split: { kind: 'equal', shares: equalSplit(amount, among) } },
      words: { ...s.words, description: change.description ?? s.words.description },
      stamps: { money: dot, words: dot },
    }))
  }

  // Picks a side by its position in the view's `sides`, or removal. The resolution takes
  // that version's values for the groups that were open, and stamps exactly those.
  resolveExpense(expenseId: string, pick: 'remove' | number): void {
    const r = this.graph(expenseId)
    if (r.contested.length === 0) throw new Refused('nothing to resolve')
    const dot = pick === 'remove' ? undefined : r.heads[pick]
    const side = dot === undefined ? undefined : this.recs.get(key(dot))?.body
    if (pick !== 'remove' && side === undefined) throw new Refused('no such side')
    if (side === undefined || side.type !== 'expense.rev') {
      this.write(() => ({ type: 'expense.remove', expenseId, note: '' }))
      return
    }
    // A group that was not open keeps its merged value and stamp.
    const money = r.open.includes('money') ? null : r.parts.money
    const words = r.open.includes('words') ? null : r.parts.words
    this.write((own) => ({
      type: 'expense.rev',
      expenseId,
      money: money ? money.value : side.money,
      words: words ? words.value : side.words,
      stamps: { money: money ? money.stamp : own, words: words ? words.stamp : own },
    }))
  }

  claimPayment(p: { to: string; amountMinor: number }): string {
    if (p.to === this.member) throw new Refused('cannot pay yourself')
    const rec = this.write((dot) => ({ type: 'payment.claim', paymentId: `p-${key(dot)}`, from: this.member, to: p.to, amountMinor: p.amountMinor }))
    return rec.body.type === 'payment.claim' ? rec.body.paymentId : never()
  }

  // Not checked here on purpose: the fold decides whose confirm counts.
  confirmPayment(paymentId: string): void {
    this.write(() => ({ type: 'payment.confirm', paymentId }))
  }
}

// Set to false by hand to see what the fold does without causal ingest. See spike.test.ts.
const CAUSAL_INGEST = true

// One direction only: what a dropped connection leaves behind.
function send(from: Peer, to: Peer): void {
  for (const r of from.missingFrom(to)) if (!to.ingest(r)) never()
}

export function sync(a: Peer, b: Peer): void {
  const toB = a.missingFrom(b)
  const toA = b.missingFrom(a)
  for (const r of toB) if (!b.ingest(r)) never()
  for (const r of toA) if (!a.ingest(r)) never()
}

// ---------- scenarios ----------

function never(): never {
  throw new Error('unreachable')
}

type World = { maya: Peer; theo: Peer; sam: Peer }

const HOUR = 3_600_000

// Clocks are hours apart on purpose. Nothing below may notice.
export function world(skewMs: [number, number, number] = [0, -5 * HOUR, 9 * HOUR]): World {
  const maya = new Peer('r-maya', 'maya', skewMs[0])
  const theo = new Peer('r-theo', 'theo', skewMs[1])
  const sam = new Peer('r-sam', 'sam', skewMs[2])
  maya.addMember('maya', 'Maya')
  maya.addMember('theo', 'Theo')
  maya.addMember('sam', 'Sam')
  sync(maya, theo)
  sync(maya, sam)
  return { maya, theo, sam }
}

export const ALL = ['maya', 'theo', 'sam']
const fmt = (minor: number) => `${minor < 0 ? '-' : '+'}${Math.floor(Math.abs(minor) / 100)}.${String(Math.abs(minor) % 100).padStart(2, '0')}`

let failures = 0
function check(label: string, ok: boolean): void {
  if (!ok) failures++
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}`)
}

function report(title: string, w: World, expectNet: { [member: string]: number }, expectExpense: (e: ExpenseView[]) => boolean, expectLabel: string): void {
  console.log(`\n${title}`)
  const peers = [w.maya, w.theo, w.sam]
  const views = peers.map((p) => p.view())
  const serialised = views.map((v) => JSON.stringify(v))
  peers.forEach((p, i) => {
    const v = views[i] ?? never()
    console.log(`  ${p.member.padEnd(5)} sees  ${v.balances.map((b) => `${b.member} ${fmt(b.netMinor)}`).join('   ')}`)
  })
  const first = views[0] ?? never()
  for (const e of first.expenses) {
    const what = e.status === 'removed' ? 'removed' : `"${e.description}" ${fmt(e.amountMinor ?? 0).slice(1)}`
    console.log(`  expense ${e.id}: ${what}${e.contested ? `  CONTESTED (${e.contestedGroups.join(', ')})` : ''}`)
  }
  check('all three peers hold byte-identical views', serialised.every((s) => s === serialised[0]))
  check('balances are the expected ones', ALL.every((m) => first.balances.find((b) => b.member === m)?.netMinor === expectNet[m]))
  check('net balances sum to zero', first.balances.reduce((n, b) => n + b.netMinor, 0) === 0)
  check(expectLabel, expectExpense(first.expenses))
}

function scenarios(): void {
  // 1. Concurrent adds, delivered in three different orders.
  {
    const w = world()
    w.maya.addExpense({ description: 'Dinner', amountMinor: 9000, paidBy: 'maya', among: ALL })
    w.theo.addExpense({ description: 'Taxi', amountMinor: 3000, paidBy: 'theo', among: ALL })
    w.sam.addExpense({ description: 'Groceries', amountMinor: 6001, paidBy: 'sam', among: ALL })
    sync(w.sam, w.theo)
    sync(w.theo, w.maya)
    sync(w.maya, w.sam)
    sync(w.sam, w.theo)
    sync(w.sam, w.theo) // a repeat delivers nothing
    report('1. concurrent adds', w, { maya: 2999, theo: -3000, sam: 1 }, (e) => e.length === 3 && e.every((x) => x.status === 'live' && !x.contested), 'three live expenses, none contested')
  }

  // 2. Edit concurrent with remove: contested, and the value both had seen is counted.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { amountMinor: 15000 })
    w.theo.removeExpense(id)
    sync(w.theo, w.sam) // sam hears of the removal first
    sync(w.maya, w.theo)
    sync(w.sam, w.maya)
    report('2. edit concurrent with remove', w, { maya: 8000, theo: -4000, sam: -4000 }, (e) => e.length === 1 && e[0]?.contested === true && e[0].status === 'live' && e[0].amountMinor === 12000, 'contested, counted at the original 120.00')
  }

  // 3. Remove that had seen the edit: removed, nothing to contest.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { amountMinor: 15000 })
    sync(w.maya, w.theo) // theo sees 150.00, then removes
    w.theo.removeExpense(id)
    sync(w.theo, w.sam) // sam gets the edit and the removal together, from theo
    sync(w.sam, w.maya)
    report('3. remove that had seen the edit', w, { maya: 0, theo: 0, sam: 0 }, (e) => e.length === 1 && e[0]?.status === 'removed' && e[0].contested === false, 'removed, not contested')
  }

  // 4. Concurrent edits to different groups: merged silently.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { description: "Dinner at Luca's" })
    w.theo.editExpense(id, { amountMinor: 15000 })
    sync(w.sam, w.maya)
    sync(w.theo, w.sam)
    sync(w.maya, w.theo)
    report('4. concurrent description and amount edits', w, { maya: 10000, theo: -5000, sam: -5000 }, (e) => e.length === 1 && e[0]?.contested === false && e[0].description === "Dinner at Luca's" && e[0].amountMinor === 15000, 'merged: new description and new amount, not contested')
  }

  // 5. Concurrent removals agree: removed, nothing to contest.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.removeExpense(id)
    w.theo.removeExpense(id)
    sync(w.sam, w.theo)
    sync(w.maya, w.sam)
    sync(w.theo, w.maya)
    report('5. concurrent removals', w, { maya: 0, theo: 0, sam: 0 }, (e) => e.length === 1 && e[0]?.status === 'removed' && e[0].contested === false, 'removed, not contested')
  }

  // 6. Concurrent identical amount edits agree: that edit, nothing to contest.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { amountMinor: 15000 })
    w.theo.editExpense(id, { amountMinor: 15000 })
    sync(w.theo, w.sam)
    sync(w.sam, w.maya)
    sync(w.maya, w.theo)
    report('6. concurrent identical amount edits', w, { maya: 10000, theo: -5000, sam: -5000 }, (e) => e.length === 1 && e[0]?.status === 'live' && e[0].contested === false && e[0].amountMinor === 15000, '150.00, not contested')
  }

  // 7. Merged, then contested: the interim value is the merged state, which no single version holds.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { description: "Dinner at Luca's" })
    w.theo.editExpense(id, { amountMinor: 15000 })
    sync(w.maya, w.theo) // both now see "Dinner at Luca's" at 150.00, held as two heads
    w.maya.editExpense(id, { amountMinor: 18000 })
    w.theo.removeExpense(id)
    sync(w.sam, w.theo)
    sync(w.maya, w.sam)
    sync(w.theo, w.maya)
    report("7. merged, then edit concurrent with remove", w, { maya: 10000, theo: -5000, sam: -5000 }, (e) => e.length === 1 && e[0]?.contested === true && e[0].status === 'live' && e[0].description === "Dinner at Luca's" && e[0].amountMinor === 15000, "contested, counted at the merged state: Dinner at Luca's, 150.00")
  }

  // 8. Two people resolve differently at once: contested again, at the first contest's interim value.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { amountMinor: 15000 })
    w.theo.removeExpense(id)
    sync(w.maya, w.theo) // both see the contest, at 120.00
    w.maya.resolveExpense(id, 0) // her own 150.00
    w.theo.resolveExpense(id, 'remove')
    sync(w.theo, w.sam)
    sync(w.sam, w.maya)
    sync(w.maya, w.theo)
    report('8. concurrent, different resolutions', w, { maya: 8000, theo: -4000, sam: -4000 }, (e) => e.length === 1 && e[0]?.contested === true && e[0].status === 'live' && e[0].amountMinor === 12000, 'contested again, still counted at 120.00')
  }

  // 9. A late expense lands after a confirmed payment, though its clock says it is older.
  {
    const w = world()
    const dinner = w.maya.addExpense({ description: 'Dinner', amountMinor: 9000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    // theo goes offline. His clock is 5 hours slow; sam's is 9 hours fast.
    const payment = w.sam.claimPayment({ to: 'maya', amountMinor: 3000 })
    sync(w.sam, w.maya)
    w.maya.confirmPayment(payment)
    const taxi = w.theo.addExpense({ description: 'Taxi', amountMinor: 3000, paidBy: 'theo', among: ALL })
    sync(w.theo, w.sam)
    sync(w.sam, w.maya)
    sync(w.maya, w.theo)
    report('9. late expense after a confirmed payment, clocks 14 hours apart', w, { maya: 2000, theo: -1000, sam: -1000 }, (e) => e.length === 2 && e.every((x) => x.status === 'live' && !x.contested), 'two live expenses, none contested')
    const p = w.maya.view().payments[0]
    const wall = (id: string) => w.maya.records().find((r) => (r.body.type === 'expense.rev' && r.body.expenseId === id) || (r.body.type === 'payment.claim' && r.body.paymentId === id))?.wall ?? never()
    check('payment is confirmed and still 30.00', p?.status === 'confirmed' && p.amountMinor === 3000)
    check('dinner is inside the payment, the taxi lands after it', canon(p?.inside) === canon([dinner]) && canon(p?.after) === canon([taxi]))
    check(`by wall clock the taxi is ${Math.round((wall(payment) - wall(taxi)) / HOUR)} hours older than the claim`, wall(taxi) < wall(payment) - 13 * HOUR)
  }

  // 10. A confirm from someone who is not the payee is stored and ignored.
  {
    const w = world()
    w.maya.addExpense({ description: 'Dinner', amountMinor: 9000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    const payment = w.sam.claimPayment({ to: 'maya', amountMinor: 3000 })
    sync(w.sam, w.theo)
    w.theo.confirmPayment(payment)
    w.sam.confirmPayment(payment)
    sync(w.theo, w.maya)
    sync(w.maya, w.sam)
    sync(w.sam, w.theo)
    report('10. confirm by someone other than the payee', w, { maya: 6000, theo: -3000, sam: -3000 }, (e) => e.length === 1, 'one expense')
    check('payment is still in flight and moves no balance', w.theo.view().payments[0]?.status === 'in flight')
  }

  // 11. Money contested while a concurrent words edit merges.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { amountMinor: 15000 })
    w.theo.editExpense(id, { amountMinor: 18000 })
    w.sam.editExpense(id, { description: "Dinner at Luca's" })
    sync(w.sam, w.theo)
    sync(w.theo, w.maya)
    sync(w.maya, w.sam)
    report('11. two different amounts, and a description edit at the same time', w, { maya: 8000, theo: -4000, sam: -4000 }, (e) => e.length === 1 && canon(e[0]?.contestedGroups) === canon(['money']) && e[0]?.amountMinor === 12000 && e[0].description === "Dinner at Luca's", "money contested at 120.00, description merged to Dinner at Luca's")
  }

  // 12. Found by fast-check, seed -776557507. Two contests share one side, sam's removal,
  // and are resolved differently. Both resolvers had seen the removal, but each saw it
  // contested, so it never took effect: the interim value is the original.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { amountMinor: 15000 })
    w.sam.removeExpense(id)
    w.theo.editExpense(id, { amountMinor: 18000 })
    send(w.sam, w.maya) // maya sees her edit against the removal
    w.maya.resolveExpense(id, 'remove')
    send(w.theo, w.sam) // sam sees theo's edit against his removal, and not maya's
    w.sam.resolveExpense(id, 1) // theo's 180.00
    sync(w.maya, w.theo)
    sync(w.theo, w.sam)
    sync(w.sam, w.maya)
    report('12. two contests over one removal, resolved differently', w, { maya: 8000, theo: -4000, sam: -4000 }, (e) => e.length === 1 && e[0]?.contested === true && e[0].status === 'live' && e[0].amountMinor === 12000 && canon(e[0].sides) === canon(['removed', { description: 'Dinner', amountMinor: 18000 }]), 'contested, counted at the original 120.00; sides are removal and 180.00')
    w.theo.resolveExpense(id, 1)
    sync(w.theo, w.maya)
    sync(w.theo, w.sam)
    report('12b. then resolved by picking the 180.00 side', w, { maya: 12000, theo: -6000, sam: -6000 }, (e) => e.length === 1 && e[0]?.contested === false && e[0].amountMinor === 18000, '180.00, not contested')
  }

  // 13. Found by fast-check, seed -695448593, when heads were read from a parents field.
  // Two heads that agree, then two edits on top that do not: counted at what both had seen.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { description: "Dinner at Luca's" })
    w.theo.editExpense(id, { description: "Dinner at Luca's" })
    sync(w.maya, w.theo) // two heads that agree
    w.maya.editExpense(id, { description: 'Supper' })
    w.theo.editExpense(id, { description: 'Brunch' })
    sync(w.theo, w.sam)
    sync(w.sam, w.maya)
    sync(w.maya, w.theo)
    report('13. two agreeing heads, then edits that disagree', w, { maya: 8000, theo: -4000, sam: -4000 }, (e) => e.length === 1 && canon(e[0]?.contestedGroups) === canon(['words']) && e[0]?.description === "Dinner at Luca's", "words contested, counted at what both had seen: Dinner at Luca's")
  }

  // 13b. Two people remove, each after an edit the other had not seen. Agreeing removals
  // are a removal, and two different restores on top are contested at "removed".
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.maya.editExpense(id, { description: "Dinner at Luca's" })
    w.theo.editExpense(id, { amountMinor: 15000 })
    w.maya.removeExpense(id)
    w.theo.removeExpense(id)
    sync(w.maya, w.theo)
    sync(w.theo, w.sam)
    sync(w.sam, w.maya)
    report('13b. two removals, each after an edit the other had not seen', w, { maya: 0, theo: 0, sam: 0 }, (e) => e.length === 1 && e[0]?.status === 'removed' && e[0].contested === false, 'removed, not contested')
    w.maya.restoreExpense(id, { amountMinor: 18000 })
    w.sam.restoreExpense(id)
    sync(w.maya, w.sam)
    sync(w.sam, w.theo)
    sync(w.theo, w.maya)
    report('13c. then two different restores', w, { maya: 0, theo: 0, sam: 0 }, (e) => e.length === 1 && e[0]?.status === 'removed' && e[0].contested === true, 'contested, counted as removed')
  }

  // 14. A removal everyone saw, then two different restores at once. The last state
  // everyone saw is "removed", so that is the interim value.
  {
    const w = world()
    const id = w.maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ALL })
    sync(w.maya, w.theo)
    sync(w.maya, w.sam)
    w.sam.removeExpense(id)
    sync(w.sam, w.maya)
    sync(w.sam, w.theo)
    w.maya.restoreExpense(id, { amountMinor: 15000 })
    w.theo.restoreExpense(id)
    sync(w.maya, w.theo)
    sync(w.theo, w.sam)
    sync(w.sam, w.maya)
    report('14. removal everyone saw, then two different restores', w, { maya: 0, theo: 0, sam: 0 }, (e) => e.length === 1 && e[0]?.contested === true && e[0].status === 'removed' && e[0].sides.length === 2, 'contested, counted as removed; two sides to pick from')
    w.sam.resolveExpense(id, 0) // maya's 150.00
    sync(w.sam, w.maya)
    sync(w.sam, w.theo)
    report('14b. then resolved by picking the 150.00 restore', w, { maya: 10000, theo: -5000, sam: -5000 }, (e) => e.length === 1 && e[0]?.contested === false && e[0].amountMinor === 15000, '150.00, not contested')
  }

  console.log(failures === 0 ? '\nall scenarios converged' : `\n${failures} check(s) FAILED`)
  if (failures > 0) throw new Error('spike failed')
}

// Only when run directly, so the test can import this file.
const entry = (globalThis as { process?: { argv?: string[] } }).process?.argv?.[1] ?? ''
if (entry.endsWith('spike.ts')) scenarios()
