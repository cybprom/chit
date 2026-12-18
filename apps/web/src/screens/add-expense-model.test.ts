import { type Money, sameContent, splitByBasisPoints, splitEqually, splitExactly } from 'chit-ledger'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { Segment } from '../ui/Words.tsx'
import {
  basisPointsOf,
  blanksOf,
  draftsOf,
  currencyChoices,
  inputOf,
  reDigit,
  EVERYONE,
  eachLine,
  entryText,
  fillBlanks,
  type Key,
  minorOf,
  payerGap,
  payersOf,
  percentOf,
  percentText,
  perHead,
  press,
  splitGap,
  splitInput,
  splitWords,
  suggestedOf,
  typed,
  typedPercent,
} from './add-expense-model.ts'

const keys = (text: string, digits = 2): string => [...text].reduce((entry, key) => press(entry, (key === '<' ? 'del' : key) as Key, digits), '')
const text = (parts: readonly Segment[] | null): string | null => (parts === null ? null : parts.map((p) => (typeof p === 'string' ? p : p.figure)).join(''))

describe('press: the keypad writes an amount as typed', () => {
  it('types digits and one decimal mark', () => {
    expect(keys('42.5')).toBe('42.5')
    expect(keys('4.2.5')).toBe('4.25')
  })

  it('stops at the currency’s minor digits', () => {
    expect(keys('1.234')).toBe('1.23')
    expect(keys('12.5', 0)).toBe('125')
  })

  it('a leading mark becomes 0., and a leading zero gives way to a digit', () => {
    expect(keys('.5')).toBe('0.5')
    expect(keys('007')).toBe('7')
    expect(keys('0.07')).toBe('0.07')
  })

  it('deletes from the end, and deleting nothing is nothing', () => {
    expect(keys('42.5<<')).toBe('42')
    expect(keys('<<')).toBe('')
  })

  it('caps the whole part at seven digits, far inside a safe integer', () => {
    expect(keys('123456789')).toBe('1234567')
  })
})

describe('typed: a text field keeps only what the keypad could type', () => {
  it('drops letters and signs, reads a comma as the mark', () => {
    expect(typed('-12,5x0', 2)).toBe('12.50')
    expect(typed('1.2.3.4', 2)).toBe('1.23')
  })

  it('percentages: two decimals, three whole digits', () => {
    expect(typedPercent('12.345')).toBe('12.34')
    expect(typedPercent('1000')).toBe('100')
    expect(percentOf('12.5')).toBe(1250)
    expect(percentOf('100')).toBe(10000)
    expect(percentText(1250)).toBe('12.5')
    expect(percentText(2000)).toBe('20')
    expect(percentText(1234)).toBe('12.34')
  })
})

describe('minorOf: typed text to integer minor units, with no float arithmetic (I7)', () => {
  it('pads the minor digits, and nothing is zero', () => {
    expect(minorOf('42.5', 2)).toBe(4250)
    expect(minorOf('0.29', 2)).toBe(29)
    expect(minorOf('125', 0)).toBe(125)
    expect(minorOf('', 2)).toBe(0)
  })

  it('groups thousands as it shows them (DESIGN §3 Long content)', () => {
    expect(entryText('1234567.8')).toBe('1,234,567.8')
    expect(entryText('999.')).toBe('999.')
    expect(entryText('')).toBe('')
  })
})

const YOU = { id: 'a-you', name: 'Ade K.' }
const THEO = { id: 'b-theo', name: 'Theo B.' }
const PRIYA = { id: 'c-priya', name: 'Priya S.' }
const INES = { id: 'd-ines', name: 'Inés R.' }
const MAYA = { id: 'e-maya', name: 'Maya O.' }
const JONAS = { id: 'f-jonas', name: 'Jonas K.' }
const SAM = { id: 'g-sam', name: 'Sam W.' }
const NKEM = { id: 'h-nkem', name: 'Nkem A.' }
const HANNA = { id: 'i-hanna', name: 'Hanna L.' }
const NINE = [YOU, THEO, PRIYA, INES, MAYA, JONAS, SAM, NKEM, HANNA]
const ids = NINE.map((p) => p.id)

