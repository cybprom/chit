// ISO 4217 minor-unit exponents: every code in SIX List One of 2026-09-17 that has
// minor units (ADR-0006). Writers and screens read it;
// the fold does not, because a frozen rate is already in minor units.
import { compareText } from './clock.ts'
import { decimalOf } from './decimal.ts'
import { majorRate, type Rate } from './money.ts'

const BY_EXPONENT: readonly (readonly [number, string])[] = [
  [0, 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'],
  [
    2,
    'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD ' +
      'CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP ' +
      'GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD ' +
      'KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN ' +
      'NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK ' +
      'SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN ' +
      'UYU UZS VED VES WST XAD XCD XCG YER ZAR ZMW ZWG',
  ],
  [3, 'BHD IQD JOD KWD LYD OMR TND'],
  [4, 'CLF UYW'],
]

const EXPONENTS = new Map<string, number>(BY_EXPONENT.flatMap(([exponent, codes]) => codes.split(' ').map((code): [string, number] => [code, exponent])))

export const CURRENCIES: readonly string[] = [...EXPONENTS.keys()].sort(compareText)

export const exponentOf = (code: string): number | undefined => EXPONENTS.get(code)

// A stored rate (minor units, ADR-0006) as the rate a person reads, "1 CHF = 1.0654 EUR",
// through the table: for a secondary line, and for pre-filling an edit. Undefined for a code
// outside the table.
export function rateText(rate: Rate, from: string): { readonly from: string; readonly to: string; readonly value: string } | undefined {
  const a = exponentOf(from)
  const b = exponentOf(rate.to)
  if (a === undefined || b === undefined) return undefined
  return { from, to: rate.to, value: decimalOf(majorRate(rate, a, b)) }
}
