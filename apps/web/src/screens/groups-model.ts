// What the group list shows, as data (02-groups-*). Signal colour comes only from the
// obligation passed in (DESIGN §10.1).
import { compareText, type GroupId, type MemberId, type PaymentId, type View } from 'chit-ledger'
import { amount, currencyOf, firstName } from '../format.ts'
import { type ActionSignal, byGroupName, confirmObligation, type GroupEntry, type GroupsObligation, groupNeed, planPays, planPaysMe, reopenAsked, sentBy } from '../obligation.ts'
import { type Face, faceOf, stack } from '../people.ts'
import { type ContestedCard, contestedCards, inWords, listOf } from './balance-model.ts'
import { duplicateCards } from './duplicate-model.ts'

export type GroupRow = {
  readonly group: GroupId
  readonly name: string
  readonly faces: readonly Face[]
  readonly more: number
  readonly line: string
  // Null where no figure means anything: square for me, nothing added, settled.
  readonly amount: string | null
  readonly signal: ActionSignal | undefined
}

export type GroupsSummary = {
  readonly title: string
  readonly line: string
  readonly lineOpen: string
  readonly amount: string | null
  readonly signal: ActionSignal
  readonly showAll: string
}

export type GroupContested = ContestedCard & {
  readonly group: GroupId
  readonly expense: string | null
  readonly duplicate: { readonly claim: PaymentId; readonly record: PaymentId } | null
}

export type GroupsScreen = {
  readonly needs: { readonly aside: string | null; readonly rows: readonly GroupRow[]; readonly summary: GroupsSummary | null } | null
  // `expense` or `duplicate`: the one question to choose for; both null when several are, and
  // the group is opened instead.
  readonly contested: readonly GroupContested[]
  readonly ticking: readonly GroupRow[]
  readonly settled: { readonly words: string; readonly rows: readonly GroupRow[] } | null
}

const nameOf = (e: GroupEntry): string => e.view.group?.name ?? ''
const currencyCode = (e: GroupEntry): string => e.view.group?.currency ?? ''
const money = (e: GroupEntry, minor: number): string => amount(minor, currencyOf(currencyCode(e)).digits)
const firstOf = (view: View, id: string): string => firstName(view.members.find((m) => m.id === id)?.name ?? '')
// Figures are what the plan asks (DESIGN §10.34); lines name direct balances where the plan
// pays them as they stand.
const owes = (e: GroupEntry) => planPays(e.view, e.me)
const owedTo = (e: GroupEntry) => planPaysMe(e.view, e.me)
const sum = (debts: readonly { amountMinor: number }[]): number => debts.reduce((total, d) => total + d.amountMinor, 0)
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function rowOf(e: GroupEntry, line: string, minor: number | null, signal: ActionSignal | undefined): GroupRow {
  const others = e.view.members.filter((m) => m.id !== e.me).map((m) => faceOf(e.view, m.id, m.name))
  return { group: e.group, name: nameOf(e), ...stack(others), line, amount: minor === null ? null : money(e, minor), signal }
}

// The plan's payments, as the balance's rows say them (owner, 2026-12-11; DESIGN §10.34). A
// third payee is counted, not named (owner, 2026-11-23).
function oweLine(e: GroupEntry): string {
  const names = owes(e).map((d) => firstOf(e.view, d.to))
  return names.length > 2 ? `You pay ${names.length} people` : `You pay ${listOf(names)}`
}

// The claim waiting for my answer, and its amount (DESIGN §4: the payee's move).
function asked(e: GroupEntry): { line: string; minor: number } | null {
  const id = confirmObligation(e.view, e.me)?.payment
  const p = e.view.payments.find((x) => x.id === id)
  return p === undefined ? null : { line: `${firstOf(e.view, p.from)} says they sent it`, minor: p.amountMinor }
}

function owedLine(e: GroupEntry): string {
  const payers = owedTo(e)
  const [only] = payers
  return payers.length === 1 && only !== undefined ? `${firstOf(e.view, only.from)} pays you` : `${payers.length} people pay you`
}

