// What happened to an expense, told from the fold's events in causal order (07-expense-*).
// Never a clock time (assertion 15). A line that mentions the date says no more about sync
// than the event itself, so date and order never share a line (assertion 16).
import { type ExpenseEvent, type ExpenseView, type MemberId, type Money, sameContent, type Values } from 'chit-ledger'
import { extraOf, lastRemoval, shownValues } from '../expense.ts'
import { amount } from '../format.ts'
import type { Segment } from '../ui/Words.tsx'

export type HistoryContext = {
  readonly me: MemberId
  // "You" for me; others as the screen names them.
  readonly name: (id: MemberId) => string
  // People in the order the screen lists them.
  readonly order: readonly MemberId[]
  readonly digits: number
  // An event of mine the others have not received, while this phone has no live sync.
  readonly unsent: (event: string) => boolean
}

export type Line = { readonly key: string; readonly author: MemberId; readonly parts: readonly Segment[] }

const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const inWords = (n: number): string => NUMBER_WORDS[n] ?? String(n)
const listOf = (items: readonly string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)

// Mid-sentence I am "you".
const inSentence = (ctx: HistoryContext, id: MemberId): string => (id === ctx.me ? 'you' : ctx.name(id))
const possessive = (ctx: HistoryContext, id: MemberId): string => (id === ctx.me ? 'your' : `${ctx.name(id)}’s`)

const byOrder = (ctx: HistoryContext, ids: readonly MemberId[]): MemberId[] => [...new Set(ids)].sort((a, b) => ctx.order.indexOf(a) - ctx.order.indexOf(b))

const membersOf = (money: Money): string => money.split.shares.map((s) => s.member).join(',')
const payersOf = (money: Money): string => money.payers.map((p) => p.member).join(',')

// What a change changed, each a phrase after "changed".
function changes(was: Values, now: Values, ctx: HistoryContext): { parts: Segment[][]; dated: boolean } {
  const parts: Segment[][] = []
  const fig = (minor: number): Segment => ({ figure: amount(minor, ctx.digits) })
  if (!sameContent(was.money, now.money)) {
    if (was.money.amountMinor !== now.money.amountMinor || was.money.currency !== now.money.currency) parts.push(['the amount from ', fig(was.money.amountMinor), ' to ', fig(now.money.amountMinor)])
    if (payersOf(was.money) !== payersOf(now.money) || (now.money.payers.length > 1 && !sameContent(was.money.payers, now.money.payers))) parts.push(['who paid'])
    if (was.money.split.kind !== now.money.split.kind || membersOf(was.money) !== membersOf(now.money)) parts.push(['how it’s split'])
    if (parts.length === 0) parts.push(['how it’s split'])
  }
  const from = was.words.description.trim()
  const to = now.words.description.trim()
  if (from !== to) parts.push([`what it was for${from === '' ? '' : `, from “${from}”`}${to === '' ? '' : ` to “${to}”`}`])
  const dated = was.words.date !== now.words.date
  if (dated) parts.push(['the date'])
  if ((was.words.note ?? '') !== (now.words.note ?? '')) parts.push(['the note'])
  return { parts, dated }
}

const joined = (parts: readonly Segment[][]): Segment[] => parts.flatMap((part, i) => [...(i === 0 ? [] : [i === parts.length - 1 ? ' and ' : ', ']), ...part])

// "The extra cent moved to Sam." when an equal split's leftover units go elsewhere (07-expense-4).
function extraMoved(was: Money, now: Money, ctx: HistoryContext): string | null {
  if (ctx.digits !== 2 || was.split.kind !== 'equal' || now.split.kind !== 'equal') return null
  const before = byOrder(ctx, extraOf(was.split.shares))
  const after = byOrder(ctx, extraOf(now.split.shares))
  if (after.length === 0 || before.join() === after.join()) return null
  const names = listOf(after.map((id) => inSentence(ctx, id)))
  return after.length === 1 ? ` The extra cent moved to ${names}.` : ` The extra cents moved to ${names}.`
}

// Whose changes this event's author had not seen. Their own, from another phone, are not news.
function without(event: ExpenseEvent, authors: ReadonlyMap<string, MemberId>, ctx: HistoryContext): string | null {
  const others = byOrder(
    ctx,
    event.unseen.flatMap((id) => authors.get(id) ?? []).filter((id) => id !== event.author),
  )
  if (others.length === 0) return null
  return others.length === 1 ? `, without seeing ${possessive(ctx, others[0] ?? '')} change` : `, without seeing changes by ${listOf(others.map((id) => inSentence(ctx, id)))}`
}