// Assertion 22 is checked against the core's own split (DESIGN §5): every member whose share
// carries a leftover unit is named, and nobody else.
describe('perHead: names everyone who gets a leftover cent (assertion 22)', () => {
  it('says the frame’s sentence for 42.50 nine ways, wherever the rotation puts the cents', () => {
    const shares = splitEqually(4250, ids, 4).shares
    expect(text(perHead(shares, NINE, YOU.id, 2))).toBe('4.72 each. The extra 0.02 will be added to Maya’s and Jonas’s shares, one cent each.')
  })

  it('names exactly the members the core rounded up, for every rotation and amount', () => {
    for (let rotation = 0; rotation < 9; rotation += 1) {
      for (const amountMinor of [4250, 4251, 4257, 100, 8, 1]) {
        const shares = splitEqually(amountMinor, ids, rotation).shares
        const base = Math.min(...shares.map((s) => s.amountMinor))
        const up = NINE.filter((p) => (shares.find((s) => s.member === p.id)?.amountMinor ?? 0) > base)
        const line = text(perHead(shares, NINE, YOU.id, 2)) ?? ''
        for (const p of NINE) {
          const named = p.id === YOU.id ? /\byours?\b/.test(line) : line.includes(`${p.name.split(' ')[0]}’s`)
          expect(named, `${amountMinor} at ${rotation}: ${p.name} in "${line}"`).toBe(up.includes(p))
        }
      }
    }
  })

  // Hand-made shares: 2.50 each, one cent more for `up`.
  const sharesWith = (people: readonly { id: string }[], up: readonly { id: string }[]) => people.map((p) => ({ member: p.id, amountMinor: up.some((u) => u.id === p.id) ? 251 : 250 }))
  const six = [YOU, THEO, PRIYA, INES, MAYA, JONAS]
  const line = (up: readonly { id: string }[]) => text(perHead(sharesWith(six, up), six, YOU.id, 2))

  it.each([
    [[THEO], '2.50 each. The extra 0.01 will be added to Theo’s share.'],
    [[YOU], '2.50 each. The extra 0.01 will be added to your share.'],
    [[THEO, PRIYA], '2.50 each. The extra 0.02 will be added to Theo’s and Priya’s shares, one cent each.'],
    [[YOU, THEO], '2.50 each. The extra 0.02 will be added to Theo’s and your shares, one cent each.'],
    [[THEO, PRIYA, INES, MAYA], '2.50 each. The extra 0.04 will be added to Theo’s, Priya’s, Inés’s and Maya’s shares, one cent each.'],
    [[YOU, THEO, PRIYA, INES], '2.50 each. The extra 0.04 will be added to Theo’s, Priya’s, Inés’s and your shares, one cent each.'],
  ])('names who gets a cent, my share always last (owner, 2026-12-05): %#', (up, expected) => {
    expect(line(up)).toBe(expected)
  })

  it('says each share alone when nothing is left over', () => {
    expect(text(perHead(splitEqually(900, [YOU.id, THEO.id, PRIYA.id]).shares, [YOU, THEO, PRIYA], YOU.id, 2))).toBe('3.00 each.')
  })

  it('a currency with no cents drops "one cent each"', () => {
    const shares = splitEqually(11, [YOU.id, THEO.id, PRIYA.id], 1).shares
    expect(text(perHead(shares, [YOU, THEO, PRIYA], YOU.id, 0))).toMatch(/^3 each\. The extra 2 will be added to \S+ and \S+ shares\.$/)
  })

  it('names the one person who has it all', () => {
    expect(text(perHead([{ member: MAYA.id, amountMinor: 4250 }], NINE, YOU.id, 2))).toBe('42.50, just Maya.')
    expect(text(perHead([{ member: YOU.id, amountMinor: 4250 }], NINE, YOU.id, 2))).toBe('42.50, just you.')
  })

  it('falls back to full names when two share a first name', () => {
    const maya2 = { id: 'j-maya', name: 'Maya K.' }
    const shares = splitEqually(2, [MAYA.id, maya2.id, YOU.id], 1).shares
    expect(text(perHead(shares, [YOU, MAYA, maya2], YOU.id, 2))).toContain('Maya O.’s and Maya K.’s')
  })

  it('is nothing when nobody shares it', () => {
    expect(perHead([], NINE, YOU.id, 2)).toBeNull()
  })
})

describe('eachLine: the split sheet’s total (06-add-expense-split-equally)', () => {
  it('names who pays the extra cent and what they pay', () => {
    const eight = ids.filter((id) => id !== HANNA.id)
    const shares = splitEqually(4250, eight, 4).shares
    expect(text(eachLine(shares, NINE, YOU.id, 2))).toBe('5.31 each; Maya and Jonas 5.32')
    expect(text(eachLine(splitEqually(800, eight).shares, NINE, YOU.id, 2))).toBe('1.00 each')
  })
})

