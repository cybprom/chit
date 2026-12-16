// Display formatting. Money stays integer minor units until it becomes a string.

export type Currency = { readonly glyph: string; readonly digits: number }

export function currencyOf(code: string): Currency {
  try {
    const format = new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
    const glyph = format.formatToParts(0).find((part) => part.type === 'currency')?.value ?? code
    return { glyph, digits: format.resolvedOptions().maximumFractionDigits ?? 2 }
  } catch {
    return { glyph: code, digits: 2 }
  }
}

// Thousands grouped with a comma (DESIGN §3 Long content); no sign, as direction is a word
// (assertion 08). The decimal mark by locale is still open (DESIGN §10.27).
export function amount(minor: number, digits: number): string {
  const text = String(Math.abs(minor)).padStart(digits + 1, '0')
  const whole = digits === 0 ? text : text.slice(0, -digits)
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',')
  return digits === 0 ? grouped : `${grouped}.${text.slice(-digits)}`
}

// An amount as a screen reader says it: "6.50 pounds". Other pounds and every dollar keep
// their country, as several share the word.
export function spokenAmount(figure: string, code: string): string {
  try {
    const parts = new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'name' }).formatToParts(0)
    const name = parts.find((part) => part.type === 'currency')?.value ?? code
    return `${figure} ${name === 'British pounds' ? 'pounds' : name}`
  } catch {
    return `${figure} ${code}`
  }
}

const words = (name: string): string[] => name.trim().split(/\s+/).filter(Boolean)

export function initials(name: string): string {
  const [first = '', second] = words(name)
  return (second === undefined ? first.slice(0, 2) : `${first.slice(0, 1)}${second.slice(0, 1)}`).toUpperCase()
}

// The one letter in an initials circle (DESIGN §1 Person colours).
export function initial(name: string): string {
  return (Array.from(name.trim())[0] ?? '').toUpperCase()
}

export function firstName(name: string): string {
  return words(name)[0] ?? ''
}

export type CurrencyChoice = { readonly code: string; readonly glyph: string; readonly name: string }

// Every ISO currency the runtime knows, by code. English names, as all copy is English.
export function currencies(): readonly CurrencyChoice[] {
  const names = new Intl.DisplayNames('en', { type: 'currency' })
  return [...Intl.supportedValuesOf('currency')].sort().map((code) => ({ code, glyph: currencyOf(code).glyph, name: names.of(code) ?? code }))
}
