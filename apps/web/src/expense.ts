// What one expense shows, shared by its detail, its history and the group history.
import { convert, type ExpenseEvent, type ExpenseView, type MemberId, type Money, type Share, type Values } from 'chit-ledger'
import { amount, currencyOf } from './format.ts'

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

export type Merge = { readonly key: string; readonly events: readonly [ExpenseEvent, ExpenseEvent] }

// The latest pair of edits whose authors had not seen each other and that changed different
// groups, so both were kept with nothing to choose (08-merged-no-clash; ADR-0016). None while
// contested or removed, and none that a resolution decided between.
export function mergeOf(e: ExpenseView): Merge | null {
  if (e.status !== 'live' || e.contested.length > 0) return null
  const decided = new Set(e.history.flatMap((event) => event.between))
  const edits = e.history.filter((event) => event.kind === 'changed' && !decided.has(event.id))
  for (let j = edits.length - 1; j > 0; j--) {
    const b = edits[j]
    for (let i = j - 1; i >= 0; i--) {
      const a = edits[i]
      if (a === undefined || b === undefined || !a.unseen.includes(b.id)) continue
      if (a.groups.some((g) => b.groups.includes(g))) continue
      return { key: `${e.id}:${a.id}:${b.id}`, events: [a, b] }
    }
  }
  return null
}

// A row's figure in the group's currency, and in another currency the amount as typed for
// its second line (DESIGN §10.14). One whose rate is to a currency the group no longer uses
// shows as typed, with no second line.
export function rowMoney(money: Money, group: string): { readonly figure: string; readonly typed: string | null } {
  const own = currencyOf(money.currency).digits
  const total = money.currency !== group && money.rate?.to === group ? convert(money.amountMinor, money.rate) : undefined
  if (total === undefined) return { figure: amount(money.amountMinor, own), typed: null }
  return { figure: amount(total, currencyOf(group).digits), typed: `${money.currency} ${amount(money.amountMinor, own)}` }
}
