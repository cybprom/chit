// The settlement plan as data: the action view (09-settle-1-action-view,
// 09-settle-nothing-to-simplify) and every position (09-settle-audit-2-every-position).
// My move is what the plan asks of me (DESIGN §10.34); the only signal is the obligation's.
import { compareText, type Debt, type MemberId, type View } from 'chit-ledger'
import { amount, currencyOf, firstName, spokenAmount } from '../format.ts'
import { type BalanceObligation, byAmount, paysAsOwed } from '../obligation.ts'
import { type Face, faceOf } from '../people.ts'
import type { Segment } from '../ui/Words.tsx'
import { inWords, listOf, type Move } from './balance-model.ts'

export type Payment = { readonly from: Face; readonly to: Face; readonly words: string; readonly amount: string }
export type Why = { readonly title: string; readonly body: readonly Segment[]; readonly replaces: string }
export type MyMove = { readonly payments: readonly (Payment & { readonly spoken: string })[]; readonly why: Why | null }

export type PlanScreen = {
  readonly title: string
  readonly glyph: string
  // The count block, or what stands in its slot when nothing simplifies.
  readonly count: readonly Segment[]
  readonly audit: boolean
  readonly move: MyMove | null
  readonly others: { readonly label: string; readonly aside: string; readonly rows: readonly Payment[] } | null
  readonly command: Move | null
  // What the command writes: the claim of my largest payment (one at a time).
  readonly claim: { readonly to: MemberId; readonly amountMinor: number } | null
  readonly note: string | null
}

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)

export function planScreen(view: View, me: MemberId, obligation: BalanceObligation | null): PlanScreen {
  const { glyph, digits } = currencyOf(view.group?.currency ?? '')
  const money = (minor: number) => amount(minor, digits)
  const name = (id: MemberId): string => view.members.find((m) => m.id === id)?.name ?? ''
  const first = (id: MemberId): string => (id === me ? 'you' : firstName(name(id)))
  const face = (id: MemberId): Face => faceOf(view, id, id === me ? 'You' : name(id))
  const { transfers, direct } = view.plan

  const simplified = transfers.length < direct
  const pays = obligation?.pays ?? []
  const count: Segment[] =
    transfers.length === 0
      ? ['Everyone is square.']
      : simplified
        ? [{ figure: String(transfers.length), count: 'now' }, ` ${transfers.length === 1 ? 'payment settles' : 'payments settle'} the whole group, instead of `, { figure: String(direct), count: 'before' }]
        : [
            pays.length === 0
              ? 'Nothing to simplify: these payments were always going to settle everyone.'
              : pays.length === 1
                ? 'Nothing to simplify: one payment was always going to settle you.'
                : 'Nothing to simplify: these payments were always going to settle you.',
          ]

  const move: MyMove | null =
    pays.length === 0
      ? null
      : {
          payments: pays.map((d) => ({ from: face(me), to: face(d.to), words: `Pay ${name(d.to)}`, amount: money(d.amountMinor), spoken: spokenAmount(money(d.amountMinor), view.group?.currency ?? '') })),
          why: paysAsOwed(view, me) ? null : whyOf(view, me, pays, money, first),
        }

  const rest = transfers.filter((d) => d.from !== me)
  const others =
    rest.length === 0
      ? null
      : {
          label: move === null ? 'Payments' : `The other ${inWords(rest.length)}`,
          aside: 'Not yours to do',
          rows: rest.map((d) => ({ from: face(d.from), to: face(d.to), words: `${capital(first(d.from))} pays ${first(d.to)}`, amount: money(d.amountMinor) })),
        }

  // One payment at a time, largest first: the button pairs with exactly one (assertion 04).
  const [only] = pays
  const one = only !== undefined && obligation !== null
  return {
    title: view.group?.name ?? '',
    glyph,
    count,
    audit: simplified,
    move,
    others,
    command: one ? { words: `I’ve sent ${first(only.to)}`, amount: money(only.amountMinor), signal: obligation.signal } : null,
    claim: one ? { to: only.to, amountMinor: only.amountMinor } : null,
    note: one ? `Chit doesn’t move money. ${capital(first(only.to))} confirms when it arrives.` : null,
  }
}

