import type { ExpenseInput, View } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { mergeOf } from '../expense.ts'
import { meet, otherPhone, type Phone, phoneOf, testGroup } from '../testing/group.ts'
import type { Segment } from '../ui/Words.tsx'
import { conflictScreen, keptOf, mergeScreen } from './conflict-model.ts'

const TODAY = '2026-03-08'
const text = (parts: readonly Segment[]): string => parts.map((p) => (typeof p === 'string' ? p : p.figure)).join('')

// 08-conflict-*: Lisbon, the boat ticket, 120.00 paid by Maya, split between Maya, Inés and me.
async function lisbon() {
  const g = await testGroup('Aleks R.', 'EUR', 'Lisbon, March')
  const maya = await g.member('Maya O.')
  const ines = await g.member('Inés R.')
  const theo = await g.member('Theo B.')
  const input = (amountMinor: number, over: Partial<ExpenseInput> = {}): ExpenseInput => ({
    amountMinor,
    payers: [{ member: maya, amountMinor }],
    split: { kind: 'equal', members: [maya, ines, g.me] },
    description: 'Boat ticket',
    date: '2026-03-07',
    ...over,
  })
  const id = await g.replica.addExpense(input(12000))
  const mine = phoneOf(g)
  const mayas = await otherPhone(mine, maya, 11)
  const theos = await otherPhone(mine, theo, 12)
  // Every phone ends up holding everything; mine is first, and is the one read.
  const settle = async (...phones: Phone[]): Promise<Phone[]> => everyone([mine, ...phones])
  return { g, id, maya, ines, theo, input, mine, mayas, theos, settle }
}

async function everyone(phones: Phone[]): Promise<Phone[]> {
  let all = phones
  for (let round = 0; round < 2; round++) {
    for (let i = 1; i < all.length; i++) {
      const [a, b] = await meet(all[0] as Phone, all[i] as Phone)
      all = all.map((p, j) => (j === 0 ? a : j === i ? b : p))
    }
  }
  return all
}

const expenseIn = (view: View, id: string) => {
  const e = view.expenses.find((x) => x.id === id)
  if (e === undefined) throw new Error('no expense')
  return e
}

const decision = (phone: Phone, id: string) => {
  const view = phone.replica.getSnapshot()
  const s = conflictScreen(view, phone.replica.member, expenseIn(view, id), TODAY)
  if (s === null) throw new Error('not contested')
  return s
}

