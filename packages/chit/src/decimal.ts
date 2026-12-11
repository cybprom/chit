// Decimal text and exact ratios: a rate typed or fetched ("1.0654", "1.2e-7") and a rate
// shown. BigInt only, never a float (ARCHITECTURE I7, ADR-0006).
import { isRatio, MoneyError, type Ratio } from './money.ts'

const ZERO = BigInt(0)
const ONE = BigInt(1)
const TWO = BigInt(2)
const TEN = BigInt(10)
const SAFE = BigInt(Number.MAX_SAFE_INTEGER)
const bigQuotient = (x: bigint, by: bigint): bigint => (x - (x % by)) / by
const gcd = (a: bigint, b: bigint): bigint => (b === ZERO ? a : gcd(b, a % b))
const powerOfTen = (exponent: number): bigint => {
  let out = ONE
  for (let i = 0; i < exponent; i += 1) out *= TEN
  return out
}

const DECIMAL = /^(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/i

// A positive decimal, as typed or as a feed writes it ("1.0654", "1,650", "1.2e-7"), as an
// exact ratio in lowest terms. Commas are dropped. Undefined for anything else.
export function ratioOf(text: string): Ratio | undefined {
  const m = DECIMAL.exec(text.trim().replace(/,/g, ''))
  if (m === null) return undefined
  const whole = m[1] ?? ''
  const fraction = m[2] ?? ''
  if (whole === '' && fraction === '') return undefined
  const exponent = Number(m[3] ?? '0') - fraction.length
  let n = BigInt(`${whole}${fraction}` || '0')
  let d = ONE
  if (exponent >= 0) n *= powerOfTen(exponent)
  else d = powerOfTen(-exponent)
  if (n === ZERO) return undefined
  const g = gcd(n, d)
  n = bigQuotient(n, g)
  d = bigQuotient(d, g)
  return n > SAFE || d > SAFE ? undefined : { numerator: Number(n), denominator: Number(d) }
}

// A ratio as a decimal to `significant` digits, ties to even, trailing zeros dropped. Digits
// before the point are never rounded away.
export function decimalOf(rate: Ratio, significant = 6): string {
  if (!isRatio(rate) || !Number.isSafeInteger(significant) || significant < 1) throw new MoneyError('rate')
  const n = BigInt(rate.numerator)
  const d = BigInt(rate.denominator)
  const whole = bigQuotient(n, d)
  // Leading zeros after the point do not count as significant.
  let lead = 0
  if (whole === ZERO) {
    let r = n * TEN
    while (r < d) {
      r *= TEN
      lead += 1
    }
  }
  const kept = significant - (whole === ZERO ? 0 : whole.toString().length)
  const places = (kept > 0 ? kept : 0) + lead
  const scaled = n * powerOfTen(places)
  const q = bigQuotient(scaled, d)
  const r = scaled % d
  const out = TWO * r > d || (TWO * r === d && q % TWO === ONE) ? q + ONE : q
  const digits = out.toString().padStart(places + 1, '0')
  const int = digits.slice(0, digits.length - places)
  const frac = digits.slice(digits.length - places).replace(/0+$/, '')
  return frac === '' ? int : `${int}.${frac}`
}
