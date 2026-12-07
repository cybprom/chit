// Payments in flight as cards on the balance (09-settle-2, -3, 09-never-arrived-*): one record,
// a quiet card on the payer's phone and the payee's question on theirs. The only signal is
// the screen's confirm obligation (DESIGN §4, §10.1).
import type { MemberId, PaymentId, PaymentView, View } from 'chit-ledger'
import { amount, currencyOf, firstName } from '../format.ts'
import { type ActionSignal, type ConfirmObligation, sentBy } from '../obligation.ts'
import { type Face, faceOf } from '../people.ts'
import type { Segment } from '../ui/Words.tsx'
import { listOf } from './balance-model.ts'

export type ClaimKind = 'sent' | 'not-arrived' | 'put-back' | 'asked' | 'waiting'
export type ClaimCard = {
  readonly kind: ClaimKind
  readonly payment: PaymentId
  readonly face: Face
  readonly title: readonly Segment[]
  readonly body: string
  readonly signal: ActionSignal | undefined
}

const counting = (p: PaymentView): boolean => p.kind === 'claim' && !p.held && p.uncounted === undefined

// `putBack`: payments this phone put back during this visit, said once in their place.
export function claimCards(view: View, me: MemberId, confirm: ConfirmObligation | null, putBack: readonly PaymentId[]): ClaimCard[] {
  const { digits } = currencyOf(view.group?.currency ?? '')
  const money = (minor: number) => amount(minor, digits)
  const name = (id: MemberId): string => view.members.find((m) => m.id === id)?.name ?? ''
  const card = (p: PaymentView, kind: ClaimKind, who: MemberId, title: Segment[], body: string): ClaimCard => ({
    kind,
    payment: p.id,
    face: faceOf(view, who, name(who)),
    title,
    body,
    signal: kind === 'asked' && confirm?.payment === p.id ? confirm.signal : undefined,
  })
  const flying = view.payments.filter((p) => counting(p) && p.status === 'in-flight')
  const asked = flying
    .filter((p) => p.to === me)
    .map((p) => {
      const payer = firstName(name(p.from))
      return p.notArrived
        ? card(p, 'waiting', p.from, [`You said ${payer}’s `, { figure: money(p.amountMinor) }, ' hasn’t arrived yet'], `${payer} can see that. Nothing changes until it arrives.`)
        : card(p, 'asked', p.from, [`${payer} says they sent you `, { figure: money(p.amountMinor) }], 'Did it arrive?')
    })
  const sent = flying
    .filter((p) => p.from === me)
    .map((p) => {
      const payee = firstName(name(p.to))
      return p.notArrived
        ? card(p, 'not-arrived', p.to, [`${payee} hasn’t received the `, { figure: money(p.amountMinor) }, ' yet'], 'It may still be on its way. If it didn’t go through, put it back and pay again when you can.')
        : card(p, 'sent', p.to, [{ figure: money(p.amountMinor) }, ` on its way to ${payee}`], `You said you sent it. It counts as paid once ${payee} says it arrived. Nothing else to do.`)
    })
  // Neither claim restated: what changed, and that nothing was lost (09-never-arrived-4).
  const back = view.payments
    .filter((p) => putBack.includes(p.id) && p.from === me && p.status === 'void')
    .map((p) => card(p, 'put-back', p.to, ['You put the ', { figure: money(p.amountMinor) }, ' back'], 'It counts as unpaid again, exactly as before. Nothing was lost.'))
  return [...asked, ...sent, ...back]
}

// Under the hero, on the payer's phone (09-settle-2, 09-never-arrived-3).
export function heroNote(view: View, me: MemberId): string | null {
  const sent = sentBy(view, me)
  if (sent.length === 0) return null
  const payees = listOf([...new Set(sent.map((p) => p.to))].map((id) => firstName(view.members.find((m) => m.id === id)?.name ?? '')))
  if (sent.some((p) => p.notArrived)) return `Sent, but ${payees} ${payees.includes(' and ') ? 'haven’t' : 'hasn’t'} seen it arrive`
  const owed = -(view.balances.net.find((b) => b.member === me)?.amountMinor ?? 0)
  const total = sent.reduce((sum, p) => sum + p.amountMinor, 0)
  return total >= owed ? `All of it is on its way to ${payees}` : `Some of it is on its way to ${payees}`
}
