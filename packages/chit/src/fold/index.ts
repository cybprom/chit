// fold(set) -> View: everything a person sees, as a pure function of the set (I4).
import type { Dot } from '../clock.ts'
import { forFold } from '../record.ts'
import type { RecordSet } from '../set.ts'
import { type Balances, convertedOf, foldBalances, type Uncounted, uncounted } from './balances.ts'
import { type ExpenseView, foldExpenses } from './expenses.ts'
import { foldGroup, foldMembers, type GroupView, type MemberView, type Ordered } from './members.ts'
import { foldPayments, type PaymentView } from './payments.ts'
import { foldPeople, type PersonView } from './people.ts'
import { type Plan, simplify } from './simplify.ts'

// `uncounted`: why a live expense counts for nothing in the balances, if it does.
// `added`: the lamport of its first version. For ordering lists, never shown: sync
// order is not a time (DESIGN §4). Concurrent expenses may tie.
// `converted`: its amount in the group's currency at its frozen rate (ADR-0006); undefined
// when it cannot be converted.
export type CountedExpenseView = ExpenseView & { readonly uncounted: Uncounted | undefined; readonly added: number; readonly converted: number | undefined }
// `added`: the lamport of its claim or record, as for an expense.
export type CountedPaymentView = PaymentView & { readonly added: number }

const dotOf = (event: string): Dot => {
  const at = event.lastIndexOf(':')
  return { replica: event.slice(0, at), seq: Number(event.slice(at + 1)) }
}

export type View = {
  readonly group: GroupView | null
  readonly members: readonly MemberView[]
  // In member order: who added each, their invites and their phones (ADR-0021).
  readonly people: readonly PersonView[]
  readonly expenses: readonly CountedExpenseView[]
  readonly payments: readonly CountedPaymentView[]
  readonly balances: Balances
  readonly plan: Plan
}

export function fold(set: RecordSet): View {
  const lamport = (event: string): number => set.lamportOf(dotOf(event)) ?? 0
  const records: Ordered[] = set.records().map((record) => ({ ...forFold(record), lamport: set.lamportOf(record.dot) ?? 0 }))
  const group = foldGroup(records)
  const members = foldMembers(records)
  const expenses = foldExpenses(records)
  const known = new Set(members.map((m) => m.id))
  const payments = foldPayments(records, known)
  const balances = foldBalances(expenses, members, group, payments)
  return {
    group,
    members,
    people: foldPeople(records),
    expenses: expenses.map((e) => ({
      ...e,
      uncounted: uncounted(e, known, group),
      added: Math.min(...e.history.map((event) => lamport(event.id))),
      converted: convertedOf(e.money, group),
    })),
    payments: payments.map((p) => ({ ...p, added: Math.min(...p.history.map((event) => lamport(event.id))) })),
    balances,
    plan: simplify(balances.net, balances.pairwise),
  }
}
