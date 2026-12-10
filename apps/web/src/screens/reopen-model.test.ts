import type { MemberId } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { meet, otherPhone, type Phone, phoneOf, testGroup } from '../testing/group.ts'
import { reopenCards, reopenLine, settlementSheet } from './reopen-model.ts'

// Ade paid Nkem 22.20 and Nkem said it arrived; both phones have seen it all.
async function settled() {
  const g = await testGroup('Ade O.', 'EUR', 'Ski house, Jan')
  const nkem = await g.member('Nkem A.')
  await g.spend('Nkem A.', 4440, ['Ade O.', 'Nkem A.'], 'Ski rental')
  let ade = phoneOf(g)
  let hers = await otherPhone(ade, nkem, 400)
  const id = await ade.replica.claimPayment({ to: nkem, amountMinor: 2220 })
  ;[ade, hers] = await meet(ade, hers)
  await hers.replica.confirmPayment(id)
  ;[ade, hers] = await meet(ade, hers)
  const phones = { ade, hers }
  return {
    me: g.me,
    nkem,
    id,
    phones,
    // Exchange what both phones hold, and keep the reopened replicas.
    meet: async () => {
      ;[phones.ade, phones.hers] = await meet(phones.ade, phones.hers)
    },
  }
}

const LINE = { title: ['You and Nkem settled'], line: ['You sent Nkem ', { figure: '22.20' }, ' and Nkem said it arrived'] }
const sheetOf = (phone: Phone, me: MemberId, id: string) => settlementSheet(phone.replica.getSnapshot(), me, id, LINE)
const paymentOf = (phone: Phone, id: string) => {
  const p = phone.replica.getSnapshot().payments.find((x) => x.id === id)
  if (p === undefined) throw new Error('no payment')
  return p
}

describe('the settlement sheet (09-reopen-2, -3)', () => {
  it('says what settled and offers to ask the other side, with the form’s words', async () => {
    const { me, id, phones } = await settled()
    expect(sheetOf(phones.ade, me, id)).toEqual({
      title: ['You and Nkem settled'],
      body: ['You sent Nkem ', { figure: '22.20' }, ' and Nkem said it arrived', '.'],
      ask: {
        row: 'Ask Nkem to reopen it',
        title: 'Ask Nkem to reopen?',
        body: ['If Nkem agrees, the ', { figure: '22.20' }, ' counts as unpaid again and your balances come back. If not, it stays settled.'],
        hint: 'Optional. Nkem sees this.',
        button: 'Ask Nkem',
      },
      withdraw: null,
      answer: null,
    })
  })

  it('while my request waits: it stays settled, and I can take it back; the line says so beneath the barrier (09-reopen-4)', async () => {
    const { me, id, phones } = await settled()
    const request = await phones.ade.replica.requestReopen(id, 'I sent it to Nkem’s old account')
    expect(sheetOf(phones.ade, me, id)).toMatchObject({ title: ['Asked Nkem to reopen'], body: ['It stays settled until Nkem answers.'], ask: null, withdraw: { request, words: 'Take the request back' }, answer: null })
    expect(reopenLine(paymentOf(phones.ade, id), me, phones.ade.replica.getSnapshot())).toEqual({
      title: ['Asked Nkem to reopen'],
      line: ['It stays settled until Nkem answers. You can take the request back.'],
    })
    expect(paymentOf(phones.ade, id).status).toBe('confirmed')
  })

  it('on the other phone: the request, its note, and the answer; declined, the asker is told and may ask again (09-reopen-5, -6b)', async () => {
    const { me, nkem, id, phones, meet } = await settled()
    const request = await phones.ade.replica.requestReopen(id, '  I sent it to Nkem’s old account ')
    await meet()
    expect(sheetOf(phones.hers, nkem, id)).toMatchObject({ body: ['Ade asks to reopen it.', ' “I sent it to Nkem’s old account”'], answer: { request }, ask: null })
    expect(reopenLine(paymentOf(phones.hers, id), nkem, phones.hers.replica.getSnapshot())?.line).toEqual(['Ade asked to reopen it. It stays settled until you answer.'])
    await phones.hers.replica.answerReopen(request, false)
    await meet()
    expect(reopenLine(paymentOf(phones.ade, id), me, phones.ade.replica.getSnapshot())).toEqual({
      title: null,
      line: ['Nkem left it closed, so it stays settled. If something is still wrong, talk to Nkem.'],
    })
    expect(sheetOf(phones.ade, me, id)?.ask?.row).toBe('Ask Nkem to reopen it')
    // Nkem, having declined, sees the settlement as it was.
    expect(reopenLine(paymentOf(phones.hers, id), nkem, phones.hers.replica.getSnapshot())).toBeNull()
  })

  it('taken back, it is as if never asked; accepted, the payment no longer stands and there is no sheet', async () => {
    const { me, nkem, id, phones, meet } = await settled()
    const first = await phones.ade.replica.requestReopen(id)
    await phones.ade.replica.withdrawReopen(first)
    expect(reopenLine(paymentOf(phones.ade, id), me, phones.ade.replica.getSnapshot())).toBeNull()
    expect(sheetOf(phones.ade, me, id)?.ask).not.toBeNull()
    const second = await phones.ade.replica.requestReopen(id)
    await meet()
    await phones.hers.replica.answerReopen(second, true)
    await meet()
    expect(sheetOf(phones.ade, me, id)).toBeNull()
    expect(sheetOf(phones.hers, nkem, id)).toBeNull()
  })
})

describe('reopen cards on the balance (09-reopen-5, -6a)', () => {
  it('the other side sees the request naming the amount, and the note in quotes; with no note, what each answer does', async () => {
    const { nkem, id, phones, meet } = await settled()
    const request = await phones.ade.replica.requestReopen(id, 'I sent it to Nkem’s old account.')
    await meet()
    expect(reopenCards(phones.hers.replica.getSnapshot(), nkem, [])).toMatchObject([
      { kind: 'asked-me', request, title: ['Ade asks to reopen the ', { figure: '22.20' }, ' they sent you'], body: ['“I sent it to Nkem’s old account.”'] },
    ])
    await phones.ade.replica.withdrawReopen(request)
    await meet()
    expect(reopenCards(phones.hers.replica.getSnapshot(), nkem, [])).toEqual([])
    // The payee may ask too; the payer then sees it from their side.
    await phones.hers.replica.requestReopen(id)
    await meet()
    expect(reopenCards(phones.ade.replica.getSnapshot(), phones.ade.replica.member, [])).toMatchObject([
      { kind: 'asked-me', title: ['Nkem asks to reopen the ', { figure: '22.20' }, ' you sent them'], body: ['If you reopen it, it counts as unpaid again. If not, it stays settled.'] },
    ])
  })

  it('accepted: the asker is told once, on a phone that is to tell it', async () => {
    const { me, id, phones, meet } = await settled()
    const request = await phones.ade.replica.requestReopen(id)
    await meet()
    await phones.hers.replica.answerReopen(request, true)
    await meet()
    expect(reopenCards(phones.ade.replica.getSnapshot(), me, [])).toEqual([])
    expect(reopenCards(phones.ade.replica.getSnapshot(), me, [request])).toMatchObject([
      { kind: 'reopened', request, title: ['Nkem reopened it'], body: ['The ', { figure: '22.20' }, ' counts as unpaid again, so your balances are back as they were.'] },
    ])
  })
})
