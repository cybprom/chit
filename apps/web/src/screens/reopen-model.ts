// Reopening a settlement (09-reopen-*): where a confirmed payment stands with its requests,
// the settlement sheet and its form, the question on the other party's balance, and the answer
// told once on the asker's. Asking moves nothing; the barrier stands until a clear yes (DESIGN §4,
// ADR-0004).
import type { MemberId, PaymentView, RequestId, View } from 'chit-ledger'
import { amount, currencyOf, firstName } from '../format.ts'
import { type Face, faceOf } from '../people.ts'
import type { Segment } from '../ui/Words.tsx'

// `asked`: my request waits; `asked-me`: theirs waits for me; `left-closed`: they declined mine.
export type Reopening =
  | { readonly kind: 'none' }
  | { readonly kind: 'asked'; readonly request: RequestId }
  | { readonly kind: 'asked-me'; readonly request: RequestId; readonly note: string }
  | { readonly kind: 'left-closed' }

// By the latest request: one at a time, and a withdrawn one is as if never asked.
export function reopeningOf(p: PaymentView, me: MemberId): Reopening {
  const latest = p.reopen[p.reopen.length - 1]
  if (latest === undefined || latest.answer === 'withdrawn' || latest.answer === 'accepted') return { kind: 'none' }
  if (latest.answer === 'pending') return latest.by === me ? { kind: 'asked', request: latest.id } : { kind: 'asked-me', request: latest.id, note: latest.note.trim() }
  return latest.by === me ? { kind: 'left-closed' } : { kind: 'none' }
}

const words = (view: View) => {
  const { digits } = currencyOf(view.group?.currency ?? '')
  const name = (id: MemberId) => firstName(view.members.find((m) => m.id === id)?.name ?? '')
  return { figure: (minor: number) => ({ figure: amount(minor, digits) }), name }
}

export type AskForm = { readonly row: string; readonly title: string; readonly body: readonly Segment[]; readonly hint: string; readonly button: string }
export type SettlementSheet = {
  readonly title: readonly Segment[]
  readonly body: readonly Segment[]
  // At most one of these: ask (or ask again), take my request back, or answer theirs.
  readonly ask: AskForm | null
  readonly withdraw: { readonly request: RequestId; readonly words: string } | null
  readonly answer: { readonly request: RequestId } | null
}

// `line`: the settlement's line as History draws it. Null once the payment no longer stands.
export function settlementSheet(view: View, me: MemberId, payment: string, line: { readonly title: readonly Segment[]; readonly line: readonly Segment[] }): SettlementSheet | null {
  const p = view.payments.find((x) => x.id === payment)
  if (p === undefined || p.status !== 'confirmed' || (p.from !== me && p.to !== me)) return null
  const { figure, name } = words(view)
  const other = name(p.from === me ? p.to : p.from)
  const state = reopeningOf(p, me)
  const ask: AskForm = {
    row: `Ask ${other} to reopen it`,
    title: `Ask ${other} to reopen?`,
    body: [`If ${other} agrees, the `, figure(p.amountMinor), ' counts as unpaid again and your balances come back. If not, it stays settled.'],
    hint: `Optional. ${other} sees this.`,
    button: `Ask ${other}`,
  }
  const none = { ask: null, withdraw: null, answer: null }
  switch (state.kind) {
    case 'asked':
      return { ...none, title: [`Asked ${other} to reopen`], body: [`It stays settled until ${other} answers.`], withdraw: { request: state.request, words: 'Take the request back' } }
    case 'asked-me':
      return { ...none, title: line.title, body: [`${other} asks to reopen it.`, ...(state.note === '' ? [] : [` “${state.note}”`])], answer: { request: state.request } }
    case 'left-closed':
      return { ...none, title: line.title, body: [`${other} left it closed, so it stays settled. If something is still wrong, talk to ${other}.`], ask }
    case 'none':
      return { ...none, title: line.title, body: [...line.line, '.'], ask }
  }
}

// What History draws under the pill while a request stands or after one was declined
// (09-reopen-4-pending, -6b). Null: the settlement's own sentence.
export function reopenLine(p: PaymentView, me: MemberId, view: View): { readonly title: readonly Segment[] | null; readonly line: readonly Segment[] } | null {
  const other = words(view).name(p.from === me ? p.to : p.from)
  const state = reopeningOf(p, me)
  if (state.kind === 'asked') return { title: [`Asked ${other} to reopen`], line: [`It stays settled until ${other} answers. You can take the request back.`] }
  if (state.kind === 'asked-me') return { title: null, line: [`${other} asked to reopen it. It stays settled until you answer.`] }
  if (state.kind === 'left-closed') return { title: null, line: [`${other} left it closed, so it stays settled. If something is still wrong, talk to ${other}.`] }
  return null
}

export type ReopenCard = {
  readonly kind: 'asked-me' | 'reopened'
  readonly request: RequestId
  readonly face: Face
  readonly title: readonly Segment[]
  readonly body: readonly Segment[]
}

// On the balance: a request waiting for my answer (09-reopen-5), and a request of mine the
// other side accepted, told once on this phone (`told`, 09-reopen-6a).
export function reopenCards(view: View, me: MemberId, told: readonly RequestId[]): ReopenCard[] {
  const { figure, name } = words(view)
  const face = (id: MemberId) => faceOf(view, id, view.members.find((m) => m.id === id)?.name ?? '')
  const mine = view.payments.filter((p) => (p.from === me || p.to === me) && !p.held && p.uncounted === undefined)
  const asked = mine.flatMap((p): ReopenCard[] => {
    const state = p.status === 'confirmed' ? reopeningOf(p, me) : null
    if (state?.kind !== 'asked-me') return []
    const asker = p.from === me ? p.to : p.from
    const sent = asker === p.from ? ' they sent you' : ' you sent them'
    return [
      {
        kind: 'asked-me',
        request: state.request,
        face: face(asker),
        title: [`${name(asker)} asks to reopen the `, figure(p.amountMinor), sent],
        body: state.note === '' ? ['If you reopen it, it counts as unpaid again. If not, it stays settled.'] : [`“${state.note}”`],
      },
    ]
  })
  const reopened = mine.flatMap((p): ReopenCard[] => {
    const accepted = p.status === 'void' ? p.reopen.find((q) => q.by === me && q.answer === 'accepted' && told.includes(q.id)) : undefined
    if (accepted === undefined) return []
    const other = p.from === me ? p.to : p.from
    return [
      {
        kind: 'reopened',
        request: accepted.id,
        face: face(other),
        title: [`${name(other)} reopened it`],
        body: ['The ', figure(p.amountMinor), ' counts as unpaid again, so your balances are back as they were.'],
      },
    ]
  })
  return [...asked, ...reopened]
}
