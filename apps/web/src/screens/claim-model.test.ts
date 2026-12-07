import { describe, expect, it } from 'vitest'
import { screenObligation } from '../obligation.ts'
import { meet, otherPhone, type Phone, phoneOf, type TestGroup, testGroup } from '../testing/group.ts'
import { claimCards } from './claim-model.ts'

const ME = 'Aleks R.'

// I paid 36.00 for Theo and me: Theo owes me 18.00. Theo's phone holds the same records.
async function porto(seed = 910): Promise<{ g: TestGroup; theo: Phone; theoId: string }> {
  const g = await testGroup(ME, 'EUR', 'Porto', seed)
  await g.member('Theo B.')
  await g.spend(ME, 3600, [ME, 'Theo B.'])
  const theo = await otherPhone(phoneOf(g), g.id('Theo B.'), seed + 1)
  return { g, theo, theoId: g.id('Theo B.') }
}

const cardsOf = (phone: Phone, me: string, putBack: readonly string[] = []) => {
  const view = phone.replica.getSnapshot()
  return claimCards(view, me, screenObligation(view, me).confirm, putBack)
}

describe('claimCards: one record, a quiet card on the payer’s phone and a washed one on the payee’s (09-settle-2, -3)', () => {
  it('the payer: on its way, nothing else to do; never signalled', async () => {
    const { g, theo, theoId } = await porto()
    await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    const [card] = cardsOf(theo, theoId)
    expect(card).toMatchObject({
      kind: 'sent',
      title: [{ figure: '18.00' }, ' on its way to Aleks'],
      body: 'You said you sent it. It counts as paid once Aleks says it arrived. Nothing else to do.',
      signal: undefined,
    })
    expect(card?.face.initial).toBe('A')
  })

  it('the payee: did it arrive, with the signal on the claim the screen’s move answers', async () => {
    const { g, theo } = await porto()
    const id = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    const [card] = cardsOf(theo, g.me)
    expect(card).toMatchObject({ kind: 'asked', payment: id, title: ['Theo says they sent you ', { figure: '18.00' }], body: 'Did it arrive?' })
    expect(card?.signal).toBeDefined()
  })

  it('a second claim to me is asked too, but quietly: one region per screen (assertion 02)', async () => {
    const { g, theo } = await porto()
    await theo.replica.claimPayment({ to: g.me, amountMinor: 1000 })
    await theo.replica.claimPayment({ to: g.me, amountMinor: 800 })
    const cards = cardsOf(theo, g.me)
    expect(cards.map((c) => [c.kind, c.signal !== undefined])).toEqual([
      ['asked', true],
      ['asked', false],
    ])
  })
})

describe('claimCards: money that has not arrived (09-never-arrived-*)', () => {
  it('after “Not yet”, the payee sees what they said, and the payer sees it too, with Put it back', async () => {
    const { g, theo, theoId } = await porto()
    const id = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    let [mine, his] = await meet(phoneOf(g), theo)
    await mine.replica.notYetPayment(id)
    expect(cardsOf(mine, g.me)).toMatchObject([
      { kind: 'waiting', title: ['You said Theo’s ', { figure: '18.00' }, ' hasn’t arrived yet'], body: 'Theo can see that. Nothing changes until it arrives.', signal: undefined },
    ])
    ;[mine, his] = await meet(mine, his)
    expect(cardsOf(his, theoId)).toMatchObject([
      {
        kind: 'not-arrived',
        title: ['Aleks hasn’t received the ', { figure: '18.00' }, ' yet'],
        body: 'It may still be on its way. If it didn’t go through, put it back and pay again when you can.',
        signal: undefined,
      },
    ])
  })

  it('put back: never restates either claim, and only on the phone that put it back, this visit', async () => {
    const { g, theo, theoId } = await porto()
    const id = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    await theo.replica.retractPayment(id)
    expect(cardsOf(theo, theoId)).toEqual([])
    const [card] = cardsOf(theo, theoId, [id])
    expect(card).toMatchObject({ kind: 'put-back', title: ['You put the ', { figure: '18.00' }, ' back'], body: 'It counts as unpaid again, exactly as before. Nothing was lost.' })
    expect(JSON.stringify(card)).not.toMatch(/sent|arrived|received/)
  })

  it('confirmed or void, no card: the balance says the rest', async () => {
    const { g, theo } = await porto()
    const id = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
    const [mine] = await meet(phoneOf(g), theo)
    await mine.replica.confirmPayment(id)
    expect(cardsOf(mine, g.me)).toEqual([])
  })
})
