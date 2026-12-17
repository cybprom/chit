// What the balance screen shows, as data (05-balance-*). Signal colour comes only from the
// obligation passed in (DESIGN §10.1).
import { compareText, type CountedExpenseView, type CountedPaymentView, type Debt, type MemberId, type View } from 'chit-ledger'
import { rowMoney } from '../expense.ts'
import { amount, currencyOf, firstName, spokenAmount } from '../format.ts'
import { type ActionSignal, type BalanceObligation, byAmount, isEmptyGroup } from '../obligation.ts'
import { type Face, faceOf as faceIn, stack } from '../people.ts'
import { heroNote } from './claim-model.ts'
import type { Segment } from '../ui/Words.tsx'

export type Members = { readonly faces: readonly Face[]; readonly more: number; readonly words: string }
export type ContestedCard = { readonly id: string; readonly title: string; readonly body: readonly Segment[]; readonly action: string }
export type Hero = { readonly label: string; readonly glyph: string; readonly amount: string; readonly spoken: string; readonly note: string | null }
export type MoneyRow = {
  readonly member: MemberId
  readonly face: Face
  readonly name: string
  readonly line: string
  readonly amount: string
  readonly signal: ActionSignal | undefined
}
export type SummaryRow = { readonly title: string; readonly line: readonly Segment[]; readonly amount: string; readonly signal: ActionSignal }
export type OweSection = {
  readonly label: string
  readonly aside: string | null
  // At four or more, the neutral rows behind the summary, shown when expanded.
  readonly rows: readonly MoneyRow[]
  readonly summary: SummaryRow | null
  readonly showAll: string | null
  readonly fold: string | null
}
export type OwedSection = { readonly aside: string | null; readonly compact: boolean; readonly rows: readonly MoneyRow[] }
export type Settled = { readonly faces: readonly Face[]; readonly more: number; readonly words: string }
// `payment`: a payment that counts, a quiet row with no screen of its own, as in History.
export type RecentRow = { readonly id: string; readonly face: Face; readonly title: string; readonly line: string | null; readonly amount: string; readonly payment: boolean }
export type Move = { readonly words: string; readonly amount: string; readonly signal: ActionSignal }
export type BalanceState = 'empty' | 'square' | 'open'

export type BalanceScreen = {
  readonly title: string
  readonly members: Members
  readonly state: BalanceState
  readonly contested: readonly ContestedCard[]
  readonly hero: Hero | null
  readonly owe: OweSection | null
  readonly owed: OwedSection | null
  readonly settled: Settled | null
  readonly recent: readonly RecentRow[]
  readonly move: Move | null
  // The confirm-style command: beside a money move, or alone.
  readonly add: string
}

const RECENT = 3
// Local choices (DESIGN §10): count the people who owe me from three, list them compactly
// from four, as 05-balance-nine-people-expanded and 06-add-expense-saved-2 draw.
const OWED_COUNT_FROM = 3
const OWED_COMPACT_FROM = 4

const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
export const inWords = (n: number): string => NUMBER_WORDS[n] ?? String(n)

// "A", "A and B", "A, B and C".
export const listOf = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

const counted = (view: View): CountedExpenseView[] => view.expenses.filter((e) => e.status === 'live' && e.uncounted === undefined)

const countsPayment = (p: CountedPaymentView): boolean => p.status === 'confirmed' && !p.held && p.uncounted === undefined

// Everything Recent could show, with the event that last changed it.
export const moneyIn = (view: View): ReadonlyMap<string, string> => new Map([...counted(view), ...view.payments.filter(countsPayment)].map((x) => [x.id, x.history[x.history.length - 1]?.id ?? '']))

function membersWords(others: number): string {
  if (others === 0) return 'Just you'
  return others === 1 ? 'You and one friend' : `You and ${inWords(others)} friends`
}

const asides = ['', 'Your move', 'Your two moves', 'Your three moves']

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)
export const people = (n: number): string => `${n} ${n === 1 ? 'person' : 'people'}`

const netOf = (view: View, me: MemberId): number => view.balances.net.find((b) => b.member === me)?.amountMinor ?? 0

// Square when every net is zero: direct balances can outlive a plan everyone followed.
const stateOf = (view: View): BalanceState => (isEmptyGroup(view) ? 'empty' : view.balances.net.every((b) => b.amountMinor === 0) ? 'square' : 'open')