// Shown where the plan routes my money otherwise than my direct debts.
function whyOf(view: View, me: MemberId, pays: readonly Debt[], money: (minor: number) => string, first: (id: MemberId) => string): Why {
  const netOf = (id: MemberId): number => view.balances.net.find((b) => b.member === id)?.amountMinor ?? 0
  const payees = pays.map((d) => d.to)
  const shared = view.expenses.some((e) => {
    if (e.status !== 'live' || e.uncounted !== undefined || e.money === null) return false
    const people = [...e.money.payers.map((p) => p.member), ...e.money.split.shares.map((s) => s.member)]
    return people.includes(me) && payees.some((p) => people.includes(p))
  })
  const names = listOf(payees.map(first))
  const mine = -netOf(me)
  const [only] = pays
  const body: Segment[] =
    pays.length === 1 && only !== undefined && netOf(only.to) === mine
      ? ['You owe ', { figure: money(mine) }, ` overall and ${names} is owed exactly `, { figure: money(mine) }, ', so one payment settles you both.']
      : ['You owe ', { figure: money(mine) }, ` overall. The plan settles everyone in the fewest payments, so yours ${pays.length === 1 ? 'goes' : 'go'} to ${names}.`]
  const balances = view.balances.pairwise.filter((d) => d.from === me || d.to === me)
  const owe = balances.filter((d) => d.from === me).sort(byAmount)
  const owed = balances.filter((d) => d.to === me).sort((a, b) => b.amountMinor - a.amountMinor || compareText(a.from, b.from))
  const others = [...owe.map((d) => d.to), ...owed.map((d) => d.from)].map(first)
  return {
    title: shared ? `Why ${names}?` : `Why ${names}, when you never shared an expense?`,
    body,
    replaces: others.length === 1 ? `It replaces your balance with ${others[0]}.` : `It replaces your ${inWords(others.length)} balances with ${listOf(others)}.`,
  }
}

export type Position = { readonly member: MemberId; readonly face: Face; readonly name: string; readonly line: string; readonly amount: string }
export type AuditScreen = {
  readonly glyph: string
  readonly intro: string
  readonly owe: { readonly total: string; readonly rows: readonly Position[] }
  readonly owed: { readonly total: string; readonly rows: readonly Position[] }
  readonly square: readonly Position[]
  readonly check: readonly Segment[]
}

export function auditScreen(view: View, me: MemberId): AuditScreen {
  const { glyph, digits } = currencyOf(view.group?.currency ?? '')
  const money = (minor: number) => amount(minor, digits)
  const nameOf = (id: MemberId): string => (id === me ? 'You' : (view.members.find((m) => m.id === id)?.name ?? ''))
  // Me first, then largest first, then member id.
  const order = (a: { member: MemberId; amountMinor: number }, b: { member: MemberId; amountMinor: number }) =>
    Number(b.member === me) - Number(a.member === me) || Math.abs(b.amountMinor) - Math.abs(a.amountMinor) || compareText(a.member, b.member)
  const net = view.balances.net.filter((b) => view.members.some((m) => m.id === b.member))
  const position = (b: { member: MemberId; amountMinor: number }, line: string): Position => ({ member: b.member, face: faceOf(view, b.member, nameOf(b.member)), name: nameOf(b.member), line, amount: money(b.amountMinor) })
  const owe = net.filter((b) => b.amountMinor < 0).sort(order)
  const owed = net.filter((b) => b.amountMinor > 0).sort(order)
  const total = owed.reduce((sum, b) => sum + b.amountMinor, 0)
  const n = view.plan.transfers.length
  return {
    glyph,
    intro: `What each person owes or is owed overall, before any payment. The ${inWords(n)} ${n === 1 ? 'payment moves' : 'payments move'} exactly these amounts.`,
    owe: { total: money(total), rows: owe.map((b) => position(b, b.member === me ? 'You owe overall' : 'Owes overall')) },
    owed: { total: money(total), rows: owed.map((b) => position(b, b.member === me ? 'You’re owed overall' : 'Is owed overall')) },
    square: net.filter((b) => b.amountMinor === 0).map((b) => position(b, 'Square')),
    check: ['Owed and owing both come to ', { figure: money(total) }],
  }
}
