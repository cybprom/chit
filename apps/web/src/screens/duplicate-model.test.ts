import type { View } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { claimCards } from './claim-model.ts'
import { meet, otherPhone, type Phone, phoneOf, testGroup } from '../testing/group.ts'
import { duplicateCards, duplicateScreen, openQuestions } from './duplicate-model.ts'

const ME = 'Aleks R.'

// Theo says he sent Aleks 18.00 while Aleks, not having seen it, records 18.00 from Theo.
async function twice(seed = 930): Promise<{ mine: Phone; his: Phone; me: string; theo: string; maya: string; claim: string; record: string }> {
  const g = await testGroup(ME, 'EUR', 'Porto', seed)
  for (const name of ['Theo B.', 'Maya O.']) await g.member(name)
  await g.spend(ME, 3600, [ME, 'Theo B.'])
  const theo = await otherPhone(phoneOf(g), g.id('Theo B.'), seed + 1)
  const claim = await theo.replica.claimPayment({ to: g.me, amountMinor: 1800 })
  const record = await g.replica.recordPayment({ from: g.id('Theo B.'), amountMinor: 1800 })
  const [mine, his] = await meet(phoneOf(g), theo)
  return { mine, his, me: g.me, theo: g.id('Theo B.'), maya: g.id('Maya O.'), claim, record }
}

const view = (p: Phone): View => p.replica.getSnapshot()

describe('a payment that may have been written twice (DESIGN §10.35, ADR-0004 second amendment)', () => {
  it('is contested on every phone: one dark card per question, the body in each one’s words', async () => {
    const { mine, his, me, theo, maya, claim, record } = await twice()
    expect(openQuestions(view(mine)).map((q) => [q.claim, q.record])).toEqual([[claim, record]])
    expect(duplicateCards(view(mine), me)).toEqual([
      {
        id: `${claim}/${record}`,
        title: 'One payment or two?',
        body: ['Theo said they sent you ', { figure: '18.00' }, ' and you said Theo paid you, neither seeing the other. It counts once until someone chooses.'],
        action: 'Choose',
        claim,
        record,
      },
    ])
    expect(duplicateCards(view(his), theo)[0]?.body).toEqual(['You said you sent Aleks ', { figure: '18.00' }, ' and Aleks said you paid, neither seeing the other. It counts once until someone chooses.'])
    expect(duplicateCards(view(his), maya)[0]?.body).toEqual(['Theo said they sent Aleks ', { figure: '18.00' }, ' and Aleks said Theo paid, neither seeing the other. It counts once until someone chooses.'])
  })

  it('the payer’s claim is never plainly on its way while held', async () => {
    const { his, theo } = await twice()
    expect(claimCards(view(his), theo, null, [])).toEqual([])
  })

  it('the decision screen: both payments at equal weight, buttons that name their outcome', async () => {
    const { mine, me, claim, record } = await twice()
    const s = duplicateScreen(view(mine), me, claim, record)
    expect(s).toMatchObject({
      group: 'Porto',
      title: 'One payment or two?',
      versions: [
        { name: 'Theo', did: 'said they sent it', changes: [[{ figure: '18.00' }, ' to you']] },
        { name: 'You', did: 'said you were paid', changes: [[{ figure: '18.00' }, ' from Theo']] },
      ],
      same: { button: { words: 'Same payment: count it once', ready: true }, pending: 'Counting it once' },
      two: { button: { words: 'Two payments: count both', ready: true }, pending: 'Counting both' },
      note: 'Anyone in the group can choose.',
    })
    expect(s?.same.choice).not.toBe(s?.two.choice)
  })

  it('once decided, there is no question: no card and no screen', async () => {
    const { mine, me, claim, record } = await twice()
    const s = duplicateScreen(view(mine), me, claim, record)
    if (s === null) throw new Error('no screen')
    await mine.replica.decideDuplicate(s.two.choice)
    expect(duplicateCards(view(mine), me)).toEqual([])
    expect(duplicateScreen(view(mine), me, claim, record)).toBeNull()
  })
})
