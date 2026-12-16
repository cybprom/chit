import { describe, expect, it } from 'vitest'
import { amount, currencies, currencyOf, firstName, initial, initials, spokenAmount } from './format.ts'

describe('amount', () => {
  it('prints minor units with the currency’s digits and no sign (assertion 08)', () => {
    expect(amount(12840, 2)).toBe('128.40')
    expect(amount(-1800, 2)).toBe('18.00')
    expect(amount(5, 2)).toBe('0.05')
    expect(amount(0, 2)).toBe('0.00')
    expect(amount(99999, 2)).toBe('999.99')
  })

  it('groups thousands with a comma above 999.99 (DESIGN §3 Long content)', () => {
    expect(amount(128450, 2)).toBe('1,284.50')
    expect(amount(12488050, 2)).toBe('124,880.50')
    expect(amount(-100000000, 2)).toBe('1,000,000.00')
    expect(amount(1500, 0)).toBe('1,500')
    expect(amount(999, 0)).toBe('999')
    expect(amount(1234567, 3)).toBe('1,234.567')
  })
})

describe('currencyOf', () => {
  it('gives the narrow glyph and the minor digits', () => {
    expect(currencyOf('EUR')).toEqual({ glyph: '€', digits: 2 })
    expect(currencyOf('JPY')).toEqual({ glyph: '¥', digits: 0 })
  })

  it('falls back to the code itself for a currency the platform does not know', () => {
    expect(currencyOf('not a code')).toEqual({ glyph: 'not a code', digits: 2 })
  })
})

describe('spokenAmount', () => {
  it('says the figure with its currency in words', () => {
    expect(spokenAmount('6.50', 'GBP')).toBe('6.50 pounds')
    expect(spokenAmount('1,284.50', 'EUR')).toBe('1,284.50 euros')
    expect(spokenAmount('1,500', 'JPY')).toBe('1,500 Japanese yen')
  })

  it('keeps the country where currencies share a word', () => {
    expect(spokenAmount('5.00', 'USD')).toBe('5.00 US dollars')
    expect(spokenAmount('5.00', 'EGP')).toBe('5.00 Egyptian pounds')
  })

  it('falls back to the code for a currency the platform does not know', () => {
    expect(spokenAmount('5.00', 'not a code')).toBe('5.00 not a code')
  })
})

describe('names', () => {
  it('takes initials from the first two words, or the first two letters of one', () => {
    expect(initials('Maya O.')).toBe('MO')
    expect(initials('Inés Rodríguez')).toBe('IR')
    expect(initials('theo')).toBe('TH')
    expect(initials('  ')).toBe('')
  })

  it('takes one initial, the first letter, for an initials circle (DESIGN §1 Person colours)', () => {
    expect(initial('Theo B.')).toBe('T')
    expect(initial('inés')).toBe('I')
    expect(initial('You')).toBe('Y')
    expect(initial('  ')).toBe('')
  })

  it('takes the first word as the name in a command', () => {
    expect(firstName('Theo B.')).toBe('Theo')
    expect(firstName('Nkem')).toBe('Nkem')
  })
})

describe('currencies: the rows of the create-group currency sheet', () => {
  const all = currencies()

  it('lists every currency the runtime knows, by code, each once', () => {
    expect(all.length).toBeGreaterThan(100)
    const codes = all.map((c) => c.code)
    expect(codes).toEqual([...codes].sort())
    expect(new Set(codes).size).toBe(codes.length)
  })

  it('names each with its glyph and its English name', () => {
    expect(all.find((c) => c.code === 'EUR')).toEqual({ code: 'EUR', glyph: '€', name: 'Euro' })
    expect(all.find((c) => c.code === 'CHF')).toMatchObject({ code: 'CHF', glyph: 'CHF' })
  })
})
