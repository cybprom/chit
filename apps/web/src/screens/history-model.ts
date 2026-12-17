// The group history as data (05-history-2): every expense under the day it says it happened.
// The day is a person's assertion and heads the section; sync state is on the row's own
// line, so the two never share one (DESIGN §4 DATE VS ORDER, assertion 16).
import { compareText, type MemberId, type PaymentView, type PhoneView, type View } from 'chit-ledger'
import { historyLine } from '../copy/history.ts'
import { rowMoney, shownValues } from '../expense.ts'
import { amount, currencyOf, firstName } from '../format.ts'
import type { Face } from '../people.ts'
import type { Segment } from '../ui/Words.tsx'
import { dateWords } from '../when.ts'
import { historyContext, peopleOf, titleOf } from './expense-model.ts'
import { reopenLine } from './reopen-model.ts'

// `before`: below the newest settlement line, so in --ink-secondary (DESIGN §3 Surface, BARRIER).
// `late`: written without seeing the settlement below it, and why it is not inside (§10.18).
export type HistoryRow = {
  readonly id: string
  readonly face: Face
  readonly title: string
  readonly line: string | null
  readonly amount: string
  readonly removed: boolean
  readonly before: boolean
  readonly late: string | null
  // Someone else's payment: a quiet row with no screen of its own.
  readonly payment?: boolean
}
// A phone that joined through an invite (04-join-7): the safeguard ADR-0007 promises for a
// link that still works after it is used. `not`: "Not Theo?", absent on the phone itself.
// `before`: below the newest settlement line, as a row's.
export type JoinLine = { readonly event: string; readonly member: MemberId; readonly face: Face; readonly title: string; readonly line: string; readonly not: string | null; readonly before?: boolean }
export type HistoryEntry = { readonly join: JoinLine } | { readonly row: HistoryRow }
// `band`: how many settlement lines are above the section; lines[band - 1] heads it.
// `entries`: its joins and rows together, newest first, as drawn.
export type HistorySection = {
  readonly date: string
  readonly label: string
  readonly band: number
  readonly joins: readonly JoinLine[]
  readonly rows: readonly HistoryRow[]
  readonly entries: readonly HistoryEntry[]
}
// `asked`: my request to reopen it waits, so the pill says that (09-reopen-4). `settled`: the
// line before any request, which the settlement sheet restates.
export type SettlementLine = { readonly payment: string; readonly title: readonly Segment[]; readonly line: readonly Segment[]; readonly asked: boolean; readonly settled: readonly Segment[] }
export type HistoryScreen = { readonly group: string; readonly sections: readonly HistorySection[]; readonly lines: readonly SettlementLine[] }

// The barrier, what had seen it settle, and what it left between the two, read on demand (ADR-0004).
export type Settled = { readonly inside: (payment: string) => readonly string[]; readonly after: (payment: string) => readonly string[]; readonly remainder: (payment: string) => number }
const NOTHING_SETTLED: Settled = { inside: () => [], after: () => [], remainder: () => 0 }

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

export const countsPayment = (p: PaymentView): boolean => p.status === 'confirmed' && !p.held && p.uncounted === undefined

// Settlements I am part of, newest first: a payment confirmed, or recorded (09-settle-4).
// "Settled" only when it cleared what was between us; otherwise what it paid and what is
// still between us (owner, 2026-12-08).
function settlementsOf(view: View, me: MemberId, remainder: (payment: string) => number): { payment: PaymentView; line: SettlementLine }[] {
  const { digits } = currencyOf(view.group?.currency ?? '')
  const name = (id: MemberId) => (id === me ? 'You' : firstName(view.members.find((m) => m.id === id)?.name ?? ''))
  const obj = (id: MemberId) => (id === me ? 'you' : name(id))
  return view.payments
    .filter((p) => countsPayment(p) && (p.from === me || p.to === me))
    .map((p) => {
      const other = p.from === me ? p.to : p.from
      const fig = { figure: amount(p.amountMinor, digits) }
      // A record in the words of its button, "Theo paid me" (owner, 2026-12-10).
      const recorded: Segment[] = p.to === me ? [`You said ${name(p.from)} paid you `, fig] : [`${name(p.to)} said ${obj(p.from)} paid `, fig]
      const line: Segment[] = p.kind === 'record' ? recorded : [`${name(p.from)} sent ${obj(p.to)} `, fig, ` and ${obj(p.to)} said it arrived`]
      const left = remainder(p.id)
      const title: Segment[] = left === 0 ? [`You and ${name(other)} settled`] : [`${name(p.from)} paid ${obj(p.to)} `, fig, ' · ', { figure: amount(left, digits) }, ' still between you']
      const reopening = reopenLine(p, me, view)
      return {
        payment: p,
        line: { payment: p.id, title: reopening?.title ?? title, line: reopening?.line ?? line, asked: reopening !== null && reopening.title !== null, settled: line },
      }
    })
    .reverse()
}