// The total as the balance writes it, and the words over it: no words and 0.00 for a group
// with nothing in it yet. The figure has no sign, so only the words say which way it goes.
export type Total = { readonly label: string | null; readonly figure: string }
export function balanceTotal(view: View, me: MemberId): Total {
  const net = netOf(view, me)
  const state = stateOf(view)
  return {
    label: state === 'empty' ? null : state === 'square' ? 'Everyone is square' : net < 0 ? 'Overall, you owe' : 'Overall, you’re owed',
    figure: amount(net, currencyOf(view.group?.currency ?? '').digits),
  }
}

export function balanceScreen(view: View, me: MemberId, obligation: BalanceObligation | null): BalanceScreen {
  const { glyph, digits } = currencyOf(view.group?.currency ?? '')
  const money = (minor: number) => amount(minor, digits)
  const spoken = (minor: number) => spokenAmount(money(minor), view.group?.currency ?? '')
  const member = (id: MemberId) => view.members.find((m) => m.id === id)
  // On my own phone I am "You" (chit-flows.md).
  const nameOf = (id: MemberId): string => (id === me ? 'You' : (member(id)?.name ?? ''))
  const first = (id: MemberId): string => (id === me ? 'You' : firstName(nameOf(id)))
  const faceOf = (id: MemberId): Face => faceIn(view, id, nameOf(id))

  const others = view.members.filter((m) => m.id !== me)
  const state = stateOf(view)
  const members: Members = { ...stack(others.map((m) => faceOf(m.id))), words: membersWords(others.length) }

  // The rows are the settlement plan's payments to and from me (owner, 2026-12-11; ADR-0005,
  // DESIGN §10.34). Direct balances are on the every-position screen.
  const debts = view.plan.transfers.filter((d) => d.from === me).sort(byAmount)
  const owedDebts = view.plan.transfers.filter((d) => d.to === me).sort((a, b) => b.amountMinor - a.amountMinor || compareText(a.from, b.from))
  const signalFor = (d: Debt): ActionSignal | undefined => (obligation !== null && obligation.region !== 'summary' && obligation.region.includes(d.to) ? obligation.signal : undefined)
  const oweRows: MoneyRow[] = debts.map((d) => ({
    member: d.to,
    face: faceOf(d.to),
    name: nameOf(d.to),
    line: `You pay ${first(d.to)}`,
    amount: money(d.amountMinor),
    signal: signalFor(d),
  }))
  const compact = owedDebts.length >= OWED_COMPACT_FROM
  const owedRow = (d: Debt, line: string): MoneyRow => ({ member: d.from, face: faceOf(d.from), name: nameOf(d.from), line, amount: money(d.amountMinor), signal: undefined })

  // More than three payments of mine fold behind one summary row (assertion 03). Someone the
  // plan has paying is never paid by it, so nobody owing me folds in too.
  const summarised = obligation !== null && obligation.region === 'summary'
  const summaryLine = (): Segment[] => (obligation === null ? [] : [`${capital(inWords(obligation.pays.length))} payments, to ${listOf(obligation.pays.map((d) => first(d.to)))}`])
  const folded = oweRows
  const owe: OweSection | null =
    summarised && obligation !== null
      ? {
          label: 'Your debts',
          aside: people(folded.length),
          rows: folded,
          summary: { title: obligation.words, line: summaryLine(), amount: obligation.amount, signal: obligation.signal },
          showAll: `Show all ${folded.length}: ${folded.map((r) => first(r.member)).join(', ')}`,
          // The frame's words, where the summary is one payment (05-balance-nine-people-expanded).
          fold: 'Fold into one row',
        }
      : oweRows.length === 0
        ? null
        : {
            label: 'You owe',
            // Plain rows are not my moves: counted from three, as the owed list is.
            aside: obligation === null ? (oweRows.length >= OWED_COUNT_FROM ? people(oweRows.length) : null) : (asides[oweRows.length] ?? ''),
            rows: oweRows,
            summary: null,
            showAll: null,
            fold: null,
          }

  const owed: OwedSection | null =
    owedDebts.length === 0 || summarised
      ? null
      : {
          aside: owedDebts.length >= OWED_COUNT_FROM ? people(owedDebts.length) : null,
          compact,
          rows: owedDebts.map((d) => owedRow(d, compact ? 'pays you' : 'Pays you')),
        }

  // Settled with me: nothing in the plan between us, and nothing owed directly either.
  const between = new Set([...view.plan.transfers, ...view.balances.pairwise].flatMap((d) => (d.from === me ? [d.to] : d.to === me ? [d.from] : [])))
  const square = others.filter((m) => !between.has(m.id))
  const settled: Settled | null =
    state !== 'open' || square.length === 0
      ? null
      : { ...stack(square.map((m) => faceOf(m.id))), words: `${listOf(square.map((m) => first(m.id)))}: settled, nothing between you` }

  const net = netOf(view, me)
  const { label } = balanceTotal(view, me)
  const hero: Hero | null =
    label === null
      ? null
      : state === 'square'
        ? { label, glyph, amount: money(0), spoken: spoken(0), note: 'Nothing owed either way.' }
        : { label, glyph, amount: money(net), spoken: spoken(net), note: heroNote(view, me) }

  const expenseRows = counted(view).flatMap((e) => {
    // Several payers are all named, in member order; the face is the first's.
    const payers = e.money?.payers.map((p) => p.member) ?? []
    const [payer] = payers
    if (e.money === null || e.words === null || payer === undefined) return []
    const paid = `${listOf(payers.map((p, i) => (i > 0 && p === me ? 'you' : first(p))))} paid`
    const described = e.words.description.trim() !== ''
    const { figure, typed } = rowMoney(e.money, view.group?.currency ?? '')
    const line = [described ? paid : null, typed].filter((x) => x !== null).join(' · ') || null
    return [{ added: e.added, row: { id: e.id, face: faceOf(payer), title: described ? e.words.description : paid, line, amount: figure, payment: false } }]
  })
  // A payment that counts moved the balance as an expense does, so Recent shows it too (owner,
  // 2026-12-10); one in flight has its card.
  const paymentRows = view.payments
    .filter(countsPayment)
    .map((p) => ({ added: p.added, row: { id: p.id, face: faceOf(p.from), title: `${first(p.from)} paid ${p.to === me ? 'you' : first(p.to)}`, line: null, amount: money(p.amountMinor), payment: true } }))
  const recent: RecentRow[] = [...expenseRows, ...paymentRows]
    .sort((a, b) => b.added - a.added || compareText(b.row.id, a.row.id))
    .slice(0, RECENT)
    .map((x) => x.row)

  const contested = contestedCards(view, me, (e) =>
    e.money === null
      ? ['Balances below leave it out until someone chooses.']
      : ['Balances below count it as ', { figure: money(e.money.amountMinor) }, ' until someone chooses.'],
  )

  return {
    title: view.group?.name ?? '',
    members,
    state,
    contested,
    hero,
    owe,
    owed,
    settled,
    recent,
    move: obligation === null ? null : { words: obligation.words, amount: obligation.amount, signal: obligation.signal },
    add: state === 'empty' ? 'Add the first expense' : state === 'square' ? 'Add an expense' : 'Add',
  }
}