describe('the decision screen (08-conflict-2-decision)', () => {
  it('a change and a removal: two versions, the state both had seen, buttons that name what they keep', async () => {
    const { id, input, mayas, theos, settle } = await lisbon()
    await mayas.replica.editExpense(id, input(15000))
    await theos.replica.removeExpense(id)
    const [mine] = await settle(mayas, theos)
    const s = decision(mine as Phone, id)

    expect(s.group).toBe('Lisbon, March')
    expect(s.title).toBe('Two versions of Boat ticket need your decision')
    // Sides in dot order, the same on every phone; which comes first depends on replica ids.
    expect(['Maya and Theo', 'Theo and Maya'].map((who) => `${who} both changed it while offline, and neither saw the other’s edit. Both are kept on this phone until you choose.`)).toContain(s.body)
    expect({ value: text(s.before.value), tail: s.before.tail, split: s.before.split }).toEqual({ value: 'Boat ticket · 120.00', tail: '· paid by Maya', split: 'Split between Maya, Inés and you' })

    const byName = Object.fromEntries(s.versions.map((v) => [v.name, v]))
    expect(Object.keys(byName).sort()).toEqual(['Maya', 'Theo'])
    expect(byName.Maya).toMatchObject({ did: 'changed it', share: '50.00', button: { words: 'Keep Maya’s', amount: '150.00', ready: true } })
    expect(byName.Maya?.changes.map(text)).toEqual(['120.00 → 150.00'])
    expect(byName.Theo).toMatchObject({ did: 'removed it', share: '0.00', button: { words: 'Keep Theo’s removal', ready: true } })
    expect(byName.Theo?.changes.map(text)).toEqual(['120.00 → removed'])
    expect(byName.Maya?.face.initial).toBe('M')
    expect(s.note).toBe('Everyone in the group will see the version you keep.')
  })

  it('both versions are built from the same parts, so neither can be the louder one', async () => {
    const { id, input, mayas, theos, settle } = await lisbon()
    await mayas.replica.editExpense(id, input(15000))
    await theos.replica.removeExpense(id)
    const [mine] = await settle(mayas, theos)
    const [a, b] = decision(mine as Phone, id).versions
    expect(Object.keys(a ?? {}).sort()).toEqual(Object.keys(b ?? {}).sort())
    expect(Object.keys(a?.button ?? {}).filter((k) => k !== 'amount')).toEqual(Object.keys(b?.button ?? {}).filter((k) => k !== 'amount'))
  })

  it('my own version: I am "You", and its button says "my"', async () => {
    const { g, id, input, theos, settle } = await lisbon()
    await g.replica.editExpense(id, input(15000))
    await theos.replica.removeExpense(id)
    const [mine] = await settle(theos)
    const s = decision(mine as Phone, id)
    const you = s.versions.find((v) => v.name === 'You')
    expect(you?.button).toMatchObject({ words: 'Keep my', amount: '150.00' })
    expect(['You and Theo', 'Theo and you'].map((who) => `${who} both changed it while offline, and neither saw the other’s edit. Both are kept on this phone until you choose.`)).toContain(s.body)
  })

  it('the same amount split differently: each keeps "their version" and says how it splits (DESIGN §10.13)', async () => {
    const { id, maya, ines, theo, input, mayas, theos, settle } = await lisbon()
    await mayas.replica.editExpense(id, input(12000, { split: { kind: 'equal', members: [maya, ines] } }))
    await theos.replica.editExpense(id, input(12000, { split: { kind: 'equal', members: [maya, ines, theo] } }))
    const [mine] = await settle(mayas, theos)
    const s = decision(mine as Phone, id)
    const byName = Object.fromEntries(s.versions.map((v) => [v.name, v]))
    expect(byName.Maya?.button).toEqual({ words: 'Keep Maya’s version', ready: true })
    expect(byName.Theo?.button).toEqual({ words: 'Keep Theo’s version', ready: true })
    expect(byName.Maya?.changes.map(text)).toEqual(['Split between Maya and Inés'])
    expect(byName.Theo?.changes.map(text)).toEqual(['Split between Maya, Inés and Theo'])
    expect([byName.Maya?.share, byName.Theo?.share]).toEqual(['0.00', '0.00'])
  })

  it('a clash on what it was for alone (DESIGN §10.13)', async () => {
    const { id, input, mayas, theos, settle } = await lisbon()
    await mayas.replica.editExpense(id, input(12000, { description: 'Ferry' }))
    await theos.replica.editExpense(id, input(12000, { description: 'Boat to Belém' }))
    const [mine] = await settle(mayas, theos)
    const s = decision(mine as Phone, id)
    const byName = Object.fromEntries(s.versions.map((v) => [v.name, v]))
    expect(byName.Maya?.changes.map(text)).toEqual(['Boat ticket → Ferry'])
    expect(byName.Theo?.changes.map(text)).toEqual(['Boat ticket → Boat to Belém'])
    expect(byName.Maya?.share).toBe('40.00')
  })

  it('three versions: one card each, the same words (DESIGN §10.13)', async () => {
    const { id, ines, input, mayas, theos, settle, mine } = await lisbon()
    const ineses = await otherPhone(mine, ines, 13)
    await mayas.replica.editExpense(id, input(15000))
    await theos.replica.removeExpense(id)
    await ineses.replica.editExpense(id, input(9000))
    const [me] = await settle(mayas, theos, ineses)
    const s = decision(me as Phone, id)
    expect(s.versions).toHaveLength(3)
    expect(s.title).toBe('Three versions of Boat ticket need your decision')
    expect(s.body).toMatch(/^\S+, \S+ and \S+ all changed it while offline, and none saw the others’ edits\. All are kept on this phone until you choose\.$/)
  })

  it('choosing writes the resolution: every phone agrees, nothing is contested, and there is no screen', async () => {
    const { id, input, mayas, theos, settle } = await lisbon()
    await mayas.replica.editExpense(id, input(15000))
    await theos.replica.removeExpense(id)
    const [mine] = await settle(mayas, theos)
    const me = mine as Phone
    const keep = decision(me, id).versions.find((v) => v.name === 'Maya')
    if (keep === undefined) throw new Error('no side')
    await me.replica.resolveExpense(keep.choose)
    const view = me.replica.getSnapshot()
    expect(conflictScreen(view, me.replica.member, expenseIn(view, id), TODAY)).toBeNull()
    for (const phone of await everyone([me, mayas, theos])) {
      expect(expenseIn(phone.replica.getSnapshot(), id)).toMatchObject({ status: 'live', contested: [], money: { amountMinor: 15000 } })
    }
  })

  it('names the version that was kept, on every phone, of three, and after a later edit', async () => {
    const { id, ines, input, mayas, theos, settle, mine } = await lisbon()
    const ineses = await otherPhone(mine, ines, 13)
    await mayas.replica.editExpense(id, input(15000))
    await theos.replica.removeExpense(id)
    await ineses.replica.editExpense(id, input(9000))
    const [me, ...others] = await settle(mayas, theos, ineses)
    const shown = decision(me as Phone, id).versions
    const keep = shown.find((v) => v.name === 'Theo')
    if (keep === undefined) throw new Error('no side')
    expect(keptOf(expenseIn((me as Phone).replica.getSnapshot(), id), shown), 'nothing is decided yet').toBeNull()
    await (me as Phone).replica.resolveExpense(keep.choose)
    const phones = await everyone([me as Phone, ...others])
    for (const phone of phones) expect(keptOf(expenseIn(phone.replica.getSnapshot(), id), shown)).toBe(keep.event)
    const [first] = phones
    await first?.replica.restoreExpense(id, input(7000))
    expect(keptOf(expenseIn((first as Phone).replica.getSnapshot(), id), shown)).toBe(keep.event)
    expect(keptOf(expenseIn((first as Phone).replica.getSnapshot(), id), []), 'a version that was not on screen').toBeNull()
  })
})

