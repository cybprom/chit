import { describe, expect, it } from 'vitest'
import { CURRENCIES, exponentOf, rateText } from './currency.ts'

describe('the ISO 4217 exponent table', () => {
  it('gives the minor-unit exponent of a currency', () => {
    expect(exponentOf('EUR')).toBe(2)
    expect(exponentOf('USD')).toBe(2)
    expect(exponentOf('GBP')).toBe(2)
    expect(exponentOf('NGN')).toBe(2)
    expect(exponentOf('JPY')).toBe(0)
    expect(exponentOf('KRW')).toBe(0)
    expect(exponentOf('ISK')).toBe(0)
    expect(exponentOf('XOF')).toBe(0)
    expect(exponentOf('KWD')).toBe(3)
    expect(exponentOf('BHD')).toBe(3)
    expect(exponentOf('TND')).toBe(3)
    expect(exponentOf('CLF')).toBe(4)
    expect(exponentOf('UYW')).toBe(4)
    expect(exponentOf('XAD')).toBe(2)
    expect(exponentOf('XCG')).toBe(2)
  })

  // Withdrawn codes are on SIX List Three: BGN 2026-01, ANG 2025-03, ZWL 2024-09, SLL 2023-12.
  it('knows nothing that is not an active currency code with minor units', () => {
    for (const code of ['', 'eur', 'EURO', 'XAU', 'XDR', 'XXX', 'XTS', 'BGN', 'ANG', 'CUC', 'HRK', 'SLL', 'ZWL', 'constructor', 'toString', '__proto__']) expect(exponentOf(code)).toBeUndefined()
  })

  it('lists every code once, in code-unit order, each three capital letters with an exponent from the table', () => {
    expect(CURRENCIES.length).toBe(165)
    expect([...CURRENCIES].sort()).toEqual(CURRENCIES)
    expect(new Set(CURRENCIES).size).toBe(CURRENCIES.length)
    for (const code of CURRENCIES) {
      expect(code).toMatch(/^[A-Z]{3}$/)
      expect([0, 2, 3, 4]).toContain(exponentOf(code))
    }
  })
})

describe('rateText: a stored rate as a person reads it (ADR-0006)', () => {
  it('turns the minor-unit rate back through the table into "1 CHF = 1.0654 EUR"', () => {
    expect(rateText({ to: 'EUR', numerator: 5327, denominator: 5000 }, 'CHF')).toEqual({ from: 'CHF', to: 'EUR', value: '1.0654' })
    // One yen is 0.61 cents: 1 JPY = 0.0061 EUR.
    expect(rateText({ to: 'EUR', numerator: 61, denominator: 100 }, 'JPY')).toEqual({ from: 'JPY', to: 'EUR', value: '0.0061' })
    expect(rateText({ to: 'NGN', numerator: 1650, denominator: 1 }, 'EUR')).toEqual({ from: 'EUR', to: 'NGN', value: '1650' })
  })

  it('is undefined for a code outside the table', () => {
    expect(rateText({ to: 'EUR', numerator: 1, denominator: 1 }, 'XXQ')).toBeUndefined()
    expect(rateText({ to: 'XXQ', numerator: 1, denominator: 1 }, 'EUR')).toBeUndefined()
  })
})