// 05-balance-four-people-conflict: one card per contested expense; each screen ends the
// sentence its own way. More than two sides, or a clash on the words alone, follow the same
// sentence (DESIGN §10.13). Sides in dot order, so both phones tell it in the same order.
export function contestedCards(view: View, me: MemberId, after: (e: CountedExpenseView) => readonly Segment[]): ContestedCard[] {
  const { digits } = currencyOf(view.group?.currency ?? '')
  // Mid-sentence, I am "you".
  const name = (id: MemberId, start: boolean): string => (id === me ? (start ? 'You' : 'you') : firstName(view.members.find((m) => m.id === id)?.name ?? ''))
  return view.expenses.filter((e) => e.contested.length > 0).map((e) => contestedCard(e, name, (minor) => amount(minor, digits), after(e)))
}

function contestedCard(e: CountedExpenseView, name: (id: MemberId, start: boolean) => string, money: (minor: number) => string, after: readonly Segment[]): ContestedCard {
  const described = (e.words?.description ?? e.sides.find((s) => s.words !== null)?.words?.description ?? '').trim()
  const body: Segment[] = []
  e.sides.forEach((side, i) => {
    if (i > 0) body.push(i === e.sides.length - 1 ? ' and ' : ', ')
    const who = name(side.author, i === 0)
    if (side.status === 'removed') body.push(`${who} removed it`)
    else if (e.money === null || side.money.amountMinor !== e.money.amountMinor) body.push(`${who} changed it to `, { figure: money(side.money.amountMinor) })
    else body.push(`${who} changed it`)
  })
  body.push(`, ${e.sides.length === 2 ? 'both' : 'all'} offline. `, ...after)
  const merged = body.reduce<Segment[]>((out, part) => {
    const last = out[out.length - 1]
    if (typeof part === 'string' && typeof last === 'string') out[out.length - 1] = last + part
    else out.push(part)
    return out
  }, [])
  return { id: e.id, title: `${described === '' ? 'An expense' : described} has ${inWords(e.sides.length)} versions`, body: merged, action: 'Choose a version' }
}
