// The expense fold. Every rule here is ADR-0016.
import { compareDots, compareText, concurrent, type Dot, inPast, type VersionVector } from '../clock.ts'
import { isPaidBy, isRatio, isSplitOf, type Payer, type Rate, type Share, type Split } from '../money.ts'
import { type FoldRecord, hasExactly, isCount, isName, isObject, type MemberId, sameContent } from '../record.ts'

export type ExpenseId = string

export type Group = 'money' | 'words'
export const GROUPS: readonly Group[] = ['money', 'words']

// `rate`: to the group's currency, frozen when written (ADR-0006).
export type Money = { readonly amountMinor: number; readonly currency: string; readonly payers: readonly Payer[]; readonly split: Split; readonly rate?: Rate }
export type Words = { readonly description: string; readonly date: string; readonly note?: string }
export type Values = { readonly money: Money; readonly words: Words }
// Carries only the groups it changes.
export type ExpenseRev = { readonly type: 'expense.rev'; readonly expenseId: ExpenseId; readonly money?: Money; readonly words?: Words }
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

// Shares and payers come back in member order, so two equal values are structurally equal.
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

// A rate to the expense's own currency means nothing, so it is not read.
const readRate = (x: unknown, from: string): Rate | undefined => {
  if (!isObject(x) || !hasExactly(x, ['to', 'numerator', 'denominator'])) return undefined
  const { to, numerator, denominator } = x
  if (!isName(to) || to === from || typeof numerator !== 'number' || typeof denominator !== 'number') return undefined
  return isRatio({ numerator, denominator }) ? { to, numerator, denominator } : undefined
}

