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

// No grouping separator and no sign: direction is a word (DESIGN §10.20, assertion 08).
export function amount(minor: number, digits: number): string {
  const text = String(Math.abs(minor)).padStart(digits + 1, '0')
  return digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`
}

const words = (name: string): string[] => name.trim().split(/\s+/).filter(Boolean)

export function initials(name: string): string {
  const [first = '', second] = words(name)
  return (second === undefined ? first.slice(0, 2) : `${first.slice(0, 1)}${second.slice(0, 1)}`).toUpperCase()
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
