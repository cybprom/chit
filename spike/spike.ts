// Spike: can a pure fold over a grow-only record set express the expense merge
// policy and converge? One file, three in-memory peers, eight scripted scenarios.
// Deliberately ugly. See docs/decisions/0001, 0002, 0003.
//
//   pnpm tsx spike/spike.ts

export {}

// ---------- records, dots, version vectors ----------

type Dot = { replica: string; seq: number }
type VV = { [replica: string]: number }

type Share = { member: string; amountMinor: number }
type Money = { amountMinor: number; currency: string; paidBy: string; split: { kind: 'equal'; shares: Share[] } }
type Words = { description: string; date: string }
type Stamps = { money: Dot; words: Dot }

type MemberAdd = { type: 'member.add'; memberId: string; name: string }
type ExpenseRev = { type: 'expense.rev'; expenseId: string; parents: Dot[]; money: Money; words: Words; stamps: Stamps }
type ExpenseRemove = { type: 'expense.remove'; expenseId: string; parents: Dot[]; note: string }
type Body = MemberAdd | ExpenseRev | ExpenseRemove

type Rec = { dot: Dot; deps: VV; lamport: number; author: string; wall: number; body: Body }
// The fold's input has no wall clock, so no merge decision can read it.
type FoldRec = Omit<Rec, 'wall'>
type Version = FoldRec & { body: ExpenseRev | ExpenseRemove }

const key = (d: Dot) => `${d.replica}:${d.seq}`
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const cmpDot = (a: Dot, b: Dot) => cmpStr(a.replica, b.replica) || a.seq - b.seq
const inPast = (a: Dot, b: FoldRec) => a.seq <= (b.deps[a.replica] ?? 0)
const isVersion = (r: FoldRec): r is Version => r.body.type !== 'member.add'

// ---------- the fold: a pure function of the set ----------

type Group = 'money' | 'words'
const GROUPS: Group[] = ['money', 'words']

type State = { status: 'live'; money: Money; words: Words; stamps: Stamps } | { status: 'removed' }
// contested: groups whose heads disagree. open: groups showing the interim value,
// which is what a resolution decides.
type Resolved = { heads: Dot[]; contested: Group[]; open: Group[]; state: State }

// A removal counts as changing every group.
const stampOf = (v: Version, g: Group): Dot => (v.body.type === 'expense.remove' ? v.dot : v.body.stamps[g])

