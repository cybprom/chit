// Expense detail as data (07-expense-*). No signal colour: nothing here is a money move. A
// contested expense gets the dark card (assertion 07); a resolved one is just its history.
import { convert, type ExpenseView, type MemberId, rateText, scale, type Values, type View } from 'chit-ledger'
import { type HistoryContext, type Line, whatHappened } from '../copy/history.ts'
import { extraOf, lastRemoval, shownValues } from '../expense.ts'
import { amount, currencyOf, spokenAmount } from '../format.ts'
import { type Face, faceOf, stack } from '../people.ts'
import type { Segment } from '../ui/Words.tsx'
import { dateWords } from '../when.ts'
import { currencyInput, shortNames, splitWords } from './add-expense-model.ts'
import { type ContestedCard, contestedCards, listOf } from './balance-model.ts'

export type PaidBy = { readonly faces: readonly Face[]; readonly more: number; readonly words: readonly Segment[] }
export type HistoryLine = Line & { readonly face: Face }
export type DetailActions = { readonly kind: 'live'; readonly edit: boolean } | { readonly kind: 'removed'; readonly restore: boolean }

export type ExpenseScreen = {
  readonly group: string
  readonly title: string
  readonly removed: boolean
  readonly glyph: string
  readonly amount: string
  readonly spoken: string
  // In another currency: the amount as typed and its rate, under the group-currency figure
  // (DESIGN §10.14).
  readonly original: readonly Segment[] | null
  readonly removedNote: string | null
  // Why it counts for nothing, when it names someone the group does not know (08-not-counted).
  readonly uncounted: string | null
  readonly when: string
  readonly paidBy: PaidBy
  readonly split: string
  readonly share: string
  readonly extra: { readonly label: string; readonly value: string } | null
  readonly lines: readonly HistoryLine[]
  readonly contested: ContestedCard | null
  readonly actions: DetailActions | null
}

// The names, colours and order every expense screen uses: "You" on my phone, first names
// unless two share one (tally-flows.md), people in the add form's order.
export function peopleOf(view: View, me: MemberId) {
  const people = [...view.members.filter((m) => m.id === me), ...view.members.filter((m) => m.id !== me)]
  const short = shortNames(people, me)
  const face = (id: MemberId): Face => faceOf(view, id, id === me ? 'You' : (people.find((p) => p.id === id)?.name ?? ''))
  return { people, short, face, order: people.map((p) => p.id) }
}

export function historyContext(view: View, me: MemberId, unsent: (event: string) => boolean): HistoryContext {
  const { short, order } = peopleOf(view, me)
  return { me, name: short, order, digits: currencyOf(view.group?.currency ?? '').digits, unsent }
}

// The title a list row gives an expense with no description: who paid.
export function titleOf(values: Values, name: (id: MemberId) => string): string {
  const described = values.words.description.trim()
  if (described !== '') return described
  return `${listOf(values.money.payers.map((p, i) => (i > 0 && name(p.member) === 'You' ? 'you' : name(p.member))))} paid`
}

// Adding that person is not in v1: the record names an id with no name (owner, 2026-12-07).
// Edit takes them out, since the form offers only members.
function uncountedNote(e: ExpenseView & { readonly uncounted?: unknown }, members: readonly MemberId[]): string | null {
  if (e.uncounted !== 'unknown-member' || e.money === null) return null
  const unknown = (x: { member: MemberId }) => !members.includes(x.member)
  if (e.money.payers.some(unknown)) return 'This counts for nothing yet: it was paid by someone who isn’t in this group. Edit it to change who paid.'
  return 'This counts for nothing yet: it is split with someone who isn’t in this group. Edit it to leave them out.'
}

