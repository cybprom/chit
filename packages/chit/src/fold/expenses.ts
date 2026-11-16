// The expense fold. Every rule here is ADR-0003 or one of its three amendments.
import { compareDots, compareText, concurrent, type Dot, inPast, type VersionVector } from '../clock.ts'
import { isSplitOf, type Share, type Split } from '../money.ts'
import { type FoldRecord, hasExactly, isCount, isName, isObject, type MemberId, sameContent } from '../record.ts'

export type ExpenseId = string

export type Group = 'money' | 'words'
export const GROUPS: readonly Group[] = ['money', 'words']

export type Money = { readonly amountMinor: number; readonly currency: string; readonly paidBy: MemberId; readonly split: Split }
export type Words = { readonly description: string; readonly date: string; readonly note?: string }
export type Values = { readonly money: Money; readonly words: Words }
// Per group, the dot of the version that last changed it.
export type Stamps = { readonly money: Dot; readonly words: Dot }

export type ExpenseRev = { readonly type: 'expense.rev'; readonly expenseId: ExpenseId; readonly money: Money; readonly words: Words; readonly stamps: Stamps }
export type ExpenseRemove = { readonly type: 'expense.remove'; readonly expenseId: ExpenseId; readonly note: string }

type Envelope = { readonly dot: Dot; readonly deps: VersionVector; readonly author: MemberId }
type Rev = Envelope & { readonly body: ExpenseRev }
type Removal = Envelope & { readonly body: ExpenseRemove }
export type Version = Rev | Removal

export type ExpenseErrorReason = 'unknown-expense' | 'contested' | 'removed' | 'not-removed' | 'no-change' | 'values' | 'stale-view'

export class ExpenseError extends Error {
  readonly reason: ExpenseErrorReason

  constructor(reason: ExpenseErrorReason) {
    super(`expense: ${reason}`)
    this.name = 'ExpenseError'
    this.reason = reason
  }
}

// ---------- reading bodies ----------

const key = (dot: Dot): string => `${dot.replica}:${dot.seq}`

const sameDot = (a: Dot, b: Dot): boolean => a.replica === b.replica && a.seq === b.seq

const isKind = (x: unknown): x is Split['kind'] => x === 'equal' || x === 'exact' || x === 'percent'

// Shares come back in member order, so two equal splits are structurally equal.
const readShares = (x: unknown): Share[] | undefined => {
  if (!Array.isArray(x)) return undefined
  const items: readonly unknown[] = x
  const shares: Share[] = []
  for (const item of items) {
    if (!isObject(item) || !hasExactly(item, ['member', 'amountMinor'])) return undefined
    const { member, amountMinor } = item
    if (typeof member !== 'string' || typeof amountMinor !== 'number') return undefined
    shares.push({ member, amountMinor })
  }
  return shares.sort((a, b) => compareText(a.member, b.member))
}

// Exactly the fields this fold knows. Money with a field it cannot interpret is not counted.
const readMoney = (x: unknown): Money | undefined => {
  if (!isObject(x) || !hasExactly(x, ['amountMinor', 'currency', 'paidBy', 'split'])) return undefined
  const { amountMinor, currency, paidBy, split } = x
  if (typeof amountMinor !== 'number' || !isName(currency) || !isName(paidBy)) return undefined
  if (!isObject(split) || !hasExactly(split, ['kind', 'shares']) || !isKind(split.kind)) return undefined
  const shares = readShares(split.shares)
  // I6: a version whose shares do not sum to its amount is ignored.
  if (shares === undefined || !isSplitOf(amountMinor, shares)) return undefined
  return { amountMinor, currency, paidBy, split: { kind: split.kind, shares } }
}

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/

const readWords = (x: unknown): Words | undefined => {
  if (!isObject(x)) return undefined
  const noted = Object.hasOwn(x, 'note')
  if (!hasExactly(x, noted ? ['description', 'date', 'note'] : ['description', 'date'])) return undefined
  const { description, date, note } = x
  if (typeof description !== 'string' || typeof date !== 'string' || !CALENDAR_DATE.test(date)) return undefined
  if (!noted) return { description, date }
  return typeof note === 'string' ? { description, date, note } : undefined
}

