// The decision screen and the merge receipt as data (08-conflict-2-decision, 08-merged-no-clash).
// One geometry: what everyone had seen, then one card per version, built from the same parts
// so no version is louder than another (DESIGN §10.13). Choosing a version is not a money move,
// so nothing here carries signal colour (DESIGN §4).
import type { ExpenseEvent, ExpenseView, MemberId, Money, ResolveChoice, Values, View } from 'chit-ledger'
import { sameContent } from 'chit-ledger'
import type { FormCommand } from '../commands.ts'
import { mergeOf } from '../expense.ts'
import { amount, currencyOf } from '../format.ts'
import type { Face } from '../people.ts'
import type { Segment } from '../ui/Words.tsx'
import { dateWords } from '../when.ts'
import { inWords, listOf } from './balance-model.ts'
import { peopleOf, titleOf } from './expense-model.ts'

export type Before = { readonly value: readonly Segment[]; readonly tail: string | null; readonly split: string | null }
type Card = { readonly event: string; readonly face: Face; readonly name: string; readonly did: string; readonly changes: readonly (readonly Segment[])[] }
export type VersionCard = Card & { readonly share: string; readonly button: FormCommand; readonly choose: ResolveChoice }
export type MergeCard = Card

export type ConflictScreen = {
  readonly group: string
  readonly expense: string
  readonly title: string
  readonly body: string
  readonly before: Before
  readonly versions: readonly VersionCard[]
  readonly note: string
}

export type MergeScreen = {
  readonly group: string
  readonly expense: string
  readonly title: string
  readonly body: string
  readonly before: Before | null
  readonly versions: readonly MergeCard[]
  readonly now: { readonly title: string; readonly amount: string; readonly share: readonly Segment[] }
  readonly note: string
}

const DID: Record<ExpenseEvent['kind'], string> = { added: 'added it', changed: 'changed it', removed: 'removed it', restored: 'put it back', resolved: 'chose a version' }

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

function wordsFor(view: View, me: MemberId, today: string) {
  const { short, face, order } = peopleOf(view, me)
  // Someone the group does not know has no name to give (08-not-counted).
  const name = (id: MemberId): string => short(id) || 'someone'
  const inSentence = (id: MemberId): string => (id === me ? 'you' : name(id))
  // Others in the people's order, then me, as the leftover-cents line names us (DESIGN §10.40).
  const people = (ids: readonly MemberId[]): string => {
    const sorted = [...new Set(ids)].sort((a, b) => (a === me ? 1 : b === me ? -1 : order.indexOf(a) - order.indexOf(b)))
    return listOf(sorted.map(inSentence))
  }
  const sum = (money: Money, minor: number): string => amount(minor, currencyOf(money.currency).digits)
  const fig = (money: Money, minor: number): Segment => ({ figure: sum(money, minor) })
  const described = (values: Values): string => values.words.description.trim()

  const before = (values: Values | null): Before =>
    values === null
      ? { value: ['Removed'], tail: null, split: null }
      : {
          value: [...(described(values) === '' ? [] : [`${described(values)} · `]), fig(values.money, values.money.amountMinor)],
          tail: `· paid by ${people(values.money.payers.map((p) => p.member))}`,
          split: `Split between ${people(values.money.split.shares.map((s) => s.member))}`,
        }

  // What a version changed, against what everyone had seen; a line per thing.
  const changes = (from: Values | null, to: Values | null): Segment[][] => {
    if (to === null) return from === null ? [['Removed']] : [[fig(from.money, from.money.amountMinor), ' → removed']]
    if (from === null) return [['removed → ', fig(to.money, to.money.amountMinor)]]
    const lines: Segment[][] = []
    const [was, now] = [from.money, to.money]
    if (was.amountMinor !== now.amountMinor || was.currency !== now.currency) lines.push([fig(was, was.amountMinor), ' → ', fig(now, now.amountMinor)])
    if (described(from) !== described(to)) lines.push([`${described(from) || 'No description'} → ${described(to) || 'no description'}`])
    // A new amount rescales payers and shares; only who, or how it divides, is news.
    const same = was.amountMinor === now.amountMinor
    const ids = (xs: readonly { member: MemberId }[]) => xs.map((x) => x.member).join()
    if (ids(was.payers) !== ids(now.payers) || (same && !sameContent(was.payers, now.payers))) lines.push([`Paid by ${people(now.payers.map((p) => p.member))}`])
    if (ids(was.split.shares) !== ids(now.split.shares)) lines.push([`Split between ${people(now.split.shares.map((s) => s.member))}`])
    else if (was.split.kind !== now.split.kind || (same && !sameContent(was.split, now.split))) lines.push([`Split ${{ equal: 'equally', exact: 'by amount', percent: 'by percentage' }[now.split.kind]}`])
    if (from.words.date !== to.words.date) lines.push([`${dateWords(from.words.date, today)} → ${dateWords(to.words.date, today)}`])
    if ((from.words.note ?? '') !== (to.words.note ?? '')) lines.push([to.words.note ? `“${to.words.note}”` : 'Note taken off'])
    return lines.length === 0 ? [['As it was']] : lines
  }

  // "Maya and Theo", in the order given; one author on two phones is still one name.
  const authors = (ids: readonly MemberId[]): string => {
    const unique = [...new Set(ids)]
    return capital(listOf(unique.map(inSentence)))
  }
  return { name, face, before, changes, authors, fig, sum }
}

