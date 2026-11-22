// Screen 01 as data: the amount as typed, and the per-head line. Money stays integer minor
// units; the typed text is joined as digits, never parsed as a float (I7).
import { type MemberId, splitEqually } from 'chit-ledger'
import { amount } from '../format.ts'

export type Key = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'del'

// Seven whole digits keeps any minor amount far inside Number.MAX_SAFE_INTEGER.
const WHOLE_DIGITS = 7

export function press(entry: string, key: Key, digits: number): string {
  if (key === 'del') return entry.slice(0, -1)
  const [whole = '', fraction] = entry.split('.')
  if (key === '.') {
    if (digits === 0 || fraction !== undefined) return entry
    return `${whole === '' ? '0' : whole}.`
  }
  if (fraction !== undefined) return fraction.length < digits ? entry + key : entry
  if (whole === '0') return key
  return whole.length < WHOLE_DIGITS ? entry + key : entry
}

export function minorOf(entry: string, digits: number): number {
  const [whole = '', fraction = ''] = entry.split('.')
  return Number(`${whole}${fraction.padEnd(digits, '0')}`)
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const count = (n: number): string => NUMBER_WORDS[n] ?? String(n)

type Person = { readonly id: MemberId; readonly name: string }

// The largest share, which the rotation never changes (ADR-0016: largest remainder).
// Copy decided 2026-11-22.
export function perHead(amountMinor: number, among: readonly Person[], me: MemberId, digits: number): string | null {
  const [only] = among
  if (only === undefined) return null
  if (among.length === 1) return `${amount(amountMinor, digits)}, just ${only.id === me ? 'you' : only.name}`
  const share = amountMinor < 1 ? 0 : Math.max(...splitEqually(amountMinor, among.map((p) => p.id)).shares.map((s) => s.amountMinor))
  const who = among.some((p) => p.id === me) ? `${count(among.length)} of you` : `${count(among.length)} people`
  return `${amount(share, digits)} each, ${who}`
}