export function historyScreen(view: View, me: MemberId, today: string, unsent: (event: string) => boolean, phones: Phones = NO_PHONES, settled: Settled = NOTHING_SETTLED): HistoryScreen {
  const { short, face } = peopleOf(view, me)
  const settlements = settlementsOf(view, me, settled.remainder)
  const insides = settlements.map((s) => settled.inside(s.payment.id))
  const afters = settlements.map((s) => settled.after(s.payment.id))
  // Below as many lines, from the newest down, as hold the event: an expense's current
  // version, or a phone's bind.
  const bandOf = (event: string): number => {
    let k = 0
    while (k < insides.length && insides[k]?.includes(event)) k += 1
    return k
  }
  const ctx = historyContext(view, me, unsent)
  // Newest day first. Within a day, by when each reached this phone's set (`added`), which
  // orders and is never shown (DESIGN §4).
  const shown = view.expenses
    .flatMap((e) => {
      const values = shownValues(e)
      return values === null ? [] : [{ e, values }]
    })
    .sort((a, b) => compareText(b.values.words.date, a.values.words.date) || b.e.added - a.e.added || compareText(b.e.id, a.e.id))
  // `added`: causal order, which places entries within a day and is never shown (DESIGN §4).
  const sections: { date: string; label: string; band: number; items: { added: number; entry: HistoryEntry }[] }[] = []
  const sectionOf = (date: string, band: number) => {
    let section = sections.find((x) => x.date === date && x.band === band)
    if (section === undefined) {
      section = { date, label: dateWords(date, today), band, items: [] }
      sections.push(section)
    }
    return section
  }
  for (const { e, values } of shown) {
    const version = e.history[e.history.length - 1]
    const band = version === undefined ? 0 : bandOf(version.id)
    // The settlement just below the row, if any.
    const under = settlements[band]
    // Written without seeing the settlement just below it: say why it is above the line,
    // by cause, never by a date (DESIGN §4, assertion 16).
    const late =
      version !== undefined && under !== undefined && !afters[band]?.includes(version.id)
        ? `${short(version.author) || 'Someone'} added it before seeing the settlement, so it starts the next round rather than reopening it.`
        : null
    const row: HistoryRow = {
      id: e.id,
      face: face(values.money.payers[0]?.member ?? ''),
      title: titleOf(values, short),
      line: [historyLine(e, ctx), rowMoney(values.money, view.group?.currency ?? '').typed].filter((x) => x !== null && x !== '').join(' · ') || null,
      amount: rowMoney(values.money, view.group?.currency ?? '').figure,
      removed: e.status === 'removed' && e.contested.length === 0,
      before: band > 0,
      late,
      payment: false,
    }
    sectionOf(values.words.date, band).items.push({ added: e.added, entry: { row } })
  }
  // Payments I am not part of: quiet rows under the day they were written (display only,
  // ADR-0002), placed among my settlement lines by the payments' causal order (owner,
  // 2026-12-08: no line of their own).
  const order = view.payments.map((p) => p.id)
  const mine = settlements.map((s) => order.indexOf(s.payment.id))
  for (const p of view.payments.filter((x) => countsPayment(x) && x.from !== me && x.to !== me)) {
    const at = order.indexOf(p.id)
    let band = 0
    while (band < mine.length && (mine[band] ?? -1) > at) band += 1
    const first = p.history[0]
    const row: HistoryRow = {
      id: p.id,
      face: face(p.from),
      title: `${short(p.from)} paid ${short(p.to)}`,
      line: null,
      amount: amount(p.amountMinor, currencyOf(view.group?.currency ?? '').digits),
      removed: false,
      before: band > 0,
      late: null,
      payment: true,
    }
    sectionOf((first && phones.dayOf(first.id)) ?? today, band).items.push({ added: p.added, entry: { row } })
  }
  // A join sits under the day its phone wrote it, below the settlements whose payer had seen
  // it, in causal order among the rest (owner, 2026-12-10).
  for (const person of view.people) {
    for (const phone of person.phones) {
      const line = joinLine(view, me, phone, phones.thisPhone(phone.event), face(phone.member))
      if (line === null) continue
      const band = bandOf(phone.event)
      sectionOf(phones.dayOf(phone.event) ?? today, band).items.push({ added: phone.added, entry: { join: band > 0 ? { ...line, before: true } : line } })
    }
  }
  sections.sort((a, b) => a.band - b.band || compareText(b.date, a.date))
  return {
    group: view.group?.name ?? '',
    sections: sections.map(({ items, ...section }) => {
      // Stable: entries that tie keep the order above.
      const entries = [...items].sort((a, b) => b.added - a.added).map((item) => item.entry)
      return {
        ...section,
        entries,
        joins: entries.flatMap((x) => ('join' in x ? [x.join] : [])),
        rows: entries.flatMap((x) => ('row' in x ? [x.row] : [])),
      }
    }),
    lines: settlements.map((s) => s.line),
  }
}

// The join lines alone, newest day first: the balance shows them while it has no Recent list
// (DESIGN §10.41).
export function joinLines(view: View, me: MemberId, today: string, phones: Phones): readonly JoinLine[] {
  return historyScreen(view, me, today, () => false, phones).sections.flatMap((s) => s.joins)
}
