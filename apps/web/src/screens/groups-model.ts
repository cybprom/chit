// What screen 04 shows, as data. Signal colour comes only from the obligation passed in.
import type { GroupId } from 'chit-ledger'
import { amount, currencyOf, firstName } from '../format.ts'
import { byAmount, byGroupName, type GroupEntry, type GroupsObligation, groupNeed, owedBy, type Signal } from '../obligation.ts'

export type GroupRowModel = {
  readonly group: GroupId
  readonly name: string
  readonly meta: string
  readonly amount: string
  readonly signal: Signal | undefined
  // A 0.00 that means nothing (DESIGN §1, --ink-disabled).
  readonly zero: boolean
}

export type GroupsScreen = {
  readonly needs: {
    readonly label: string
    readonly labelSignal: Signal | undefined
    readonly summary: { readonly name: string; readonly meta: string; readonly signal: Signal } | null
    readonly rows: readonly GroupRowModel[]
  } | null
  readonly ticking: readonly GroupRowModel[]
  readonly settled: readonly { readonly group: GroupId; readonly name: string }[]
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
const people = (entry: GroupEntry): string => plural(entry.view.members.length, 'PERSON', 'PEOPLE')
const nameOf = (entry: GroupEntry): string => entry.view.group?.name ?? ''
const digitsOf = (entry: GroupEntry): number => currencyOf(entry.view.group?.currency ?? '').digits
const netOf = (entry: GroupEntry): number => entry.view.balances.net.find((b) => b.member === entry.me)?.amountMinor ?? 0

function oweMeta(entry: GroupEntry): string {
  const debts = entry.view.balances.pairwise.filter((d) => d.from === entry.me).sort(byAmount)
  const [only] = debts
  const whom = debts.length === 1 && only !== undefined ? firstName(entry.view.members.find((m) => m.id === only.to)?.name ?? '').toUpperCase() : `${debts.length} PEOPLE`
  return `YOU OWE ${whom} · ${people(entry)}`
}

function contestedMeta(entry: GroupEntry): string {
  const n = entry.view.expenses.filter((e) => e.contested.length > 0).length
  return n === 1 ? 'ONE EXPENSE NEEDS A DECISION' : `${n} EXPENSES NEED A DECISION`
}

export function groupsScreen(entries: readonly GroupEntry[], obligation: GroupsObligation): GroupsScreen {
  const byId = new Map(entries.map((e) => [e.group, e]))
  const entryOf = (group: GroupId): GroupEntry[] => {
    const found = byId.get(group)
    return found === undefined ? [] : [found]
  }
  const yellow = obligation.region === 'summary' ? [] : obligation.region

  const owe: GroupRowModel[] = obligation.owe.flatMap(entryOf).map((e) => ({
    group: e.group,
    name: nameOf(e),
    meta: oweMeta(e),
    amount: amount(owedBy(e.view, e.me), digitsOf(e)),
    signal: yellow.includes(e.group) ? obligation.action : undefined,
    zero: false,
  }))
  const contested: GroupRowModel[] = obligation.contested.flatMap(entryOf).map((e) => ({
    group: e.group,
    name: nameOf(e),
    meta: contestedMeta(e),
    amount: amount(netOf(e), digitsOf(e)),
    signal: obligation.attend,
    zero: false,
  }))

  const rows = [...owe, ...contested]
  const summary = obligation.region === 'summary' ? { name: `${obligation.owe.length} GROUPS NEED YOU`, meta: 'YOU OWE — YOUR MOVE', signal: obligation.action } : null
  const lit = summary !== null || owe.some((r) => r.signal !== undefined)

  const owed = entries
    .filter((e) => groupNeed(e.view, e.me) === 'owed')
    .sort((a, b) => netOf(b) - netOf(a) || byGroupName(a, b))
    .map((e) => ({ group: e.group, name: nameOf(e), meta: `OWED TO YOU · ${people(e)}`, amount: amount(netOf(e), digitsOf(e)), signal: undefined, zero: false }))
  const empty = entries
    .filter((e) => groupNeed(e.view, e.me) === 'empty')
    .sort(byGroupName)
    .map((e) => ({ group: e.group, name: nameOf(e), meta: `NOTHING ADDED YET · ${people(e)}`, amount: amount(0, digitsOf(e)), signal: undefined, zero: true }))
  const settled = entries
    .filter((e) => groupNeed(e.view, e.me) === 'square')
    .sort(byGroupName)
    .map((e) => ({ group: e.group, name: nameOf(e) }))

  return {
    needs: rows.length === 0 ? null : { label: `NEEDS YOU · ${rows.length}`, labelSignal: lit ? obligation.action : undefined, summary, rows },
    ticking: [...owed, ...empty],
    settled,
  }
}

