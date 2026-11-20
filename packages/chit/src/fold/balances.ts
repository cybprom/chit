// Net and pairwise balances: a plain sum over live expenses (ARCHITECTURE §5).
import { compareText } from '../clock.ts'
import type { MemberId } from '../record.ts'
import type { ExpenseView } from './expenses.ts'
import type { GroupView, MemberView } from './members.ts'

// Positive: the group owes this member.
export type Balance = { readonly member: MemberId; readonly amountMinor: number }
export type Debt = { readonly from: MemberId; readonly to: MemberId; readonly amountMinor: number }
export type Balances = { readonly net: readonly Balance[]; readonly pairwise: readonly Debt[] }

// An expense naming a non-member, or in a currency other than the group's, is shown but
// not counted: money the fold cannot fully interpret is not counted rather than counted wrongly.
export function foldBalances(expenses: readonly ExpenseView[], members: readonly MemberView[], group: GroupView | null): Balances {
  const ids = members.map((m) => m.id).sort(compareText)
  const net = new Map(ids.map((id) => [id, 0]))
  // Keyed by the ordered pair; positive means the lower id owes the higher.
  const pairs = new Map<string, { low: MemberId; high: MemberId; amountMinor: number }>()
  const owe = (from: MemberId, to: MemberId, amountMinor: number): void => {
    if (from === to || amountMinor === 0) return
    const [low, high, sign] = compareText(from, to) < 0 ? [from, to, 1] : [to, from, -1]
    const k = `${low}\u0000${high}`
    const pair = pairs.get(k) ?? { low, high, amountMinor: 0 }
    pairs.set(k, { ...pair, amountMinor: pair.amountMinor + sign * amountMinor })
  }

  for (const e of expenses) {
    if (e.status !== 'live' || group === null || e.money.currency !== group.currency) continue
    const { paidBy, amountMinor, split } = e.money
    if (!net.has(paidBy) || !split.shares.every((s) => net.has(s.member))) continue
    net.set(paidBy, (net.get(paidBy) ?? 0) + amountMinor)
    for (const share of split.shares) {
      net.set(share.member, (net.get(share.member) ?? 0) - share.amountMinor)
      owe(share.member, paidBy, share.amountMinor)
    }
  }

  const pairwise = [...pairs.values()]
    .filter((p) => p.amountMinor !== 0)
    .map((p) => (p.amountMinor > 0 ? { from: p.low, to: p.high, amountMinor: p.amountMinor } : { from: p.high, to: p.low, amountMinor: -p.amountMinor }))
    .sort((a, b) => compareText(a.from, b.from) || compareText(a.to, b.to))
  return { net: ids.map((id) => ({ member: id, amountMinor: net.get(id) ?? 0 })), pairwise }
}
