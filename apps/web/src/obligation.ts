// Each screen's single obligation, derived once from the View (ADR-0015, DESIGN §10.1).
// A Signal can only be made here, so no component can decide to be terracotta by itself
// (DESIGN failure mode 1).
import { compareText, type Debt, type GroupId, type MemberId, type PaymentId, type PaymentView, type View } from 'chit-ledger'
import { amount, currencyOf, firstName } from './format.ts'

declare const signalBrand: unique symbol
export type ActionSignal = { readonly colour: 'action'; readonly [signalBrand]: true }
// The dark card: contested or losable. Never a fill (DESIGN §4), so it never reaches a command.
export type AttendSignal = { readonly colour: 'attend'; readonly [signalBrand]: true }
export type Signal = ActionSignal | AttendSignal

const ACTION = { colour: 'action' } as ActionSignal
const ATTEND = { colour: 'attend' } as AttendSignal

// Above three rows, the wash moves to one summary row (assertion 03).
const REGION_CAP = 3

export type BalanceObligation = {
  readonly signal: ActionSignal
  // The button's words and amount, which repeat the content region's (assertion 04).
  readonly words: string
  readonly amount: string
  // The rows that carry the wash, in drawn order, or the summary row (assertion 03).
  readonly region: readonly MemberId[] | 'summary'
  // The plan's payments from me, largest first: what the tap leads me to pay.
  readonly pays: readonly Debt[]
  // How many people I have a direct balance with, either way: what the summary settles.
  readonly balances: number
}

// Largest first, then member id, so the order never depends on insertion.
export const byAmount = (a: Debt, b: Debt): number => b.amountMinor - a.amountMinor || compareText(a.to, b.to) || compareText(a.from, b.from)

export const isEmptyGroup = (view: View): boolean => !view.expenses.some((e) => e.status === 'live')

// Claims counting in flight: what someone has said they sent, not yet confirmed (ADR-0004).
const inFlight = (p: PaymentView): boolean => p.kind === 'claim' && p.status === 'in-flight' && !p.held && p.uncounted === undefined
export const sentBy = (view: View, me: MemberId): PaymentView[] => view.payments.filter((p) => inFlight(p) && p.from === me)

// What the settlement plan asks me to pay, less what I have said I sent each person.
export const planPays = (view: View, me: MemberId): Debt[] => {
  const sent = sentBy(view, me)
  return view.plan.transfers
    .filter((d) => d.from === me)
    .map((d) => ({ ...d, amountMinor: d.amountMinor - sent.filter((p) => p.to === d.to).reduce((sum, p) => sum + p.amountMinor, 0) }))
    .filter((d) => d.amountMinor > 0)
    .sort(byAmount)
}
export const planPaysMe = (view: View, me: MemberId): Debt[] => view.plan.transfers.filter((d) => d.to === me).sort(byAmount)

// Whether the plan's payments are my direct debts as they stand, so the rows are the move.
export function paysAsOwed(view: View, me: MemberId): boolean {
  const pays = planPays(view, me)
  const owe = view.balances.pairwise.filter((d) => d.from === me).sort(byAmount)
  // Anyone owing me makes the plan's total smaller than my debts, so they never match.
  return pays.length === owe.length && pays.every((d, i) => d.to === owe[i]?.to && d.amountMinor === owe[i]?.amountMinor)
}

// My move is what the settlement plan asks of me (DESIGN §10.34, ADR-0005 2026-12-07). What
// I am owed needs the other person (assertion 05); adding an expense is never a money move
// (DESIGN §4). Where the plan pays my debts as they stand, their rows carry the wash; where
// it routes the money otherwise, one summary row does, and the rows stay plain.
export function balanceObligation(view: View, me: MemberId): BalanceObligation | null {
  if (view.group === null) return null
  const pays = planPays(view, me)
  if (pays.length === 0) return null
  const { digits } = currencyOf(view.group.currency)
  const total = amount(
    pays.reduce((sum, d) => sum + d.amountMinor, 0),
    digits,
  )
  const balances = view.balances.pairwise.filter((d) => d.from === me || d.to === me).length
  const [only] = pays
  if (paysAsOwed(view, me)) {
    if (pays.length === 1 && only !== undefined) {
      const name = view.members.find((m) => m.id === only.to)?.name ?? ''
      return { signal: ACTION, words: `Pay ${firstName(name)}`, amount: total, region: [only.to], pays, balances }
    }
    const region = pays.length <= REGION_CAP ? pays.map((d) => d.to) : 'summary'
    return { signal: ACTION, words: `Settle ${pays.length} balances`, amount: total, region, pays, balances }
  }
  // It counts people who owe me too, so balances, not debts (owner, 2026-12-07; DESIGN §4).
  const words = `Settle ${balances} ${balances === 1 ? 'balance' : 'balances'}`
  return { signal: ACTION, words, amount: total, region: 'summary', pays, balances }
}

