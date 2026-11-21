// Each screen's single obligation, derived once from the View (ADR-0015, DESIGN §10.1).
// A Signal can only be made here, so no component can decide to be yellow by itself
// (DESIGN failure mode 1).
import { compareText, type Debt, type MemberId, type View } from 'chit-ledger'
import { amount, currencyOf, firstName } from './format.ts'

declare const signalBrand: unique symbol
export type Signal = { readonly colour: 'action'; readonly [signalBrand]: true }

const ACTION = { colour: 'action' } as Signal

// DESIGN §4: above three rows, content yellow collapses to one summary row.
const REGION_CAP = 3

export type BalanceObligation = {
  readonly signal: Signal
  // The command button's words, which repeat the content region's (assertion 04).
  readonly words: string
  // The rows that carry the signal, in drawn order, or the summary row.
  readonly region: readonly MemberId[] | 'summary'
  readonly debts: readonly Debt[]
  readonly totalMinor: number
}

// Largest first, then member id, so the order never depends on insertion.
export const byAmount = (a: Debt, b: Debt): number => b.amountMinor - a.amountMinor || compareText(a.to, b.to) || compareText(a.from, b.from)

// What I owe is my next move; what I am owed needs the other person (assertion 05).
export function balanceObligation(view: View, me: MemberId): BalanceObligation | null {
  const debts = view.balances.pairwise.filter((d) => d.from === me).sort(byAmount)
  if (debts.length === 0 || view.group === null) return null
  const { digits } = currencyOf(view.group.currency)
  const totalMinor = debts.reduce((sum, d) => sum + d.amountMinor, 0)
  const total = amount(totalMinor, digits)
  const [only] = debts
  if (debts.length === 1 && only !== undefined) {
    const name = view.members.find((m) => m.id === only.to)?.name ?? ''
    return { signal: ACTION, words: `PAY ${firstName(name).toUpperCase()} ${total}`, region: [only.to], debts, totalMinor }
  }
  if (debts.length <= REGION_CAP) {
    return { signal: ACTION, words: `PAY ${debts.length} PEOPLE ${total}`, region: debts.map((d) => d.to), debts, totalMinor }
  }
  return { signal: ACTION, words: `SETTLE ${debts.length} DEBTS ${total}`, region: 'summary', debts, totalMinor }
}