const readDot = (x: unknown): Dot | undefined => {
  if (!isObject(x) || !hasExactly(x, ['replica', 'seq'])) return undefined
  const { replica, seq } = x
  return isName(replica) && isCount(seq) ? { replica, seq } : undefined
}

const readStamps = (x: unknown): Stamps | undefined => {
  if (!isObject(x) || !hasExactly(x, ['money', 'words'])) return undefined
  const money = readDot(x.money)
  const words = readDot(x.words)
  return money && words ? { money, words } : undefined
}

const readVersion = ({ dot, deps, author, body }: FoldRecord): Version | undefined => {
  if (body.type === 'expense.remove') {
    const { expenseId, note } = body
    if (!hasExactly(body, ['type', 'expenseId', 'note']) || !isName(expenseId) || typeof note !== 'string') return undefined
    return { dot, deps, author, body: { type: 'expense.remove', expenseId, note } }
  }
  if (body.type !== 'expense.rev' || !hasExactly(body, ['type', 'expenseId', 'money', 'words', 'stamps'])) return undefined
  const { expenseId } = body
  const money = readMoney(body.money)
  const words = readWords(body.words)
  const stamps = readStamps(body.stamps)
  if (!isName(expenseId) || !money || !words || !stamps) return undefined
  return { dot, deps, author, body: { type: 'expense.rev', expenseId, money, words, stamps } }
}

// Keeps the versions whose stamps can be followed, in an order that puts each after
// everything its author had seen. A stamp is the version's own dot, or names a version
// of this expense its author had seen that changed that group. A removal needs
// something to remove. The rest are stored and ignored (I11).
const admit = (candidates: readonly Version[]): Version[] => {
  const ordered = candidates
    .map((version) => ({ version, seen: candidates.filter((other) => inPast(other.dot, version)).length }))
    .sort((a, b) => a.seen - b.seen || compareDots(a.version.dot, b.version.dot))
    .map(({ version }) => version)
  const admitted = new Map<string, Version>()
  const out: Version[] = []
  for (const version of ordered) {
    const { body, dot } = version
    const follows = (g: Group, stamps: Stamps): boolean => {
      const stamp = stamps[g]
      if (sameDot(stamp, dot)) return true
      const target = admitted.get(key(stamp))
      return target !== undefined && target.body.type === 'expense.rev' && inPast(stamp, version) && sameDot(target.body.stamps[g], stamp)
    }
    const ok = body.type === 'expense.remove' ? out.some((other) => inPast(other.dot, version)) : GROUPS.every((g) => follows(g, body.stamps))
    if (!ok) continue
    admitted.set(key(dot), version)
    out.push(version)
  }
  return out
}

const versionsOf = (records: readonly FoldRecord[], only?: ExpenseId): Map<ExpenseId, Version[]> => {
  const candidates = new Map<ExpenseId, Version[]>()
  for (const record of records) {
    const version = readVersion(record)
    if (version === undefined || (only !== undefined && version.body.expenseId !== only)) continue
    const held = candidates.get(version.body.expenseId)
    if (held === undefined) candidates.set(version.body.expenseId, [version])
    else held.push(version)
  }
  // Looked up by id only, never iterated: admit sorts what it is given.
  return new Map([...candidates.keys()].map((id) => [id, admit(candidates.get(id) ?? [])]))
}

// ---------- the graph ----------

type Live = Values & { readonly status: 'live'; readonly stamps: Stamps }
export type State = Live | { readonly status: 'removed' }
type Part<G extends Group> = { readonly value: Values[G]; readonly stamp: Dot } | null

// contested: groups whose heads disagree. open: groups showing the interim value, which
// is what a resolution decides. parts: each group before the two are joined; null is removed.
export type Graph = {
  readonly heads: readonly Version[]
  readonly contested: readonly Group[]
  readonly open: readonly Group[]
  readonly parts: { readonly money: Part<'money'>; readonly words: Part<'words'> }
  readonly state: State
}

const REMOVED: State = { status: 'removed' }

const pick = <G extends Group>(values: Values, g: G): Values[G] => values[g]

const stampOf = (version: Version, g: Group): Dot => (version.body.type === 'expense.remove' ? version.dot : version.body.stamps[g])

