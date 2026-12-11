// Following the settlement plan settles everyone, on every screen that shows a balance
// (ADR-0005 amendment 2026-12-11, DESIGN §10.34). A property over random groups.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { balanceObligation, groupsObligation, screenObligation } from '../obligation.ts'
import { meet, otherPhone, type Phone, phoneOf, skiHouse, testGroup } from '../testing/group.ts'
import { balanceScreen } from './balance-model.ts'
import { groupsScreen } from './groups-model.ts'
import { peopleScreen } from './people-model.ts'

const NAMES = ['Ade O.', 'Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Nkem A.']

// Every phone holds what every other holds.
async function everyone(phones: Phone[]): Promise<Phone[]> {
  const out = [...phones]
  for (let round = 0; round < 2; round++) {
    for (let i = 1; i < out.length; i++) {
      const [a, b] = await meet(out[0] as Phone, out[i] as Phone)
      out[0] = a
      out[i] = b
    }
  }
  return out
}

// Each payee records what the plan has each payer send them: it counts at once (ADR-0004).
async function followThePlan(phones: Phone[]): Promise<Phone[]> {
  const view = (phones[0] as Phone).replica.getSnapshot()
  for (const t of view.plan.transfers) {
    const payee = phones.find((p) => p.replica.member === t.to)
    if (payee === undefined) throw new Error('no phone for the payee')
    await payee.replica.recordPayment({ from: t.from, amountMinor: t.amountMinor })
  }
  return everyone(phones)
}

// What every screen that shows a balance says on this phone, for this member.
function nothingOwed(phone: Phone) {
  const view = phone.replica.getSnapshot()
  expect(view.balances.net.every((b) => b.amountMinor === 0)).toBe(true)
  expect(view.plan.transfers).toEqual([])
  for (const { id: me } of view.members) {
    const s = balanceScreen(view, me, screenObligation(view, me).pay)
    expect([me, s.state, s.owe, s.owed, s.move]).toEqual([me, 'square', null, null, null])
    expect(balanceObligation(view, me)).toBeNull()
    const entries = [{ group: phone.replica.group, view, me }]
    const list = groupsScreen(entries, groupsObligation(entries))
    expect(list.needs).toBeNull()
    expect(list.settled?.rows.map((r) => r.line)).toEqual(['Everyone is square'])
    expect(peopleScreen(view, me, '2026-03-07', () => undefined).rows.filter((r) => r.chip?.kind === 'remind')).toEqual([])
  }
}

describe('after everyone pays as the settlement plan says', () => {
  it('Ski house: the person everyone paid shows nobody owing anyone', async () => {
    const g = await skiHouse('Ade O.')
    const phones = [phoneOf(g)]
    for (const [i, name] of ['Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Jonas K.', 'Nkem A.'].entries()) phones.push(await otherPhone(phoneOf(g), g.id(name), 600 + i))
    // Direct balances do not all vanish when the money is routed through the plan.
    const settled = await followThePlan(await everyone(phones))
    expect((settled[0] as Phone).replica.getSnapshot().balances.pairwise.length).toBeGreaterThan(0)
    for (const phone of settled) nothingOwed(phone)
  })

  it('over random groups: every net is zero and every member’s rows are empty on every phone', async () => {
    const spend = fc.record({ payer: fc.nat(5), among: fc.uniqueArray(fc.nat(5), { minLength: 1, maxLength: 6 }), amount: fc.integer({ min: 1, max: 200_000 }) })
    let routed = 0
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 6 }), fc.array(spend, { minLength: 1, maxLength: 8 }), async (size, spends) => {
        const names = NAMES.slice(0, size)
        const g = await testGroup(names[0], 'EUR', 'Random')
        for (const name of names.slice(1)) await g.member(name)
        for (const s of spends) {
          const among = [...new Set(s.among.map((i) => names[i % size] as string))]
          await g.spend(names[s.payer % size] as string, s.amount, among)
        }
        const phones = [phoneOf(g)]
        for (const [i, name] of names.slice(1).entries()) phones.push(await otherPhone(phoneOf(g), g.id(name), 700 + i))
        const settled = await followThePlan(phones)
        if ((settled[0] as Phone).replica.getSnapshot().balances.pairwise.length > 0) routed++
        for (const phone of settled) nothingOwed(phone)
      }),
      { numRuns: 40, seed: 20261211 },
    )
    // The bug lives where the plan routes money past direct balances: count that it was tried.
    expect(routed).toBeGreaterThan(5)
  }, 120_000)
})