export function expenseScreen(view: View, me: MemberId, e: ExpenseView & { readonly uncounted?: unknown }, today: string, unsent: (event: string) => boolean): ExpenseScreen | null {
  const values = shownValues(e)
  if (values === null) return null
  const { money, words } = values
  const group = view.group?.currency ?? ''
  const own = currencyOf(money.currency)
  // In another currency, the figures are the group currency's, as the balances count them:
  // payers and shares by the core's own scaling (ADR-0006).
  const rated = money.currency !== group && money.rate?.to === group ? money.rate : undefined
  const total = rated === undefined ? undefined : convert(money.amountMinor, rated)
  const read = rated === undefined ? undefined : rateText(rated, money.currency)
  const shown = total !== undefined && read !== undefined ? { total, read } : undefined
  const { glyph, digits } = shown === undefined ? own : currencyOf(group)
  const fig = (minor: number) => amount(minor, digits)
  const inGroup = (rows: readonly { readonly member: MemberId; readonly amountMinor: number }[]) => (shown === undefined ? rows : scale(rows, money.amountMinor, shown.total, e.rotation))
  const original: Segment[] | null =
    shown === undefined ? null : [`${money.currency} `, { figure: amount(money.amountMinor, own.digits) }, ` at 1 ${money.currency} = `, { figure: shown.read.value }, ` ${group}`]
  const { people, short, face } = peopleOf(view, me)
  const removed = e.status === 'removed' && e.contested.length === 0
  const ctx = historyContext(view, me, unsent)

  const payers = inGroup(money.payers)
  const paidBy: PaidBy =
    payers.length === 1
      ? { faces: [face(payers[0]?.member ?? '')], more: 0, words: [short(payers[0]?.member ?? '')] }
      : { ...stack(payers.map((p) => face(p.member))), words: payers.flatMap((p, i): Segment[] => [`${i === 0 ? '' : ', '}${short(p.member)} `, { figure: fig(p.amountMinor) }]) }

  const shares = money.split.shares
  const splitInput =
    money.split.kind === 'equal' ? { kind: 'equal' as const, members: shares.map((s) => s.member) } : money.split.kind === 'exact' ? { kind: 'exact' as const, shares } : { kind: 'percent' as const, parts: [] }
  const uncounted = uncountedNote(e, view.members.map((m) => m.id))
  const mine = removed || uncounted !== null ? 0 : (inGroup(shares).find((s) => s.member === me)?.amountMinor ?? 0)

  // Equal splits only: the others were entered share by share, so no cent is extra.
  const up = money.split.kind === 'equal' && !removed ? people.map((p) => p.id).filter((id) => extraOf(shares).includes(id)) : []
  const possessive = (id: MemberId) => (id === me ? 'Your' : `${short(id)}’s`)
  const extra =
    money.split.kind !== 'equal'
      ? null
      : up.length === 0
        ? { label: 'Extra cent', value: 'None' }
        : up.length === 1
          ? { label: 'Extra cent', value: `${possessive(up[0] ?? '')} share` }
          : { label: 'Extra cents', value: `${listOf(up.map((id, i) => (i > 0 && id === me ? 'you' : short(id))))}${own.digits === 2 ? ', a cent each' : ''}` }

  const remover = lastRemoval(e)?.author
  const [card] = contestedCards(view, me, (x) =>
    x.money === null ? ['It counts for nothing until someone chooses.'] : ['It counts as ', { figure: amount(x.money.amountMinor, own.digits) }, ' until someone chooses.'],
  ).filter((c) => c.id === e.id)
  // Another currency is written back with its own rate; one whose rate is to a currency the
  // group no longer uses cannot be, though it can still be removed.
  const writable = currencyInput(money, group) !== undefined

  return {
    group: view.group?.name ?? '',
    title: titleOf(values, short),
    removed,
    glyph,
    amount: fig(shown?.total ?? money.amountMinor),
    spoken: spokenAmount(fig(shown?.total ?? money.amountMinor), shown === undefined ? money.currency : group),
    original,
    uncounted,
    removedNote: removed && remover !== undefined ? `Removed by ${remover === me ? 'you' : short(remover)}. It no longer counts for anyone.` : null,
    when: dateWords(words.date, today),
    paidBy,
    split: splitWords(splitInput, view.members.length, 0, digits) ?? '',
    share: fig(mine),
    extra,
    lines: whatHappened(e, ctx).map((line) => ({ ...line, face: face(line.author) })),
    contested: card ?? null,
    actions: e.contested.length > 0 ? null : removed ? { kind: 'removed', restore: writable } : { kind: 'live', edit: writable },
  }
}