describe('split drafts', () => {
  it('equal: everyone but those left out', () => {
    expect(splitInput({ ...EVERYONE, left: [HANNA.id] }, ids, 2)).toEqual({ kind: 'equal', members: ids.filter((id) => id !== HANNA.id) })
  })

  it('by amount: the typed shares, blanks left out, and what is still to assign', () => {
    const draft = { ...EVERYONE, mode: 'exact' as const, amounts: { [YOU.id]: '12', [THEO.id]: '8.00', [PRIYA.id]: '' } }
    const split = splitInput(draft, ids, 2)
    expect(split).toEqual({ kind: 'exact', shares: [{ member: YOU.id, amountMinor: 1200 }, { member: THEO.id, amountMinor: 800 }] })
    expect(splitGap(split, 4250)).toBe(2250)
    expect(splitGap(split, 1500)).toBe(-500)
    expect(splitWords(split, 9, 2250, 2)).toBe('By amount, 22.50 to go')
    expect(splitWords(split, 9, -500, 2)).toBe('By amount, 5.00 over')
    expect(splitWords(split, 9, 0, 2)).toBe('By amount')
  })

  it('by amount: the blanks split what is left between them (06-add-expense-exact-left-to-assign)', () => {
    const draft = { ...EVERYONE, mode: 'exact' as const, amounts: { [YOU.id]: '12', [THEO.id]: '8', [PRIYA.id]: '8', [INES.id]: '5', [MAYA.id]: '5' } }
    expect(blanksOf(draft, ids, 2)).toEqual([JONAS.id, SAM.id, NKEM.id, HANNA.id])
    const filled = fillBlanks(draft, ids, 4250, 2)
    expect(splitGap(splitInput(filled, ids, 2), 4250)).toBe(0)
    expect([JONAS, SAM, NKEM, HANNA].map((p) => filled.amounts[p.id])).toEqual(['1.13', '1.13', '1.12', '1.12'])
    expect(fillBlanks(draft, ids, 3000, 2)).toBe(draft)
  })

  // DESIGN §10.47: an empty field's placeholder is what "Split the X between the N left blank" would put there.
  it('by amount: each blank suggests what the button would fill, cents included', () => {
    const draft = { ...EVERYONE, mode: 'exact' as const, amounts: { [YOU.id]: '12', [THEO.id]: '8', [PRIYA.id]: '8', [INES.id]: '5', [MAYA.id]: '5' } }
    expect(suggestedOf(draft, ids, 4250, 2)).toEqual({ [JONAS.id]: '1.13', [SAM.id]: '1.13', [NKEM.id]: '1.12', [HANNA.id]: '1.12' })
    // Nothing typed: the equal split, its leftover cents one each.
    const none = { ...EVERYONE, mode: 'exact' as const }
    const equal = suggestedOf(none, ids, 1000, 2)
    expect(Object.keys(equal)).toEqual(ids)
    expect(Object.values(equal).filter((v) => v === '1.12')).toHaveLength(1)
    expect(Object.values(equal).filter((v) => v === '1.11')).toHaveLength(8)
    // No amount, all assigned, or over: no suggestion, so the field keeps its 0.00.
    expect(suggestedOf(none, ids, 0, 2)).toEqual({})
    expect(suggestedOf(draft, ids, 3800, 2)).toEqual({})
    expect(suggestedOf(draft, ids, 3000, 2)).toEqual({})
    // A currency with no minor unit.
    expect(suggestedOf({ ...none, amounts: { [YOU.id]: '1' } }, ids.slice(0, 3), 1000, 0)).toEqual({ [THEO.id]: '500', [PRIYA.id]: '499' })
  })

  it('by amount: the suggestions are always the button’s fill, blank by blank', () => {
    const three = ids.slice(0, 4)
    const typedAmount = fc.oneof(fc.constant(''), fc.constant('0'), fc.integer({ min: 0, max: 99_999 }).map((n) => (n / 100).toFixed(2)))
    fc.assert(
      fc.property(fc.array(typedAmount, { minLength: 4, maxLength: 4 }), fc.integer({ min: 0, max: 1_000_000 }), (typedAmounts, amountMinor) => {
        const draft = { ...EVERYONE, mode: 'exact' as const, amounts: Object.fromEntries(three.map((id, i) => [id, typedAmounts[i] ?? ''])) }
        const filled = fillBlanks(draft, three, amountMinor, 2)
        const expected = Object.fromEntries(blanksOf(draft, three, 2).flatMap((id) => (filled === draft ? [] : [[id, filled.amounts[id]]])))
        expect(suggestedOf(draft, three, amountMinor, 2)).toEqual(expected)
      }),
    )
  })

  it('by percentage: each blank suggests its share of what is left of 100%, leftover hundredths one each', () => {
    const three = ids.slice(0, 3)
    const none = { ...EVERYONE, mode: 'percent' as const }
    const even = suggestedOf(none, three, 4250, 2)
    expect(Object.values(even).sort()).toEqual(['33.33', '33.33', '33.34'])
    expect(Object.values(even).reduce((sum, v) => sum + percentOf(v), 0)).toBe(10000)
    expect(suggestedOf({ ...none, percents: { [YOU.id]: '50' } }, three, 4250, 2)).toEqual({ [THEO.id]: '25', [PRIYA.id]: '25' })
    expect(suggestedOf({ ...none, percents: { [YOU.id]: '100' } }, three, 4250, 2)).toEqual({})
    expect(suggestedOf(none, three, 0, 2)).toEqual({})
    // Equally takes no hints.
    expect(suggestedOf(EVERYONE, three, 4250, 2)).toEqual({})
  })

  it('by percentage: basis points that must come to 100%, shares from the core', () => {
    const draft = { ...EVERYONE, mode: 'percent' as const, percents: { [YOU.id]: '20', ...Object.fromEntries(ids.slice(1).map((id) => [id, '10'])) } }
    const split = splitInput(draft, ids, 2)
    expect(splitGap(split, 4250)).toBe(0)
    expect(split.kind === 'percent' && splitByBasisPoints(4250, split.parts).shares.find((s) => s.member === YOU.id)?.amountMinor).toBe(850)
    expect(splitGap(splitInput({ ...draft, percents: { [YOU.id]: '80' } }, ids, 2), 4250)).toBe(2000)
    expect(splitWords(split, 9, 0, 2)).toBe('By percentage')
  })

  it('the Split row counts who shares (06-add-expense-empty, -pick-who-shared)', () => {
    expect(splitWords({ kind: 'equal', members: ids }, 9, 0, 2)).toBe('Equally, all nine')
    expect(splitWords({ kind: 'equal', members: ids.slice(1) }, 9, 0, 2)).toBe('Equally, 8 of 9')
    expect(splitWords({ kind: 'equal', members: [YOU.id, THEO.id] }, 2, 0, 2)).toBe('Equally, both')
    expect(splitWords({ kind: 'equal', members: [] }, 9, 0, 2)).toBeNull()
  })
})