const valuesOf = (x: { readonly money: Money | null; readonly words: Values['words'] | null }): Values | null => (x.money && x.words ? { money: x.money, words: x.words } : null)

const shareOf = (values: Values | null, me: MemberId): number => values?.money.split.shares.find((s) => s.member === me)?.amountMinor ?? 0

// Null unless contested: once decided, the expense's own screen tells it (08-conflict-3).
export function conflictScreen(view: View, me: MemberId, e: ExpenseView, today: string): ConflictScreen | null {
  if (e.contested.length === 0 || e.sides.length < 2) return null
  const w = wordsFor(view, me, today)
  const interim = valuesOf(e)
  const n = e.sides.length
  const event = (id: string) => e.history.find((x) => x.id === id)
  const sideValues = e.sides.map((side) => valuesOf(side))
  const live = sideValues.filter((v): v is Values => v !== null)
  // The amount names a version where it tells them apart: against a removal, or another
  // amount (08-conflict-2's "Keep Maya's 150.00"). Otherwise it is their version.
  const named = live.length < n || new Set(live.map((v) => `${v.money.currency} ${v.money.amountMinor}`)).size > 1
  const described = (interim?.words.description ?? live[0]?.words.description ?? '').trim()
  const two = n === 2

  const versions = e.sides.map((side, i): VersionCard => {
    const values = sideValues[i] ?? null
    const whose = side.author === me ? 'my' : `${w.name(side.author)}’s`
    const button: FormCommand =
      values === null
        ? { words: `Keep ${whose} removal`, ready: true }
        : named
          ? { words: `Keep ${whose}`, amount: w.sum(values.money, values.money.amountMinor), ready: true }
          : { words: `Keep ${whose} version`, ready: true }
    const money = values?.money ?? interim?.money
    return {
      event: side.event,
      face: w.face(side.author),
      name: w.name(side.author),
      did: DID[event(side.event)?.kind ?? 'changed'],
      changes: w.changes(interim, values),
      share: amount(shareOf(values, me), currencyOf(money?.currency ?? '').digits),
      button,
      choose: side.choose,
    }
  })

  return {
    group: view.group?.name ?? '',
    expense: described === '' ? 'Expense' : described,
    title: `${capital(inWords(n))} versions of ${described === '' ? 'this expense' : described} need your decision`,
    body: two
      ? `${w.authors(e.sides.map((s) => s.author))} both changed it while offline, and neither saw the other’s edit. Both are kept on this phone until you choose.`
      : `${w.authors(e.sides.map((s) => s.author))} all changed it while offline, and none saw the others’ edits. All are kept on this phone until you choose.`,
    before: w.before(interim),
    versions,
    note: 'Everyone in the group will see the version you keep.',
  }
}

// Which of the versions shown was kept, whoever decided; null if it was none of them.
export function keptOf(e: ExpenseView, shown: readonly { readonly event: string }[]): string | null {
  const kept = new Set(e.history.flatMap((event) => event.kept))
  return shown.find((v) => kept.has(v.event))?.event ?? null
}

// Null if the expense has no merge to show (expense.ts mergeOf).
export function mergeScreen(view: View, me: MemberId, e: ExpenseView, today: string): MergeScreen | null {
  const merge = mergeOf(e)
  const values = valuesOf(e)
  if (merge === null || values === null) return null
  const w = wordsFor(view, me, today)
  const [a, b] = merge.events
  // What both had seen; if they had seen different things, there is no one "before".
  const seen = a.was !== null && sameContent(a.was, b.was) ? a.was : null
  const card = (event: ExpenseEvent): MergeCard => ({
    event: event.id,
    face: w.face(event.author),
    name: w.name(event.author),
    did: DID[event.kind],
    changes: w.changes(event.was, valuesOf(event)),
  })
  const title = titleOf(values, w.name)
  return {
    group: view.group?.name ?? '',
    expense: title,
    title: `Two edits to ${title}, both kept`,
    body: `${w.authors([a.author, b.author])} both edited it while offline, but they changed different things, so nothing needed choosing.`,
    before: seen === null ? null : w.before(seen),
    versions: [card(a), card(b)],
    now: { title, amount: w.sum(values.money, values.money.amountMinor), share: ['Your share is ', w.fig(values.money, shareOf(values, me))] },
    note: 'Nothing to do. Anyone in the group can still edit it.',
  }
}
