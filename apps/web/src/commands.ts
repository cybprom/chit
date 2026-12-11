// A form's command: inactive until its input is there, saying what is missing; then the
// command itself (DESIGN §3 States). Confirm style, never a money move (DESIGN §4), so it
// carries no signal. An amount, when the command repeats one, is set as a figure.
import { amount } from './format.ts'

export type FormCommand = { readonly words: string; readonly ready: boolean; readonly amount?: string }

export const continueCommand = (name: string): FormCommand =>
  name.trim() === '' ? { words: 'Type a name to continue', ready: false } : { words: `Continue as ${name.trim()}`, ready: true }

// `people` counts everyone added besides you.
export function createCommand(name: string, people: number): FormCommand {
  const named = name.trim() !== ''
  if (!named && people === 0) return { words: 'Name the group and add someone', ready: false }
  if (!named) return { words: 'Name the group', ready: false }
  if (people === 0) return { words: 'Add at least one person', ready: false }
  return { words: `Create ${name.trim()}`, ready: true }
}

// What is still missing from a split, by amount or by percentage; `text` writes the gap.
export function assignCommand(gap: number, text: (n: number) => string, done: FormCommand): FormCommand {
  if (gap > 0) return { words: `Assign ${text(gap)} more to finish`, ready: false }
  if (gap < 0) return { words: `Take ${text(-gap)} off to finish`, ready: false }
  return done
}

// What is still missing from who paid.
export function paidCommand(gap: number, digits: number, done: FormCommand): FormCommand {
  if (gap > 0) return { words: `Say who paid the other ${amount(gap, digits)}`, ready: false }
  if (gap < 0) return { words: `Payers come to ${amount(-gap, digits)} too much`, ready: false }
  return done
}

// `verb`: Add, or Save when the form edits an expense (07-expense-3-edit).
// `code`: an expense in another currency, named by code on the button ("Add CHF 45.02");
// `noRate`: it has no rate yet, and nothing saves without one (ADR-0006).
export type AddState = {
  readonly amountMinor: number
  readonly sharing: number
  readonly payerGap: number
  readonly splitGap: number
  readonly percent: boolean
  readonly digits: number
  readonly verb?: string
  readonly code?: string
  readonly noRate?: boolean
}

// Add expense (06-add-expense-*): amount first, then who shared, then anything a sheet left
// not adding up; ready, the button repeats the amount ("Add 42.50", assertion 04).
export function addCommand({ amountMinor, sharing, payerGap, splitGap, percent, digits, verb = 'Add', code, noRate = false }: AddState): FormCommand {
  if (amountMinor < 1) return { words: 'Type an amount', ready: false }
  if (sharing === 0) return { words: 'Pick who shared', ready: false }
  if (noRate) return { words: 'Type a rate', ready: false }
  const add = { words: verb, amount: code === undefined ? amount(amountMinor, digits) : `${code} ${amount(amountMinor, digits)}`, ready: true }
  const split = assignCommand(splitGap, (n) => (percent ? `${amount(n, 2).replace(/\.?0+$/, '')}%` : amount(n, digits)), add)
  return paidCommand(payerGap, digits, split)
}
