// fold(set) -> View: everything a person sees, as a pure function of the set (I4).
import { forFold } from '../record.ts'
import type { RecordSet } from '../set.ts'
import { type Balances, foldBalances } from './balances.ts'
import { type ExpenseView, foldExpenses } from './expenses.ts'
import { foldGroup, foldMembers, type GroupView, type MemberView, type Ordered } from './members.ts'

export type View = {
  readonly group: GroupView | null
  readonly members: readonly MemberView[]
  readonly expenses: readonly ExpenseView[]
  readonly balances: Balances
}

export function fold(set: RecordSet): View {
  const records: Ordered[] = set.records().map((record) => ({ ...forFold(record), lamport: set.lamportOf(record.dot) ?? 0 }))
  const group = foldGroup(records)
  const members = foldMembers(records)
  const expenses = foldExpenses(records)
  return { group, members, expenses, balances: foldBalances(expenses, members, group) }
}