describe('payer drafts', () => {
  it('one payer pays it all; several pay what each typed, in member order', () => {
    expect(payersOf({ member: THEO.id }, 4250, ids, 2)).toEqual([{ member: THEO.id, amountMinor: 4250 }])
    const several = payersOf({ amounts: { [THEO.id]: '12.50', [YOU.id]: '30' } }, 4250, ids, 2)
    expect(several).toEqual([
      { member: YOU.id, amountMinor: 3000 },
      { member: THEO.id, amountMinor: 1250 },
    ])
    expect(payerGap(several, 4250)).toBe(0)
    expect(payerGap(several, 5000)).toBe(750)
  })
})

describe('a stored expense back into the form (07-expense-3-edit)', () => {
  const ids = ['a', 'b', 'c', 'd']
  const money = (amountMinor: number, split: Money['split'], payers: Money['payers'] = [{ member: 'a', amountMinor }]): Money => ({ amountMinor, currency: 'EUR', payers, split })

  it('opens an equal split with whoever was left out unticked', () => {
    const drafts = draftsOf(money(4250, splitEqually(4250, ['a', 'c', 'd'])), ids, 2)
    expect(drafts).toEqual({ entry: '42.50', payers: { member: 'a' }, split: { ...EVERYONE, left: ['b'] } })
    expect(minorOf(drafts.entry, 2)).toBe(4250)
  })

  it('opens a large amount ungrouped, as the keypad types it', () => {
    expect(draftsOf(money(128450, splitEqually(128450, ids)), ids, 2).entry).toBe('1284.50')
  })

  it('opens exact shares and several payers as the amounts they were', () => {
    const drafts = draftsOf(money(1000, splitExactly(1000, [{ member: 'a', amountMinor: 250 }, { member: 'b', amountMinor: 750 }]), [{ member: 'a', amountMinor: 400 }, { member: 'c', amountMinor: 600 }]), ids, 2)
    expect(drafts.payers).toEqual({ amounts: { a: '4.00', c: '6.00' } })
    expect(drafts.split).toMatchObject({ mode: 'exact', amounts: { a: '2.50', b: '7.50' } })
    expect(payersOf(drafts.payers, 1000, ids, 2)).toEqual([{ member: 'a', amountMinor: 400 }, { member: 'c', amountMinor: 600 }])
  })

  // Percentages are not stored; what the shares say must split back to the same shares.
  it('reads percentages back from shares that split back to the same shares', () => {
    const parts = [
      { member: 'a', basisPoints: 3333 },
      { member: 'b', basisPoints: 3333 },
      { member: 'c', basisPoints: 3334 },
    ]
    let checked = 0
    for (let amountMinor = 1; amountMinor <= 600; amountMinor += 1) {
      for (let rotation = 0; rotation < 3; rotation += 1) {
        const { shares } = splitByBasisPoints(amountMinor, parts, rotation)
        const bp = basisPointsOf(shares, amountMinor)
        expect(bp.reduce((sum, n) => sum + n, 0)).toBe(10_000)
        const back = shares.map((s, i) => ({ member: s.member, basisPoints: bp[i] ?? 0 }))
        expect([0, 1, 2].some((r) => sameContent(splitByBasisPoints(amountMinor, back, r).shares, shares))).toBe(true)
        checked += 1
      }
    }
    expect(checked).toBe(1800)
  })

  it('puts an expense back with the values it had', () => {
    const values = { money: money(4250, splitEqually(4250, ['a', 'b', 'c'])), words: { description: 'Fondue night', date: '2026-01-14', note: 'cash' } }
    expect(inputOf(values, ids, 2, 'EUR')).toEqual({
      amountMinor: 4250,
      payers: [{ member: 'a', amountMinor: 4250 }],
      split: { kind: 'equal', members: ['a', 'b', 'c'] },
      description: 'Fondue night',
      date: '2026-01-14',
      note: 'cash',
    })
  })
})

