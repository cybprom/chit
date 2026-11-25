// What one expense shows, shared by its detail, its history and the group history.
import type { ExpenseEvent, ExpenseView, MemberId, Share, Values } from 'chit-ledger'

const removes = (event: ExpenseEvent): boolean => event.kind === 'removed' || (event.kind === 'resolved' && event.money === null)

// The last removal in causal order, if the expense ends removed.
export function lastRemoval(e: ExpenseView): ExpenseEvent | undefined {
  return [...e.history].reverse().find(removes)
}

// Live, its values. Removed, what the removal's author was looking at (07-expense-5); with
// no such state, the first side that has values.
export function shownValues(e: ExpenseView): Values | null {
  if (e.status === 'live') return { money: e.money, words: e.words }
  const was = lastRemoval(e)?.was
  if (was) return was
  for (const side of e.sides) if (side.status === 'live') return { money: side.money, words: side.words }
  return null
}

// Who gets a leftover unit of an equal split (assertion 22): everyone above the smallest share.
export function extraOf(shares: readonly Share[]): readonly MemberId[] {
  const base = Math.min(...shares.map((s) => s.amountMinor))
  return shares.filter((s) => s.amountMinor > base).map((s) => s.member)
}
