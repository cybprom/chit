// Net and pairwise balances: a plain sum over live expenses (ARCHITECTURE §5).
import { compareText } from '../clock.ts'
import { convert, divideShares, type Payer, type Share, scale } from '../money.ts'
import type { MemberId } from '../record.ts'
import type { ExpenseView, Money } from './expenses.ts'
import type { GroupView, MemberView } from './members.ts'
import type { PaymentView } from './payments.ts'

// Positive: the group owes this member.
export type Balance = { readonly member: MemberId; readonly amountMinor: number }
export type Debt = { readonly from: MemberId; readonly to: MemberId; readonly amountMinor: number }
// net and pairwise count confirmed payments. inFlight: claims not yet confirmed, summed per
// direction; they move no balance. Held claims count in neither (ADR-0004).
export type Balances = { readonly net: readonly Balance[]; readonly pairwise: readonly Debt[]; readonly inFlight: readonly Debt[] }

export type Uncounted = 'foreign-currency' | 'unknown-member'

type Counted = { readonly payers: readonly Payer[]; readonly shares: readonly Share[] }

// In the group's currency: as written, or converted at the rate frozen into it (ADR-0006).
// Undefined if it has no rate to the group's currency or converts past a safe integer.
const inGroupCurrency = (money: Money, group: GroupView | null, rotation: number): Counted | undefined => {
  if (group === null) return undefined
  const { amountMinor, currency, payers, split, rate } = money
  if (currency === group.currency) return { payers, shares: split.shares }
  if (rate?.to !== group.currency) return undefined
  const to = convert(amountMinor, rate)
  return to === undefined ? undefined : { payers: scale(payers, amountMinor, to, rotation), shares: scale(split.shares, amountMinor, to, rotation) }
}

// Its amount in the group's currency, as the balances count it; undefined if it cannot be.
export function convertedOf(money: Money | null, group: GroupView | null): number | undefined {
  if (group === null || money === null) return undefined
  if (money.currency === group.currency) return money.amountMinor
  return money.rate?.to === group.currency ? convert(money.amountMinor, money.rate) : undefined
}

// Why a live expense counts for nothing: money the fold cannot fully interpret is not
// counted rather than counted wrongly. With no group there is no currency to match.
export function uncounted(e: ExpenseView, members: ReadonlySet<MemberId>, group: GroupView | null): Uncounted | undefined {
  if (e.status !== 'live') return undefined
  if (inGroupCurrency(e.money, group, e.rotation) === undefined) return 'foreign-currency'
  const named = [...e.money.payers, ...e.money.split.shares]
  if (!named.every((x) => members.has(x.member))) return 'unknown-member'
  return undefined
}

export function foldBalances(expenses: readonly ExpenseView[], members: readonly MemberView[], group: GroupView | null, payments: readonly PaymentView[] = []): Balances {
  const ids = members.map((m) => m.id).sort(compareText)
  const known = new Set(ids)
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
    if (e.status !== 'live' || uncounted(e, known, group) !== undefined) continue
    const counted = inGroupCurrency(e.money, group, e.rotation)
    if (counted === undefined) continue
    const { payers, shares } = counted
    for (const payer of payers) net.set(payer.member, (net.get(payer.member) ?? 0) + payer.amountMinor)
    for (const share of shares) net.set(share.member, (net.get(share.member) ?? 0) - share.amountMinor)
    // Each payer receives exactly what they paid, so pairwise agrees with net (ADR-0016).
    for (const row of divideShares(shares, payers)) owe(row.from, row.to, row.amountMinor)
  }

  const flight = new Map<string, Debt>()
  for (const p of payments) {
    // A held claim may be the same money as a record that already counts (ADR-0004).
    if (p.uncounted !== undefined || p.status === 'void' || p.held) continue
    if (p.status === 'confirmed') {
      net.set(p.from, (net.get(p.from) ?? 0) + p.amountMinor)
      net.set(p.to, (net.get(p.to) ?? 0) - p.amountMinor)
      owe(p.to, p.from, p.amountMinor)
      continue
    }
    const k = `${p.from}\u0000${p.to}`
    flight.set(k, { from: p.from, to: p.to, amountMinor: (flight.get(k)?.amountMinor ?? 0) + p.amountMinor })
  }
  const byPair = (a: Debt, b: Debt): number => compareText(a.from, b.from) || compareText(a.to, b.to)

  const pairwise = [...pairs.values()]
    .filter((p) => p.amountMinor !== 0)
    .map((p) => (p.amountMinor > 0 ? { from: p.low, to: p.high, amountMinor: p.amountMinor } : { from: p.high, to: p.low, amountMinor: -p.amountMinor }))
    .sort(byPair)
  return { net: ids.map((id) => ({ member: id, amountMinor: net.get(id) ?? 0 })), pairwise, inFlight: [...flight.values()].sort(byPair) }
}