function canon(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`
  if (typeof x === 'object' && x !== null) {
    const o = x as { [k: string]: unknown }
    return `{${Object.keys(o).sort(cmpStr).map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`
  }
  return JSON.stringify(x)
}
const valueOf = (h: Version, g: Group): string => (h.body.type === 'expense.remove' ? 'removed' : canon(h.body[g]))

function resolve(versions: Version[]): Resolved {
  const byKey = new Map(versions.map((v) => [key(v.dot), v]))
  const named = new Set(versions.flatMap((v) => v.body.parents.map(key)))
  const heads = versions.filter((v) => !named.has(key(v.dot))).sort((a, b) => cmpDot(a.dot, b.dot))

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
  const removalWins = (g: Group) => max[g][0]?.head.body.type === 'expense.remove'
  // A removal that is one side of a contest has not taken effect in any group.
  const open = GROUPS.filter((g) => contested.includes(g) || (contested.length > 0 && removalWins(g)))

  // Interim: the fold of the versions every head had seen. Strictly smaller, so it terminates.
  const common = versions.filter((v) => heads.every((h) => inPast(v.dot, h)))
  const interim: State = open.length > 0 && common.length > 0 ? resolve(common).state : { status: 'removed' }

  const group = <G extends Group>(g: G): { value: { money: Money; words: Words }[G]; stamp: Dot } | null => {
    if (open.includes(g)) return interim.status === 'live' ? { value: interim[g], stamp: interim.stamps[g] } : null
    const m = max[g][0] ?? never()
    return m.head.body.type === 'expense.remove' ? null : { value: m.head.body[g], stamp: m.stamp }
  }
  const money = group('money')
  const words = group('words')
  const state: State =
    money && words ? { status: 'live', money: money.value, words: words.value, stamps: { money: money.stamp, words: words.stamp } } : { status: 'removed' }
  return { heads: heads.map((h) => h.dot), contested, open, state }
}

type ExpenseView = {
  id: string
  status: 'live' | 'removed'
  contested: boolean
  contestedGroups: Group[]
  description: string | null
  amountMinor: number | null
}
type View = {
  members: { id: string; name: string }[]
  expenses: ExpenseView[]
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
    const r = resolve(graphs.get(id) ?? never())
    const live = r.state.status === 'live' ? r.state : null
    expenses.push({
      id,
      status: r.state.status,
      contested: r.contested.length > 0,
      contestedGroups: r.contested,
      description: live ? live.words.description : null,
      amountMinor: live ? live.money.amountMinor : null,
    })
    if (live) {
      add(live.money.paidBy, live.money.amountMinor)
      for (const s of live.money.split.shares) add(s.member, -s.amountMinor)
    }
  }

  const balances = [...net.entries()].map(([member, netMinor]) => ({ member, netMinor })).sort((a, b) => cmpStr(a.member, b.member))
  return { members, expenses, balances }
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

class Peer {
  private recs = new Map<string, Rec>()
  private vector: VV = {}
  private lamport = 0

  constructor(
    readonly replica: string,
    readonly member: string,
    private readonly clockSkewMs: number,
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
    this.ingest(rec)
    return rec
  }

  // Idempotent by dot. Rejects a gap, so a vector always describes the set.
  ingest(rec: Rec): void {
    const have = this.vector[rec.dot.replica] ?? 0
    if (rec.dot.seq <= have) return
    if (rec.dot.seq !== have + 1) throw new Error(`gap: ${key(rec.dot)} after seq ${have}`)
    this.recs.set(key(rec.dot), rec)
    this.vector[rec.dot.replica] = rec.dot.seq
    this.lamport = Math.max(this.lamport, rec.lamport)
  }

  missingFrom(other: Peer): Rec[] {
    return [...this.recs.values()].filter((r) => r.dot.seq > (other.vector[r.dot.replica] ?? 0)).sort((a, b) => cmpDot(a.dot, b.dot))
  }

  private foldInput(): FoldRec[] {
    return [...this.recs.values()].map(({ wall: _wall, ...rest }) => rest)
  }

  view(): View {
    return fold(this.foldInput())
  }

  private graph(expenseId: string): Resolved {
    return resolve(this.foldInput().filter(isVersion).filter((v) => v.body.expenseId === expenseId))
  }

  private current(expenseId: string): Resolved {
    const r = this.graph(expenseId)
    if (r.contested.length > 0) throw new Error('contested: resolve it, do not edit it')
    return r
  }

  addMember(memberId: string, name: string): void {
    this.write(() => ({ type: 'member.add', memberId, name }))
  }

  addExpense(e: { description: string; amountMinor: number; paidBy: string; among: string[] }): string {
    const rec = this.write((dot) => ({
      type: 'expense.rev',
      expenseId: `e-${key(dot)}`,
      parents: [],
      money: { amountMinor: e.amountMinor, currency: 'EUR', paidBy: e.paidBy, split: { kind: 'equal', shares: equalSplit(e.amountMinor, e.among) } },
      words: { description: e.description, date: '2026-11-16' },
      stamps: { money: dot, words: dot },
    }))
    return rec.body.type === 'expense.rev' ? rec.body.expenseId : never()
  }

  editExpense(expenseId: string, change: { amountMinor?: number; description?: string }): void {
    const cur = this.current(expenseId)
    const s = cur.state
    if (s.status !== 'live') throw new Error('removed')
    const among = s.money.split.shares.map((x) => x.member)
    const amount = change.amountMinor
    const description = change.description
    this.write((dot) => ({
      type: 'expense.rev',
      expenseId,
      parents: cur.heads,
      money: amount === undefined ? s.money : { ...s.money, amountMinor: amount, split: { kind: 'equal', shares: equalSplit(amount, among) } },
      words: description === undefined ? s.words : { ...s.words, description },
      stamps: { money: amount === undefined ? s.stamps.money : dot, words: description === undefined ? s.stamps.words : dot },
    }))
  }

  removeExpense(expenseId: string): void {
    const cur = this.current(expenseId)
    this.write(() => ({ type: 'expense.remove', expenseId, parents: cur.heads, note: '' }))
  }

  // A resolution descends from every head and stamps the groups that were open.
  resolveExpense(expenseId: string, pick: 'remove' | { amountMinor: number; description: string }): void {
    const r = this.graph(expenseId)
    if (r.contested.length === 0) throw new Error('nothing to resolve')
    if (pick === 'remove') {
      this.write(() => ({ type: 'expense.remove', expenseId, parents: r.heads, note: '' }))
      return
    }
    const s = r.state
    if (s.status !== 'live') throw new Error('spike: no interim value to build the kept version from')
    const among = s.money.split.shares.map((x) => x.member)
    const decides = (g: Group) => r.open.includes(g)
    this.write((dot) => ({
      type: 'expense.rev',
      expenseId,
      parents: r.heads,
      money: decides('money') ? { ...s.money, amountMinor: pick.amountMinor, split: { kind: 'equal', shares: equalSplit(pick.amountMinor, among) } } : s.money,
      words: decides('words') ? { ...s.words, description: pick.description } : s.words,
      stamps: { money: decides('money') ? dot : s.stamps.money, words: decides('words') ? dot : s.stamps.words },
    }))
  }
}

function sync(a: Peer, b: Peer): void {
  const toB = a.missingFrom(b)
  const toA = b.missingFrom(a)
  for (const r of toB) b.ingest(r)
  for (const r of toA) a.ingest(r)
}

// ---------- scenarios ----------

function never(): never {
  throw new Error('unreachable')
}

type World = { maya: Peer; theo: Peer; sam: Peer }

// Clocks are hours apart on purpose. Nothing below may notice.
function world(): World {
  const maya = new Peer('r-maya', 'maya', 0)
  const theo = new Peer('r-theo', 'theo', -5 * 3_600_000)
  const sam = new Peer('r-sam', 'sam', 9 * 3_600_000)
  maya.addMember('maya', 'Maya')
  maya.addMember('theo', 'Theo')
  maya.addMember('sam', 'Sam')
  sync(maya, theo)
  sync(maya, sam)
  return { maya, theo, sam }
}

const ALL = ['maya', 'theo', 'sam']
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
  w.maya.resolveExpense(id, { amountMinor: 15000, description: 'Dinner' })
  w.theo.resolveExpense(id, 'remove')
  sync(w.theo, w.sam)
  sync(w.sam, w.maya)
  sync(w.maya, w.theo)
  report('8. concurrent, different resolutions', w, { maya: 8000, theo: -4000, sam: -4000 }, (e) => e.length === 1 && e[0]?.contested === true && e[0].status === 'live' && e[0].amountMinor === 12000, 'contested again, still counted at 120.00')
}

console.log(failures === 0 ? '\nall scenarios converged' : `\n${failures} check(s) FAILED`)
if (failures > 0) throw new Error('spike failed')