// A group's value is read from the version its stamp names. null is "removed".
const changedTo = (version: Version, g: Group): Money | Words | null => (version.body.type === 'expense.remove' ? null : version.body[g])

// `all` is the whole expense. It stays the same while `versions` shrinks to a common past.
function resolve(versions: readonly Version[], all: readonly Version[]): Graph {
  const held = new Map(versions.map((version) => [key(version.dot), version]))
  const heads = versions.filter((version) => !versions.some((other) => inPast(version.dot, other))).sort((a, b) => compareDots(a.dot, b.dot))

  // Per group: the versions the heads' stamps name that no other such version had seen.
  const maximal = (g: Group): Version[] => {
    const named = new Map<string, Version>()
    for (const head of heads) {
      const stamped = held.get(key(stampOf(head, g)))
      if (stamped !== undefined) named.set(key(stamped.dot), stamped)
    }
    const carried = [...named.values()].sort((a, b) => compareDots(a.dot, b.dot))
    return carried.filter((version) => !carried.some((other) => inPast(version.dot, other)))
  }
  const max = { money: maximal('money'), words: maximal('words') }

  // Agreement is not a conflict: contested only if the maximal stamps carry different values.
  const contested = GROUPS.filter((g) => max[g].some((version) => !sameContent(changedTo(version, g), changedTo(max[g][0] ?? version, g))))
  const removed = (g: Group): boolean => max[g].length > 0 && max[g].every((version) => version.body.type === 'expense.remove')
  // In a common past, a removal has not taken effect if a live version outside it is
  // concurrent: someone was contesting it and not every head had seen that.
  const outside = all.filter((version) => version.body.type === 'expense.rev' && !held.has(key(version.dot)))
  const challenged = (removal: Version): boolean => outside.some((version) => concurrent(version, removal))
  // Nor has a removal that is one side of a contest among these heads.
  const open = GROUPS.filter((g) => contested.includes(g) || (removed(g) && (contested.length > 0 || max[g].every(challenged))))

  // The versions every head had seen: strictly fewer, so this terminates.
  const common = versions.filter((version) => heads.every((head) => inPast(version.dot, head)))
  const interim = open.length > 0 && common.length > 0 ? resolve(common, all).state : REMOVED

  const part = <G extends Group>(g: G): Part<G> => {
    if (open.includes(g)) return interim.status === 'live' ? { value: pick(interim, g), stamp: interim.stamps[g] } : null
    const top = max[g][0]
    return top === undefined || top.body.type === 'expense.remove' ? null : { value: pick(top.body, g), stamp: top.dot }
  }
  const money = part('money')
  const words = part('words')
  const state: State = money && words ? { status: 'live', money: money.value, words: words.value, stamps: { money: money.stamp, words: words.stamp } } : REMOVED
  return { heads, contested, open, parts: { money, words }, state }
}

// For the writer and for tests. Undefined if no readable version of the expense is held.
export function expenseGraph(records: readonly FoldRecord[], expenseId: ExpenseId): Graph | undefined {
  const versions = versionsOf(records, expenseId).get(expenseId) ?? []
  return versions.length === 0 ? undefined : resolve(versions, versions)
}

// ---------- the view ----------

declare const choiceBrand: unique symbol
// Names the sides that were shown and the pick among them. Opaque: nothing may be read out of it.
export type ResolveChoice = string & { readonly [choiceBrand]: true }

type Shown = { readonly status: 'live'; readonly money: Money; readonly words: Words } | { readonly status: 'removed'; readonly money: null; readonly words: null }

export type Side = Shown & { readonly event: string; readonly author: MemberId; readonly choose: ResolveChoice }

export type ExpenseEventKind = 'added' | 'changed' | 'removed' | 'restored' | 'resolved'

// One per version, each after everything its author had seen. `id`, `unseen`, `between`
// and `kept` refer to events of the same expense. `unseen`: events this one's author had
// not seen and whose authors had not seen this one. `between`: the sides a resolution
// decided between. `kept`: those of them that held what it chose.
export type ExpenseEvent = {
  readonly id: string
  readonly kind: ExpenseEventKind
  readonly author: MemberId
  readonly groups: readonly Group[]
  readonly money: Money | null
  readonly words: Words | null
  readonly unseen: readonly string[]
  readonly between: readonly string[]
  readonly kept: readonly string[]
}

