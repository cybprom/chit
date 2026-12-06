// The group history as data (05-history-2): every expense under the day it says it happened.
// The day is a person's assertion and heads the section; sync state is on the row's own
// line, so the two never share one (DESIGN §4 DATE VS ORDER, assertion 16).
import { compareText, type MemberId, type PhoneView, type View } from 'chit-ledger'
import { historyLine } from '../copy/history.ts'
import { shownValues } from '../expense.ts'
import { amount, currencyOf, firstName } from '../format.ts'
import type { Face } from '../people.ts'
import { dateWords } from '../when.ts'
import { historyContext, peopleOf, titleOf } from './expense-model.ts'

export type HistoryRow = { readonly id: string; readonly face: Face; readonly title: string; readonly line: string; readonly amount: string; readonly removed: boolean }
// A phone that joined through an invite (04-join-7): the safeguard ADR-0007 promises for a
// link that still works after it is used. `not`: "Not Theo?", absent on the phone itself.
export type JoinLine = { readonly event: string; readonly member: MemberId; readonly face: Face; readonly title: string; readonly line: string; readonly not: string | null }
export type HistorySection = { readonly date: string; readonly label: string; readonly joins: readonly JoinLine[]; readonly rows: readonly HistoryRow[] }
export type HistoryScreen = { readonly group: string; readonly sections: readonly HistorySection[] }

// Which local day a record was written, by its wall clock (display only, ADR-0002), and
// whether an event is this phone's own.
export type Phones = { readonly dayOf: (event: string) => string | undefined; readonly thisPhone: (event: string) => boolean }

const NO_PHONES: Phones = { dayOf: () => undefined, thisPhone: () => false }

function joinLine(view: View, me: MemberId, phone: PhoneView, thisPhone: boolean, face: Face): JoinLine | null {
  const { invite } = phone
  if (invite === null) return null
  const name = view.members.find((m) => m.id === phone.member)?.name ?? ''
  const first = firstName(name)
  const by = invite.by === me ? 'your' : `${firstName(view.members.find((m) => m.id === invite.by)?.name ?? '')}’s`
  const was = phone.was === null ? [] : [`was ${phone.was}`]
  const mine = phone.member === me
  // Only its own member can remove a phone (ADR-0022).
  const removed = phone.removed === null ? [] : [mine ? 'you removed it' : `${first} removed it`]
  const not = (words: string) => (phone.removed === null ? words : null)
  if (thisPhone) return { event: phone.event, member: phone.member, face, title: `This phone joined as ${name}`, line: [...was, `from ${by} invite`, ...removed].join(' · '), not: null }
  // Causal, never a clock: it arrived from another phone (DESIGN §4).
  const from = `joined from ${by} invite while you were away`
  return mine
    ? { event: phone.event, member: phone.member, face, title: 'A new phone joined as you', line: [...was, from, ...removed].join(' · '), not: not('Not you?') }
    : { event: phone.event, member: phone.member, face, title: `A new phone joined as ${name}`, line: [...was, from, ...removed].join(' · '), not: not(`Not ${first}?`) }
}

export type NotThemSheet = { readonly title: string; readonly body: string; readonly remove: string | null; readonly invite: string | null }

// "Not Theo?" (DESIGN §10.3): the member themself may remove the phone; anyone else can
// only invite them again, so the real one can join and remove it (ADR-0022).
export function notThemSheet(view: View, me: MemberId, event: string): NotThemSheet | null {
  const phone = view.people.flatMap((p) => p.phones).find((p) => p.event === event)
  if (phone === undefined) return null
  const first = firstName(view.members.find((m) => m.id === phone.member)?.name ?? '')
  const group = view.group?.name ?? ''
  const mine = phone.member === me
  const title = mine ? 'Not you?' : `Not ${first}?`
  if (phone.removed !== null) return { title, body: `That phone was removed from ${group}.`, remove: null, invite: null }
  if (mine) return { title, body: `If this wasn’t you, remove that phone. It stops syncing with ${group} at once; what it added before stays.`, remove: 'Remove that phone', invite: null }
  return {
    title,
    body: `If this wasn’t ${first}, only ${first} can remove that phone. Invite ${first} again: once the real ${first} joins from the new link, they can remove it.`,
    remove: null,
    invite: `Invite ${first} again`,
  }
}

export function historyScreen(view: View, me: MemberId, today: string, unsent: (event: string) => boolean, phones: Phones = NO_PHONES): HistoryScreen {
  const { short, face } = peopleOf(view, me)
  const ctx = historyContext(view, me, unsent)
  // Newest day first. Within a day, by when each reached this phone's set (`added`), which
  // orders and is never shown (DESIGN §4).
  const shown = view.expenses
    .flatMap((e) => {
      const values = shownValues(e)
      return values === null ? [] : [{ e, values }]
    })
    .sort((a, b) => compareText(b.values.words.date, a.values.words.date) || b.e.added - a.e.added || compareText(b.e.id, a.e.id))
  const sections: { date: string; label: string; joins: JoinLine[]; rows: HistoryRow[] }[] = []
  const sectionOf = (date: string) => {
    let section = sections.find((x) => x.date === date)
    if (section === undefined) {
      section = { date, label: dateWords(date, today), joins: [], rows: [] }
      sections.push(section)
    }
    return section
  }
  for (const { e, values } of shown) {
    const section = sectionOf(values.words.date)
    section.rows.push({
      id: e.id,
      face: face(values.money.payers[0]?.member ?? ''),
      title: titleOf(values, short),
      line: historyLine(e, ctx),
      amount: amount(values.money.amountMinor, currencyOf(values.money.currency).digits),
      removed: e.status === 'removed' && e.contested.length === 0,
    })
  }
  // A join sits under the day its phone wrote it; within a day, before the expenses.
  for (const person of view.people) {
    for (const phone of person.phones) {
      const line = joinLine(view, me, phone, phones.thisPhone(phone.event), face(phone.member))
      if (line !== null) sectionOf(phones.dayOf(phone.event) ?? today).joins.push(line)
    }
  }
  sections.sort((a, b) => compareText(b.date, a.date))
  return { group: view.group?.name ?? '', sections }
}

// The join lines alone, newest day first: the balance shows them while it has no Recent list
// (DESIGN §10.41).
export function joinLines(view: View, me: MemberId, today: string, phones: Phones): readonly JoinLine[] {
  return historyScreen(view, me, today, () => false, phones).sections.flatMap((s) => s.joins)
}
