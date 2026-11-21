import { describe, expect, it } from 'vitest'
import { amount, currencyOf, firstName, initials } from './format.ts'

describe('amount', () => {
  it('prints minor units with the currency’s digits and no sign (assertion 08)', () => {
    expect(amount(12840, 2)).toBe('128.40')
    expect(amount(-1800, 2)).toBe('18.00')
    expect(amount(5, 2)).toBe('0.05')
    expect(amount(0, 2)).toBe('0.00')
    expect(amount(1500, 0)).toBe('1500')
    expect(amount(1234567, 3)).toBe('1234.567')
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

describe('names', () => {
  it('takes initials from the first two words, or the first two letters of one', () => {
    expect(initials('Maya O.')).toBe('MO')
    expect(initials('Inés Rodríguez')).toBe('IR')
    expect(initials('theo')).toBe('TH')
    expect(initials('  ')).toBe('')
  })

  it('takes the first word as the name in a command', () => {
    expect(firstName('Theo B.')).toBe('Theo')
    expect(firstName('Nkem')).toBe('Nkem')
  })
})