describe('the merge receipt (08-merged-no-clash)', () => {
  it('an amount and a description changed unseen: both kept, the state both saw, and now', async () => {
    const { id, input, mayas, theos, settle } = await lisbon()
    await mayas.replica.editExpense(id, input(15000))
    await theos.replica.editExpense(id, input(12000, { description: 'Ferry to Belém' }))
    const [mine] = await settle(mayas, theos)
    const me = mine as Phone
    const view = me.replica.getSnapshot()
    const e = expenseIn(view, id)
    expect(e.contested).toEqual([])
    expect(mergeOf(e)).not.toBeNull()
    const s = mergeScreen(view, me.replica.member, e, TODAY)
    if (s === null) throw new Error('no merge')

    expect(s.title).toBe('Two edits to Ferry to Belém, both kept')
    expect(['Maya and Theo', 'Theo and Maya'].map((who) => `${who} both edited it while offline, but they changed different things, so nothing needed choosing.`)).toContain(s.body)
    expect(s.before && { value: text(s.before.value), tail: s.before.tail, split: s.before.split }).toEqual({ value: 'Boat ticket · 120.00', tail: '· paid by Maya', split: 'Split between Maya, Inés and you' })
    const byName = Object.fromEntries(s.versions.map((v) => [v.name, v]))
    expect(byName.Maya?.changes.map(text)).toEqual(['120.00 → 150.00'])
    expect(byName.Theo?.changes.map(text)).toEqual(['Boat ticket → Ferry to Belém'])
    expect(s.versions.map((v) => v.did)).toEqual(['changed it', 'changed it'])
    expect({ title: s.now.title, amount: s.now.amount, share: text(s.now.share) }).toEqual({ title: 'Ferry to Belém', amount: '150.00', share: 'Your share is 50.00' })
    expect(s.note).toBe('Nothing to do. Anyone in the group can still edit it.')
  })

  it('is not a merge: edits one after another, the same thing changed, or a contest', async () => {
    const after = await lisbon()
    await after.mayas.replica.editExpense(after.id, after.input(15000))
    const [seen, mayas] = await meet(after.mine, after.mayas)
    await mayas.replica.editExpense(after.id, after.input(15000, { description: 'Ferry' }))
    const [mine] = await meet(seen, mayas)
    expect(mergeOf(expenseIn(mine.replica.getSnapshot(), after.id))).toBeNull()

    const agree = await lisbon()
    await agree.mayas.replica.editExpense(agree.id, agree.input(15000))
    await agree.theos.replica.editExpense(agree.id, agree.input(15000))
    const [agreed] = await agree.settle(agree.mayas, agree.theos)
    expect(mergeOf(expenseIn((agreed as Phone).replica.getSnapshot(), agree.id))).toBeNull()

    const clash = await lisbon()
    await clash.mayas.replica.editExpense(clash.id, clash.input(15000))
    await clash.theos.replica.editExpense(clash.id, clash.input(18000))
    const [clashed] = await clash.settle(clash.mayas, clash.theos)
    const e = expenseIn((clashed as Phone).replica.getSnapshot(), clash.id)
    expect(e.contested).toEqual(['money'])
    expect(mergeOf(e)).toBeNull()
  })

  it('is not a merge once a resolution decided between the edits, even ones that changed different things', async () => {
    const { id, ines, input, mayas, theos, settle, mine } = await lisbon()
    const ineses = await otherPhone(mine, ines, 13)
    await mayas.replica.editExpense(id, input(15000))
    await theos.replica.editExpense(id, input(18000))
    await ineses.replica.editExpense(id, input(12000, { description: 'Ferry' }))
    const [me] = await settle(mayas, theos, ineses)
    const phone = me as Phone
    // Inés's description beside Maya's amount is no merge while the amount is contested.
    expect(mergeOf(expenseIn(phone.replica.getSnapshot(), id))).toBeNull()
    const side = decision(phone, id).versions.find((v) => v.name === 'Maya')
    if (side === undefined) throw new Error('no side')
    await phone.replica.resolveExpense(side.choose)
    const e = expenseIn(phone.replica.getSnapshot(), id)
    expect(e.contested).toEqual([])
    expect(mergeOf(e)).toBeNull()
  })

  it('has no "before" when the two edits were made on different pasts', async () => {
    const { id, ines, input, mayas, theos, mine } = await lisbon()
    const ineses = await otherPhone(mine, ines, 13)
    await ineses.replica.editExpense(id, input(12000, { date: '2026-03-06' }))
    const [, theosSeen] = await meet(ineses, theos)
    await theosSeen.replica.editExpense(id, input(12000, { description: 'Ferry', date: '2026-03-06' }))
    await mayas.replica.editExpense(id, input(15000))
    const [me] = await everyone([mine, ineses, theosSeen, mayas])
    const phone = me as Phone
    const view = phone.replica.getSnapshot()
    const s = mergeScreen(view, phone.replica.member, expenseIn(view, id), TODAY)
    expect(s?.versions.map((v) => v.name).sort()).toEqual(['Maya', 'Theo'])
    expect(s?.before).toBeNull()
  })
})