// One card per group, however many of its questions are open (DESIGN §10.19). With one, its
// button opens that question's screen; with several, the group (owner, 2026-12-07).
function contestedOf(e: GroupEntry): GroupContested {
  const cards = contestedCards(e.view, e.me, () => ['It needs someone to choose.'])
  const twice = duplicateCards(e.view, e.me)
  const [only] = cards
  const [pair] = twice
  if (cards.length === 1 && twice.length === 0 && only !== undefined) return { ...only, group: e.group, expense: only.id, duplicate: null, title: `${nameOf(e)}: ${only.title}` }
  if (twice.length === 1 && cards.length === 0 && pair !== undefined)
    return { id: pair.id, title: `${nameOf(e)}: ${pair.title}`, body: pair.body, action: pair.action, group: e.group, expense: null, duplicate: { claim: pair.claim, record: pair.record } }
  const n = cards.length + twice.length
  return {
    group: e.group,
    expense: null,
    duplicate: null,
    id: e.group,
    title: twice.length === 0 ? `${nameOf(e)}: ${inWords(n)} expenses have more than one version` : `${nameOf(e)}: ${inWords(n)} questions need someone to choose`,
    body: ['They need someone to choose.'],
    action: 'Choose a version',
  }
}

export function groupsScreen(entries: readonly GroupEntry[], obligation: GroupsObligation): GroupsScreen {
  const byId = new Map(entries.map((e) => [e.group, e]))
  const entriesOf = (groups: readonly GroupId[]): GroupEntry[] => groups.flatMap((g) => byId.get(g) ?? [])
  const washed = obligation.region === 'summary' ? [] : obligation.region

  const oweEntries = entriesOf(obligation.owe)
  const rows = oweEntries.map((e) => {
    const signal = washed.includes(e.group) ? obligation.action : undefined
    const answer = asked(e)
    return answer === null ? rowOf(e, oweLine(e), sum(owes(e)), signal) : rowOf(e, answer.line, answer.minor, signal)
  })
  // Quiet rows after the money: a question waiting on me, named (owner, 2026-12-10).
  const askedEntries = entriesOf(obligation.asked)
  for (const e of askedEntries) {
    const p = reopenAsked(e.view, e.me)
    if (p !== undefined) rows.push(rowOf(e, `${firstOf(e.view, p.from === e.me ? p.to : p.from)} asks to reopen`, p.amountMinor, undefined))
  }
  const currencies = new Set(oweEntries.map(currencyCode))
  const [first] = oweEntries
  const summary: GroupsSummary | null =
    obligation.region !== 'summary'
      ? null
      : {
          title: `${rows.length} groups need you`,
          line: listOf([...oweEntries, ...askedEntries].map(nameOf)),
          lineOpen: 'Tap a group to open it',
          // Minor units of two currencies do not add, and a claim to answer is not a sum to pay.
          amount: currencies.size === 1 && first !== undefined && askedEntries.length === 0 && oweEntries.every((e) => asked(e) === null) ? money(first, oweEntries.reduce((total, e) => total + sum(owes(e)), 0)) : null,
          signal: obligation.action,
          showAll: `Show all ${rows.length}`,
        }

  const need = (kind: ReturnType<typeof groupNeed>) => entries.filter((e) => groupNeed(e.view, e.me) === kind)
  const square = need('square').sort(byGroupName)
  const sent = need('sent')
    .sort(byGroupName)
    .map((e) => rowOf(e, `On its way to ${listOf([...new Set(sentBy(e.view, e.me).map((p) => p.to))].sort(compareText).map((id) => firstOf(e.view, id)))}`, sum(sentBy(e.view, e.me)), undefined))
  const owed = need('owed')
    .sort((a, b) => sum(owedTo(b)) - sum(owedTo(a)) || byGroupName(a, b))
    .map((e) => rowOf(e, owedLine(e), sum(owedTo(e)), undefined))
  // Square for me while others still owe each other: ticking along, with no figure. Everyone
  // square is every net zero: direct balances can outlive a plan everyone followed.
  const allSquare = (e: GroupEntry) => e.view.balances.net.every((b) => b.amountMinor === 0)
  const squareHere = square.filter((e) => !allSquare(e)).map((e) => rowOf(e, 'You’re square here', null, undefined))
  const empty = need('empty')
    .sort(byGroupName)
    .map((e) => rowOf(e, 'Nothing added yet', null, undefined))
  const settled = square.filter(allSquare).map((e) => rowOf(e, 'Everyone is square', null, undefined))

  return {
    needs: rows.length === 0 ? null : { aside: summary === null ? plural(rows.length, 'group', 'groups') : null, rows, summary },
    contested: entriesOf(obligation.contested).map(contestedOf),
    ticking: [...sent, ...owed, ...squareHere, ...empty],
    settled: settled.length === 0 ? null : { words: plural(settled.length, 'settled group', 'settled groups'), rows: settled },
  }
}

// Everyone square here: what the move link calls a settled group (ADR-0019 amendment 2026-12-12).
export const settledGroup = (view: View, me: MemberId): boolean => groupNeed(view, me) === 'square' && view.balances.net.every((b) => b.amountMinor === 0)