// Exactly the fields this fold knows. Money with a field it cannot interpret is not counted.
const readMoney = (x: unknown): Money | undefined => {
  const rated = isObject(x) && Object.hasOwn(x, 'rate')
  if (!isObject(x) || !hasExactly(x, ['amountMinor', 'currency', 'payers', 'split', ...(rated ? ['rate'] : [])])) return undefined
  const { amountMinor, currency, split } = x
  if (typeof amountMinor !== 'number' || !isName(currency)) return undefined
  // Payers have the shape of shares: a member and a whole amount.
  const payers = readShares(x.payers)
  if (payers === undefined || !isPaidBy(amountMinor, payers)) return undefined
  if (!isObject(split) || !hasExactly(split, ['kind', 'shares']) || !isKind(split.kind)) return undefined
  const shares = readShares(split.shares)
  // I6: a version whose shares do not sum to its amount is ignored.
  if (shares === undefined || !isSplitOf(amountMinor, shares)) return undefined
  const rate = rated ? readRate(x.rate, currency) : undefined
  if (rated && rate === undefined) return undefined
  return { amountMinor, currency, payers, split: { kind: split.kind, shares }, ...(rate && { rate }) }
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

const readVersion = ({ dot, deps, author, body }: FoldRecord): Version | undefined => {
  if (body.type === 'expense.remove') {
    const { expenseId, note } = body
    if (!hasExactly(body, ['type', 'expenseId', 'note']) || !isName(expenseId) || typeof note !== 'string') return undefined
    return { dot, deps, author, body: { type: 'expense.remove', expenseId, note } }
  }
  if (body.type !== 'expense.rev') return undefined
  const carried = GROUPS.filter((g) => Object.hasOwn(body, g))
  if (carried.length === 0 || !hasExactly(body, ['type', 'expenseId', ...carried]) || !isName(body.expenseId)) return undefined
  const money = carried.includes('money') ? readMoney(body.money) : undefined
  const words = carried.includes('words') ? readWords(body.words) : undefined
  if ((carried.includes('money') && !money) || (carried.includes('words') && !words)) return undefined
  return { dot, deps, author, body: { type: 'expense.rev', expenseId: body.expenseId, ...(money && { money }), ...(words && { words }) } }
}

const changes = (version: Version, g: Group): boolean => version.body.type === 'expense.remove' || version.body[g] !== undefined

// An expense begins whole: a version is read only if it carries every group or its
// author had seen a version that is read. Each comes after everything its author had
// seen. The rest are stored and ignored (I11).
const admit = (candidates: readonly Version[]): Version[] => {
  const ordered = candidates
    .map((version) => ({ version, seen: candidates.filter((other) => inPast(other.dot, version)).length }))
    .sort((a, b) => a.seen - b.seen || compareDots(a.version.dot, b.version.dot))
    .map(({ version }) => version)
  const out: Version[] = []
  for (const version of ordered) {
    const whole = version.body.type === 'expense.rev' && GROUPS.every((g) => changes(version, g))
    if (whole || out.some((other) => inPast(other.dot, version))) out.push(version)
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

export type State = (Values & { readonly status: 'live' }) | { readonly status: 'removed' }

// current: per group, the changes no other change to it had seen, in dot order.
// contested: groups whose current changes differ. open: groups showing the interim value,
// which is what a resolution decides. parts: each group before the two are joined; null is removed.
// moneyFrom: the version that wrote the money shown, whose seq rotates conversion ties (ADR-0006).
export type Graph = {
  readonly heads: readonly Version[]
  readonly current: { readonly money: readonly Dot[]; readonly words: readonly Dot[] }
  readonly contested: readonly Group[]
  readonly open: readonly Group[]
  readonly parts: { readonly money: Money | null; readonly words: Words | null }
  readonly moneyFrom: Dot | null
  readonly state: State
}

const REMOVED: State = { status: 'removed' }

const pick = <G extends Group>(values: Values, g: G): Values[G] => values[g]
const carried = <G extends Group>(body: Partial<Values>, g: G): Partial<Values>[G] => body[g]

// What a version changed a group to. null is "removed", and what a version that left the group alone gives.
const changedTo = <G extends Group>(version: Version, g: G): NonNullable<Partial<Values>[G]> | null => (version.body.type === 'expense.remove' ? null : (carried(version.body, g) ?? null))

// `all` is the whole expense. It stays the same while `versions` shrinks to a common past.
function resolve(versions: readonly Version[], all: readonly Version[]): Graph {
  const held = new Map(versions.map((version) => [key(version.dot), version]))
  const heads = versions.filter((version) => !versions.some((other) => inPast(version.dot, other))).sort((a, b) => compareDots(a.dot, b.dot))

  // Per group: the versions that changed it and that no other change to it had seen.
  const current = (g: Group): Version[] => {
    const changed = versions.filter((version) => changes(version, g)).sort((a, b) => compareDots(a.dot, b.dot))
    return changed.filter((version) => !changed.some((other) => inPast(version.dot, other)))
  }
  const max = { money: current('money'), words: current('words') }

  // Agreement is not a conflict: contested only if the current changes differ.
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
  const inner = open.length > 0 && common.length > 0 ? resolve(common, all) : undefined
  const interim = inner?.state ?? REMOVED

  const part = <G extends Group>(g: G): Values[G] | null => {
    if (open.includes(g)) return interim.status === 'live' ? pick(interim, g) : null
    const top = max[g][0]
    return top === undefined ? null : changedTo(top, g)
  }
  const money = part('money')
  const words = part('words')
  const dots = (g: Group): Dot[] => max[g].map((version) => version.dot)
  const moneyFrom = money === null ? null : open.includes('money') ? (inner?.moneyFrom ?? null) : (max.money[0]?.dot ?? null)
  return {
    heads,
    current: { money: dots('money'), words: dots('words') },
    contested,
    open,
    parts: { money, words },
    moneyFrom,
    state: money && words ? { status: 'live', money, words } : REMOVED,
  }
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
// decided between. `kept`: those of them that held what it chose. `was`: the expense as its
// author saw it before writing, null if they saw it removed or it is the add.
export type ExpenseEvent = {
  readonly id: string
  readonly kind: ExpenseEventKind
  readonly author: MemberId
  readonly groups: readonly Group[]
  readonly money: Money | null
  readonly words: Words | null
  readonly was: Values | null
  readonly unseen: readonly string[]
  readonly between: readonly string[]
  readonly kept: readonly string[]
}

// `interim`: groups counted at the last state every side had seen, until someone decides.
// `sides` and `removal` are empty and null unless contested. `rotation`: the seq of the
// version that wrote the money shown, 0 when removed; it rotates conversion ties as the
// seq rotated the split (ADR-0006).
export type ExpenseView = Shown & {
  readonly id: ExpenseId
  readonly rotation: number
  readonly contested: readonly Group[]
  readonly interim: readonly Group[]
  readonly sides: readonly Side[]
  readonly removal: ResolveChoice | null
  readonly history: readonly ExpenseEvent[]
}

const shown = (values: Values | null): Shown =>
  values === null ? { status: 'removed', money: null, words: null } : { status: 'live', money: values.money, words: values.words }

const before = (version: Version, versions: readonly Version[]): Graph | undefined => {
  const past = versions.filter((other) => inPast(other.dot, version))
  return past.length === 0 ? undefined : resolve(past, past)
}

// What its author was looking at once it was written: a group it left alone has the
// value that group had in the fold of what the author had seen.
const holds = (version: Version, seen: Graph | undefined): Values | null => {
  const money = changes(version, 'money') ? changedTo(version, 'money') : seen?.parts.money
  const words = changes(version, 'words') ? changedTo(version, 'words') : seen?.parts.words
  return money && words ? { money, words } : null
}

const choiceOf = (expenseId: ExpenseId, heads: readonly Version[], picked: number | null): ResolveChoice =>
  JSON.stringify([expenseId, heads.map((head) => [head.dot.replica, head.dot.seq]), picked]) as ResolveChoice

const viewOf = (id: ExpenseId, versions: readonly Version[]): ExpenseView => {
  const seen = new Map(versions.map((version) => [key(version.dot), before(version, versions)]))
  const held = (version: Version): Values | null => holds(version, seen.get(key(version.dot)))
  const eventOf = (version: Version): ExpenseEvent => {
    const past = seen.get(key(version.dot))
    const values = held(version)
    const sides = past !== undefined && past.contested.length > 0 ? past : undefined
    const keeps = (head: Version, open: readonly Group[]): boolean => {
      const theirs = held(head)
      if (values === null || theirs === null) return values === theirs
      return open.every((g) => sameContent(theirs[g], values[g]))
    }
    return {
      id: key(version.dot),
      kind: past === undefined ? 'added' : sides ? 'resolved' : values === null ? 'removed' : past.state.status === 'removed' ? 'restored' : 'changed',
      author: version.author,
      groups: GROUPS.filter((g) => changes(version, g)),
      money: values?.money ?? null,
      words: values?.words ?? null,
      was: past?.state.status === 'live' ? { money: past.state.money, words: past.state.words } : null,
      unseen: versions.filter((other) => other !== version && concurrent(other, version)).map((other) => key(other.dot)),
      between: sides ? sides.heads.map((head) => key(head.dot)) : [],
      kept: sides ? sides.heads.filter((head) => keeps(head, sides.open)).map((head) => key(head.dot)) : [],
    }
  }
  const graph = resolve(versions, versions)
  const contested = graph.contested.length > 0
  return {
    id,
    ...shown(graph.state.status === 'live' ? graph.state : null),
    rotation: graph.state.status === 'live' ? (graph.moneyFrom?.seq ?? 0) : 0,
    contested: graph.contested,
    interim: graph.open,
    sides: contested ? graph.heads.map((head, i) => ({ event: key(head.dot), author: head.author, ...shown(held(head)), choose: choiceOf(id, graph.heads, i) })) : [],
    removal: contested ? choiceOf(id, graph.heads, null) : null,
    history: versions.map(eventOf),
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
// Each returns the body of the version to write, or throws an ExpenseError and so
// writes nothing. `records` is what the writer holds.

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

const carrying = (expenseId: ExpenseId, values: Values, groups: readonly Group[]): ExpenseRev => ({
  type: 'expense.rev',
  expenseId,
  ...(groups.includes('money') && { money: values.money }),
  ...(groups.includes('words') && { words: values.words }),
})

export function draftAdd(expenseId: ExpenseId, values: Values): ExpenseRev {
  return { type: 'expense.rev', expenseId, ...checked(values) }
}

// Carries only the groups whose value changes. An edit that changes nothing is refused:
// it would contest a concurrent removal for no reason.
export function draftEdit(records: readonly FoldRecord[], expenseId: ExpenseId, values: Values): ExpenseRev {
  const { state } = settled(records, expenseId)
  if (state.status === 'removed') throw new ExpenseError('removed')
  const next = checked(values)
  const changed = GROUPS.filter((g) => !sameContent(next[g], state[g]))
  if (changed.length === 0) throw new ExpenseError('no-change')
  return carrying(expenseId, next, changed)
}

// A second removal would be concurrent with any restore, and contest it for no reason.
export function draftRemove(records: readonly FoldRecord[], expenseId: ExpenseId, note = ''): ExpenseRemove {
  if (settled(records, expenseId).state.status === 'removed') throw new ExpenseError('removed')
  return { type: 'expense.remove', expenseId, note }
}

// The caller says what comes back. Carries every group, because the removal changed every group.
export function draftRestore(records: readonly FoldRecord[], expenseId: ExpenseId, values: Values): ExpenseRev {
  if (settled(records, expenseId).state.status === 'live') throw new ExpenseError('not-removed')
  return draftAdd(expenseId, values)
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

// Carries the picked side's values for exactly the groups that were showing an interim
// value. Stale if the heads are no longer the ones the choice was offered for.
export function draftResolve(records: readonly FoldRecord[], choice: ResolveChoice): ExpenseRev | ExpenseRemove {
  const read = readChoice(choice)
  if (read === undefined) throw new ExpenseError('stale-view')
  const { expenseId, heads, picked } = read
  const versions = versionsOf(records, expenseId).get(expenseId) ?? []
  const graph = resolve(versions, versions)
  const same = graph.heads.length === heads.length && heads.every((dot, i) => sameDot(dot, graph.heads[i]?.dot ?? { replica: '', seq: 0 }))
  if (!same || graph.contested.length === 0) throw new ExpenseError('stale-view')
  const head = picked === null ? undefined : graph.heads[picked]
  const side = head === undefined ? null : holds(head, before(head, versions))
  return side === null ? { type: 'expense.remove', expenseId, note: '' } : carrying(expenseId, side, graph.open)
}