// `interim`: groups counted at the last state every side had seen, until someone decides.
// `sides` and `removal` are empty and null unless contested.
export type ExpenseView = Shown & {
  readonly id: ExpenseId
  readonly contested: readonly Group[]
  readonly interim: readonly Group[]
  readonly sides: readonly Side[]
  readonly removal: ResolveChoice | null
  readonly history: readonly ExpenseEvent[]
}

type Held = ReadonlyMap<string, Version>

const shown = (values: Values | null): Shown =>
  values === null ? { status: 'removed', money: null, words: null } : { status: 'live', money: values.money, words: values.words }

const holds = (version: Version, held: Held): Values | null => {
  const { body } = version
  if (body.type === 'expense.remove') return null
  const at = <G extends Group>(g: G): Values[G] => {
    const stamped = held.get(key(body.stamps[g]))
    return pick(stamped?.body.type === 'expense.rev' ? stamped.body : body, g)
  }
  return { money: at('money'), words: at('words') }
}

const choiceOf = (expenseId: ExpenseId, heads: readonly Version[], picked: number | null): ResolveChoice =>
  JSON.stringify([expenseId, heads.map((head) => [head.dot.replica, head.dot.seq]), picked]) as ResolveChoice

const eventOf = (version: Version, versions: readonly Version[], held: Held): ExpenseEvent => {
  const past = versions.filter((other) => inPast(other.dot, version))
  const before = past.length === 0 ? undefined : resolve(past, past)
  const values = holds(version, held)
  const sides = before !== undefined && before.contested.length > 0 ? before : undefined
  const keeps = (head: Version, open: readonly Group[]): boolean => {
    const theirs = holds(head, held)
    if (values === null || theirs === null) return values === theirs
    return open.every((g) => sameContent(theirs[g], values[g]))
  }
  return {
    id: key(version.dot),
    kind: before === undefined ? 'added' : sides ? 'resolved' : values === null ? 'removed' : before.state.status === 'removed' ? 'restored' : 'changed',
    author: version.author,
    groups: GROUPS.filter((g) => sameDot(stampOf(version, g), version.dot)),
    money: values?.money ?? null,
    words: values?.words ?? null,
    unseen: versions.filter((other) => other !== version && concurrent(other, version)).map((other) => key(other.dot)),
    between: sides ? sides.heads.map((head) => key(head.dot)) : [],
    kept: sides ? sides.heads.filter((head) => keeps(head, sides.open)).map((head) => key(head.dot)) : [],
  }
}

const viewOf = (id: ExpenseId, versions: readonly Version[]): ExpenseView => {
  const held: Held = new Map(versions.map((version) => [key(version.dot), version]))
  const graph = resolve(versions, versions)
  const contested = graph.contested.length > 0
  return {
    id,
    ...shown(graph.state.status === 'live' ? graph.state : null),
    contested: graph.contested,
    interim: graph.open,
    sides: contested ? graph.heads.map((head, i) => ({ event: key(head.dot), author: head.author, ...shown(holds(head, held)), choose: choiceOf(id, graph.heads, i) })) : [],
    removal: contested ? choiceOf(id, graph.heads, null) : null,
    history: versions.map((version) => eventOf(version, versions, held)),
  }
}

// Expenses by id in code-unit order. A pure function of the records, whatever their order (I4, I5).
export function foldExpenses(records: readonly FoldRecord[]): ExpenseView[] {
  const versions = versionsOf(records)
  return [...versions.keys()]
    .sort(compareText)
    .map((id) => ({ id, held: versions.get(id) ?? [] }))
    .filter(({ held }) => held.length > 0)
    .map(({ id, held }) => viewOf(id, held))
}

// ---------- writing ----------
// Each returns the body of the version to write under `own`, the writer's next dot, or
// throws an ExpenseError and so writes nothing. `records` is what the writer holds.

const checked = (values: Values): Values => {
  const money = readMoney(values.money)
  const words = readWords(values.words)
  if (!money || !words) throw new ExpenseError('values')
  return { money, words }
}