export type ConfirmObligation = { readonly signal: ActionSignal; readonly payment: PaymentId }

// The payee's answer is a money move (DESIGN §4): the oldest claim to me still waiting for it.
// Not once I said it has not arrived, nor while it may duplicate a record (ADR-0004).
export function confirmObligation(view: View, me: MemberId): ConfirmObligation | null {
  const waiting = view.payments.find((p) => inFlight(p) && p.to === me && !p.notArrived)
  return waiting === undefined ? null : { signal: ACTION, payment: waiting.id }
}

// One next money move per screen (assertion 01). Answering a claim comes first: someone is
// waiting on it, and my own payment stays mine to make (a local choice, DESIGN §10).
export function screenObligation(view: View, me: MemberId): { readonly confirm: ConfirmObligation | null; readonly pay: BalanceObligation | null } {
  const confirm = confirmObligation(view, me)
  return { confirm, pay: confirm === null ? balanceObligation(view, me) : null }
}

export type GroupEntry = { readonly group: GroupId; readonly view: View; readonly me: MemberId }

export type GroupNeed = 'contested' | 'confirm' | 'owe' | 'reopen' | 'sent' | 'empty' | 'owed' | 'square'

// A request to reopen a settlement, waiting for my answer (09-reopen-5).
export function reopenAsked(view: View, me: MemberId): PaymentView | undefined {
  return view.payments.find((p) => {
    const latest = p.reopen[p.reopen.length - 1]
    return p.status === 'confirmed' && !p.held && (p.from === me || p.to === me) && latest?.answer === 'pending' && latest.by !== me
  })
}

// What a group asks of me, at group level (DESIGN §10.32), as the plan says (§10.34). The dark
// card wins over terracotta.
export function groupNeed(view: View, me: MemberId): GroupNeed {
  if (view.expenses.some((e) => e.contested.length > 0) || view.payments.some((p) => p.duplicates.some((d) => d.decision === 'contested'))) return 'contested'
  if (confirmObligation(view, me) !== null) return 'confirm'
  if (planPays(view, me).length > 0) return 'owe'
  // A question with no money move: under Needs you, quiet; a money row wins (owner, 2026-12-10).
  if (reopenAsked(view, me) !== undefined) return 'reopen'
  if (sentBy(view, me).length > 0) return 'sent'
  if (isEmptyGroup(view)) return 'empty'
  return planPaysMe(view, me).length > 0 ? 'owed' : 'square'
}

export const owedBy = (view: View, me: MemberId): number => planPays(view, me).reduce((sum, d) => sum + d.amountMinor, 0)

const groupName = (entry: GroupEntry): string => entry.view.group?.name ?? ''

export const byGroupName = (a: GroupEntry, b: GroupEntry): number => compareText(groupName(a), groupName(b)) || compareText(a.group, b.group)

export type GroupsObligation = {
  // Groups waiting for my answer, then groups where I owe, largest first: NEEDS YOU.
  readonly owe: readonly GroupId[]
  // Then groups with a question that moves no money, by name: NEEDS YOU, never washed.
  readonly asked: readonly GroupId[]
  readonly contested: readonly GroupId[]
  // The washed rows, or the summary row above them at four or more (assertion 03).
  readonly region: readonly GroupId[] | 'summary'
  readonly action: ActionSignal
  readonly attend: AttendSignal
}

export function groupsObligation(entries: readonly GroupEntry[]): GroupsObligation {
  // A claim waiting for my answer first: someone is waiting on it.
  const confirm = entries
    .filter((e) => groupNeed(e.view, e.me) === 'confirm')
    .sort(byGroupName)
    .map((e) => e.group)
  const pay = entries
    .filter((e) => groupNeed(e.view, e.me) === 'owe')
    .sort((a, b) => owedBy(b.view, b.me) - owedBy(a.view, a.me) || byGroupName(a, b))
    .map((e) => e.group)
  const owe = [...confirm, ...pay]
  const contested = entries
    .filter((e) => groupNeed(e.view, e.me) === 'contested')
    .sort(byGroupName)
    .map((e) => e.group)
  const asked = entries
    .filter((e) => groupNeed(e.view, e.me) === 'reopen')
    .sort(byGroupName)
    .map((e) => e.group)
  return { owe, asked, contested, region: owe.length > REGION_CAP ? 'summary' : owe, action: ACTION, attend: ATTEND }
}