function eventLine(e: ExpenseView, i: number, authors: ReadonlyMap<string, MemberId>, ctx: HistoryContext): Segment[] {
  const event = e.history[i]
  if (event === undefined) return []
  const who = ctx.name(event.author)
  const last = i === e.history.length - 1
  const unseen = without(event, authors, ctx)
  const values: Values | null = event.money && event.words ? { money: event.money, words: event.words } : null
  switch (event.kind) {
    case 'added':
      return [`${who} added this.`]
    case 'changed': {
      if (event.was === null || values === null) return [`${who} changed it.`]
      const { parts, dated } = changes(event.was, values, ctx)
      // A date is a human assertion; a line naming it carries no sync order (assertion 16).
      const causal = dated ? '' : (unseen ?? (event.author === ctx.me ? '' : ', after seeing it'))
      const moved = extraMoved(event.was.money, values.money, ctx)
      return [`${who} changed `, ...(parts.length === 0 ? ['it'] : joined(parts)), `${causal}.${moved ?? ''}`]
    }
    case 'removed':
      return [`${who} removed it${unseen ?? ''}.${last && e.status === 'removed' && e.contested.length === 0 ? ' It no longer counts.' : ''}`]
    case 'restored': {
      const before = e.history.slice(0, i).reverse().find((x) => x.kind === 'removed')?.was
      const tail = !last || e.status !== 'live' ? '' : before && sameContent(before, values) ? ' It counts again, exactly as before.' : ' It counts again.'
      return [`${who} put it back${unseen ?? ''}.${tail}`]
    }
    case 'resolved': {
      if (values === null) return [`${who} chose to remove it.`]
      const owners = byOrder(
        ctx,
        event.kept.flatMap((id) => authors.get(id) ?? []),
      )
      if (owners.length !== 1) return [`${who} chose a version.`]
      const [owner = ''] = owners
      const whose = owner === event.author ? (owner === ctx.me ? 'your own' : 'their own') : possessive(ctx, owner)
      return [`${who} chose ${whose} version.`]
    }
  }
}

// "What happened" (07-expense-2): one line per event, and a line under each of mine still
// on this phone. Read by the people who were there, so it names them.
export function whatHappened(e: ExpenseView, ctx: HistoryContext): readonly Line[] {
  const authors = new Map(e.history.map((event) => [event.id, event.author]))
  return e.history.flatMap((event, i): Line[] => {
    const line = { key: event.id, author: event.author, parts: eventLine(e, i, authors, ctx) }
    if (!ctx.unsent(event.id)) return [line]
    return [line, { key: `${event.id}:unsent`, author: event.author, parts: ['Not sent yet. It reaches everyone when your phone finds signal.'] }]
  })
}

const UNSENT: Record<ExpenseEvent['kind'], string> = {
  added: 'you added it',
  changed: 'you changed it',
  removed: 'you removed it',
  restored: 'you put it back',
  resolved: 'you chose a version',
}

// The second line of a row in the group history (05-history-2): who paid, then the one
// thing worth knowing. Sync state lives here; the date is the section above (assertion 16).
export function historyLine(e: ExpenseView & { readonly uncounted?: unknown }, ctx: HistoryContext): string {
  const values = shownValues(e)
  const payers = values?.money.payers.map((p) => p.member) ?? []
  const paid = payers.length === 0 ? '' : `${listOf(payers.map((id, i) => (i === 0 ? ctx.name(id) : inSentence(ctx, id))))} paid`
  const unsent = [...e.history].reverse().find((event) => ctx.unsent(event.id))
  const note = ((): string | null => {
    if (unsent !== undefined) return unsent.kind === 'added' && payers.includes(ctx.me) ? 'not sent yet' : `${UNSENT[unsent.kind]}, not sent yet`
    if (e.contested.length > 0) return `${inWords(e.sides.length)} versions, until someone chooses`
    if (e.status === 'removed') {
      const removal = lastRemoval(e)
      return removal === undefined ? 'removed' : `${inSentence(ctx, removal.author)} removed it`
    }
    if (e.uncounted !== undefined) return 'doesn’t count yet'
    const sharing = values?.money.split.kind === 'equal' ? values.money.split.shares.length : 0
    return sharing > 1 ? `split ${inWords(sharing)} ways` : null
  })()
  return [paid, note].filter((part) => part !== null && part !== '').join(' · ')
}