const settled = (records: readonly FoldRecord[], expenseId: ExpenseId): Graph => {
  const graph = expenseGraph(records, expenseId)
  if (graph === undefined) throw new ExpenseError('unknown-expense')
  // A contested expense cannot be edited, only resolved.
  if (graph.contested.length > 0) throw new ExpenseError('contested')
  return graph
}

export function draftAdd(expenseId: ExpenseId, values: Values, own: Dot): ExpenseRev {
  return { type: 'expense.rev', expenseId, ...checked(values), stamps: { money: own, words: own } }
}

// A group whose value does not change keeps its stamp, and an edit that changes nothing
// is refused: it would contest a concurrent removal for no reason.
export function draftEdit(records: readonly FoldRecord[], expenseId: ExpenseId, values: Values, own: Dot): ExpenseRev {
  const { state } = settled(records, expenseId)
  if (state.status === 'removed') throw new ExpenseError('removed')
  const next = checked(values)
  const changed = GROUPS.filter((g) => !sameContent(next[g], state[g]))
  if (changed.length === 0) throw new ExpenseError('no-change')
  const stamp = (g: Group): Dot => (changed.includes(g) ? own : state.stamps[g])
  return { type: 'expense.rev', expenseId, ...next, stamps: { money: stamp('money'), words: stamp('words') } }
}

// A second removal would be concurrent with any restore, and contest it for no reason.
export function draftRemove(records: readonly FoldRecord[], expenseId: ExpenseId, note = ''): ExpenseRemove {
  if (settled(records, expenseId).state.status === 'removed') throw new ExpenseError('removed')
  return { type: 'expense.remove', expenseId, note }
}

// The caller says what comes back. Stamps both groups, because the removal did.
export function draftRestore(records: readonly FoldRecord[], expenseId: ExpenseId, values: Values, own: Dot): ExpenseRev {
  if (settled(records, expenseId).state.status === 'live') throw new ExpenseError('not-removed')
  return draftAdd(expenseId, values, own)
}

const readChoice = (choice: string): { expenseId: ExpenseId; heads: Dot[]; picked: number | null } | undefined => {
  let parsed: unknown
  try {
    parsed = JSON.parse(choice)
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) return undefined
  const [expenseId, pairs, picked]: readonly unknown[] = parsed
  if (typeof expenseId !== 'string' || !Array.isArray(pairs)) return undefined
  const heads: Dot[] = []
  for (const pair of pairs as readonly unknown[]) {
    if (!Array.isArray(pair) || pair.length !== 2) return undefined
    const dot = readDot({ replica: pair[0], seq: pair[1] })
    if (dot === undefined) return undefined
    heads.push(dot)
  }
  if (picked !== null && !(typeof picked === 'number' && Number.isInteger(picked) && picked >= 0 && picked < heads.length)) return undefined
  return { expenseId, heads, picked }
}

// Takes the picked side's values for the groups that were showing an interim value and
// stamps exactly those; the rest keep their merged value and stamp. Stale if the heads
// are no longer the ones the choice was offered for.
export function draftResolve(records: readonly FoldRecord[], choice: ResolveChoice, own: Dot): ExpenseRev | ExpenseRemove {
  const read = readChoice(choice)
  if (read === undefined) throw new ExpenseError('stale-view')
  const { expenseId, heads, picked } = read
  const versions = versionsOf(records, expenseId).get(expenseId) ?? []
  const graph = resolve(versions, versions)
  const same = graph.heads.length === heads.length && graph.heads.every((head, i) => sameDot(head.dot, heads[i] ?? own))
  if (!same || graph.contested.length === 0) throw new ExpenseError('stale-view')
  const head = picked === null ? undefined : graph.heads[picked]
  const side = head === undefined ? null : holds(head, new Map(versions.map((version) => [key(version.dot), version])))
  if (side === null) return { type: 'expense.remove', expenseId, note: '' }
  const money = graph.open.includes('money') ? null : graph.parts.money
  const words = graph.open.includes('words') ? null : graph.parts.words
  return {
    type: 'expense.rev',
    expenseId,
    money: money ? money.value : side.money,
    words: words ? words.value : side.words,
    stamps: { money: money ? money.stamp : own, words: words ? words.stamp : own },
  }
}
