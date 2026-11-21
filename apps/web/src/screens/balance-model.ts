// What screen 03 shows, as data. Signal colour comes only from the obligation passed in.
import { compareText, type CountedExpenseView, type MemberId, type View } from 'chit-ledger'
import { amount, currencyOf, initials } from '../format.ts'
import { type BalanceObligation, byAmount, type Signal } from '../obligation.ts'

export type PersonRowModel = {
  readonly member: MemberId
  readonly name: string
  readonly meta: string
  readonly amount: string
  readonly signal: Signal | undefined
}

export type SummaryRowModel = { readonly name: string; readonly meta: string; readonly amount: string; readonly signal: Signal }
export type RecentRowModel = { readonly id: string; readonly description: string; readonly payer: string; readonly amount: string }
export type Chip = { readonly key: string } & ({ readonly text: string; readonly me: boolean } | { readonly more: number })
export type Hero = { readonly label: string; readonly glyph: string; readonly amount: string }
export type Command = { readonly words: string; readonly signal: Signal }

export type BalanceScreen = {
  readonly title: string
  readonly chips: readonly Chip[]
  readonly hero: Hero
  readonly summary: SummaryRowModel | null
  readonly rows: readonly PersonRowModel[]
  readonly recent: readonly RecentRowModel[]
  readonly command: Command | null
}

const RECENT = 3
// Others shown as initials before the rest become a count (DESIGN §10.17; screen 17).
const CHIPS = 3

const counted = (view: View): CountedExpenseView[] => view.expenses.filter((e) => e.status === 'live' && e.uncounted === undefined)

// An entry between two people: one paid and the other had a share.
const entriesBetween = (expenses: readonly CountedExpenseView[], me: MemberId, them: MemberId): number =>
  expenses.filter((e) => {
    if (e.money === null) return false
    const share = (member: MemberId) => e.money?.split.shares.some((s) => s.member === member && s.amountMinor > 0) ?? false
    return (e.money.paidBy === me && share(them)) || (e.money.paidBy === them && share(me))
  }).length

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

export function balanceScreen(view: View, me: MemberId, obligation: BalanceObligation | null): BalanceScreen {
  const { glyph, digits } = currencyOf(view.group?.currency ?? '')
  const nameOf = (id: MemberId): string => view.members.find((m) => m.id === id)?.name ?? ''
  const expenses = counted(view)
  const regionRows = obligation !== null && obligation.region !== 'summary' ? obligation.region : []
  const single = regionRows.length === 1

  const owe: PersonRowModel[] = view.balances.pairwise
    .filter((d) => d.from === me)
    .sort(byAmount)
    .map((d) => {
      const signal = regionRows.includes(d.to) ? obligation?.signal : undefined
      return { member: d.to, name: nameOf(d.to), meta: single && signal ? 'YOU OWE — YOUR MOVE' : 'YOU OWE', amount: amount(d.amountMinor, digits), signal }
    })
  const owed: PersonRowModel[] = view.balances.pairwise
    .filter((d) => d.to === me)
    .sort((a, b) => b.amountMinor - a.amountMinor || compareText(a.from, b.from))
    .map((d) => ({
      member: d.from,
      name: nameOf(d.from),
      meta: `OWES YOU · ${plural(entriesBetween(expenses, me, d.from), 'ENTRY', 'ENTRIES')}`,
      amount: amount(d.amountMinor, digits),
      signal: undefined,
    }))

  const net = view.balances.net.find((b) => b.member === me)?.amountMinor ?? 0
  const recent = [...expenses]
    .sort((a, b) => b.added - a.added || compareText(b.id, a.id))
    .slice(0, RECENT)
    .flatMap((e) =>
      e.money === null || e.words === null
        ? []
        : [{ id: e.id, description: e.words.description, payer: e.money.paidBy === me ? 'you' : nameOf(e.money.paidBy), amount: amount(e.money.amountMinor, digits) }],
    )

  const others = view.members
    .filter((m) => m.id !== me)
    .sort((a, b) => compareText(a.name, b.name) || compareText(a.id, b.id))
  const shown: Chip[] = others.slice(0, CHIPS).map((m) => ({ key: m.id, text: initials(m.name), me: false }))
  const chips: Chip[] = [...shown, ...(others.length > CHIPS ? [{ key: 'more', more: others.length - CHIPS }] : []), { key: me, text: 'YO', me: true }]

  return {
    title: view.group?.name ?? '',
    chips,
    hero: { label: net < 0 ? 'YOU OWE, IN TOTAL' : 'OWED TO YOU, IN TOTAL', glyph, amount: amount(net, digits) },
    summary:
      obligation?.region === 'summary'
        ? { name: `SETTLE ${obligation.debts.length} DEBTS`, meta: 'YOU OWE — YOUR MOVE', amount: amount(obligation.totalMinor, digits), signal: obligation.signal }
        : null,
    rows: [...owe, ...owed],
    recent,
    command: obligation === null ? null : { words: obligation.words, signal: obligation.signal },
  }
}