describe('another currency on the form (06-add-expense-other-currency, -sheet-currency)', () => {
  it('keeps a typed amount to the new currency’s minor digits', () => {
    expect(reDigit('45.02', 0)).toBe('45')
    expect(reDigit('45.', 0)).toBe('45')
    expect(reDigit('45.02', 3)).toBe('45.02')
    expect(reDigit('45.026', 2)).toBe('45.02')
    expect(reDigit('', 2)).toBe('')
  })

  it('suggests the group’s currency, then those used in this group, newest first; the rest by code', () => {
    const names = [
      { code: 'AUD', name: 'Australian dollar' },
      { code: 'CHF', name: 'Swiss franc' },
      { code: 'EUR', name: 'Euro' },
      { code: 'NGN', name: 'Nigerian naira' },
    ]
    const used = [
      { currency: 'CHF', added: 3 },
      { currency: 'NGN', added: 9 },
      { currency: 'EUR', added: 10 },
      { currency: 'CHF', added: 1 },
    ]
    expect(currencyChoices('EUR', used, names)).toEqual({
      suggested: [
        { code: 'EUR', name: 'Euro', line: 'This group’s currency' },
        { code: 'NGN', name: 'Nigerian naira', line: 'Used in this group' },
        { code: 'CHF', name: 'Swiss franc', line: 'Used in this group' },
      ],
      rest: [{ code: 'AUD', name: 'Australian dollar' }],
    })
  })

  it('puts back another currency with its own rate, exactly; refuses one whose rate is to a currency the group no longer uses', () => {
    const chf: Money = { amountMinor: 4502, currency: 'CHF', payers: [{ member: 'a', amountMinor: 4502 }], split: splitEqually(4502, ['a', 'b', 'c']), rate: { to: 'EUR', numerator: 5327, denominator: 5000 } }
    const words = { description: 'Lift lockers', date: '2026-01-14' }
    const ids = ['a', 'b', 'c']
    expect(inputOf({ money: chf, words }, ids, 2, 'EUR')).toMatchObject({ amountMinor: 4502, currency: 'CHF', rate: { numerator: 5327, denominator: 5000 } })
    expect(inputOf({ money: chf, words }, ids, 2, 'GBP')).toBeUndefined()
  })
})
