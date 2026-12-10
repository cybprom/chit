// A payment that may have been written twice (DESIGN §10.35): the payer said they sent it and
// the payee recorded it, neither seeing the other. Contested, so a dark card on every phone
// (assertion 07), and a decision screen in the conflict screen's geometry: both payments at
// equal weight, buttons that name their outcome. Not a money move: nothing is terracotta.
import type { DuplicateChoice, DuplicateView, MemberId, PaymentId, View } from 'chit-ledger'
import type { FormCommand } from '../commands.ts'
import { amount, currencyOf, firstName } from '../format.ts'
import { type Face, faceOf } from '../people.ts'
import type { Segment } from '../ui/Words.tsx'

// Each open question once: it is listed on both its payments.
export const openQuestions = (view: View): DuplicateView[] =>
  view.payments.filter((p) => p.kind === 'claim').flatMap((p) => p.duplicates.filter((d) => d.decision === 'contested' && d.claim === p.id))

export type DuplicateCard = { readonly id: string; readonly title: string; readonly body: readonly Segment[]; readonly action: string; readonly claim: PaymentId; readonly record: PaymentId }

const TITLE = 'One payment or two?'

function wordsOf(view: View, me: MemberId, q: DuplicateView) {
  const claim = view.payments.find((p) => p.id === q.claim)
  if (claim === undefined) return null
  const { digits } = currencyOf(view.group?.currency ?? '')
  const figure = { figure: amount(claim.amountMinor, digits) }
  const name = (id: MemberId) => firstName(view.members.find((m) => m.id === id)?.name ?? '')
  const subject = (id: MemberId) => (id === me ? 'You' : name(id))
  const object = (id: MemberId) => (id === me ? 'you' : name(id))
  const body: Segment[] = [
    `${subject(claim.from)} said ${claim.from === me ? 'you' : 'they'} sent ${object(claim.to)} `,
    figure,
    ` and ${object(claim.to)} said ${claim.to === me ? `${name(claim.from)} paid you` : `${object(claim.from)} paid`}, neither seeing the other. It counts once until someone chooses.`,
  ]
  return { claim, figure, name, subject, object, body }
}

export function duplicateCards(view: View, me: MemberId): DuplicateCard[] {
  return openQuestions(view).flatMap((q) => {
    const w = wordsOf(view, me, q)
    return w === null ? [] : [{ id: `${q.claim}/${q.record}`, title: TITLE, body: w.body, action: 'Choose', claim: q.claim, record: q.record }]
  })
}

export type DuplicateVersion = { readonly event: string; readonly face: Face; readonly name: string; readonly did: string; readonly changes: readonly (readonly Segment[])[] }
export type DuplicateAnswer = { readonly button: FormCommand; readonly pending: string; readonly choice: DuplicateChoice }
export type DuplicateScreen = {
  readonly group: string
  readonly title: string
  readonly body: readonly Segment[]
  readonly versions: readonly DuplicateVersion[]
  readonly same: DuplicateAnswer
  readonly two: DuplicateAnswer
  readonly note: string
}

// Null once decided, here or on another phone.
export function duplicateScreen(view: View, me: MemberId, claim: PaymentId, record: PaymentId): DuplicateScreen | null {
  const q = openQuestions(view).find((x) => x.claim === claim && x.record === record)
  if (q === undefined || q.same === null || q.two === null) return null
  const w = wordsOf(view, me, q)
  if (w === null) return null
  const { from, to } = w.claim
  const face = (id: MemberId) => faceOf(view, id, id === me ? 'You' : (view.members.find((m) => m.id === id)?.name ?? ''))
  return {
    group: view.group?.name ?? '',
    title: TITLE,
    body: w.body,
    versions: [
      { event: q.claim, face: face(from), name: w.subject(from), did: from === me ? 'said you sent it' : 'said they sent it', changes: [[w.figure, ` to ${w.object(to)}`]] },
      { event: q.record, face: face(to), name: w.subject(to), did: to === me ? 'said you were paid' : 'said they were paid', changes: [[w.figure, ` from ${w.object(from)}`]] },
    ],
    same: { button: { words: 'Same payment: count it once', ready: true }, pending: 'Counting it once', choice: q.same },
    two: { button: { words: 'Two payments: count both', ready: true }, pending: 'Counting both', choice: q.two },
    note: 'Anyone in the group can choose.',
  }
}
