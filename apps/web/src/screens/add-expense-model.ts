// Add expense as data (06-add-expense-*): the amount as typed, the drafts its sheets edit,
// and the sentences they say. Money stays integer minor units; typed text is joined as
// digits, never parsed as a float (I7).
import type { ExpenseInput, MemberId, Money, Payer, Ratio, Share, SplitInput, Values } from 'chit-ledger'
import { exponentOf, majorRate, splitEqually } from 'chit-ledger'
import { amount } from '../format.ts'
import type { Segment } from '../ui/Words.tsx'

export type Key = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'del'

// Seven whole digits keeps any minor amount far inside Number.MAX_SAFE_INTEGER.
const WHOLE_DIGITS = 7

export function press(entry: string, key: Key, digits: number, whole = WHOLE_DIGITS): string {
  if (key === 'del') return entry.slice(0, -1)
  const [before = '', fraction] = entry.split('.')
  if (key === '.') {
    if (digits === 0 || fraction !== undefined) return entry
    return `${before === '' ? '0' : before}.`
  }
  if (fraction !== undefined) return fraction.length < digits ? entry + key : entry
  if (before === '0') return key
  return before.length < whole ? entry + key : entry
}

// What a text field holds after a change, kept to what the keypad could have typed.
export function typed(text: string, digits: number, whole = WHOLE_DIGITS): string {
  return [...text.replace(/,/g, '.')].reduce((entry, c) => (/^[\d.]$/.test(c) ? press(entry, c as Key, digits, whole) : entry), '')
}

export function minorOf(entry: string, digits: number): number {
  const [whole = '', fraction = ''] = entry.split('.')
  return Number(`${whole}${fraction.padEnd(digits, '0')}`)
}

// The typed amount with its thousands grouped, as every amount shows (DESIGN §3 Long content).
export function entryText(entry: string): string {
  const [whole = '', fraction] = entry.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',')
  return fraction === undefined ? grouped : `${grouped}.${fraction}`
}

// A percentage is basis points: two decimals, typed like an amount.
export const PERCENT_DIGITS = 2
export const WHOLE = 10_000
export const percentOf = (text: string): number => minorOf(text, PERCENT_DIGITS)
export const typedPercent = (text: string): string => typed(text, PERCENT_DIGITS, 3)
export const percentText = (basisPoints: number): string => amount(basisPoints, PERCENT_DIGITS).replace(/\.?0+$/, '')

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
export const count = (n: number): string => NUMBER_WORDS[n] ?? String(n)

const list = (items: readonly string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)

export type Person = { readonly id: MemberId; readonly name: string }

// "You" on my own phone; others by first name unless two share it (chit-flows.md).
export function shortNames(people: readonly Person[], me: MemberId): (id: MemberId) => string {
  const first = (name: string) => name.trim().split(/\s+/)[0] ?? ''
  return (id) => {
    if (id === me) return 'You'
    const name = people.find((p) => p.id === id)?.name ?? ''
    return people.filter((p) => p.id !== me && first(p.name) === first(name)).length > 1 ? name : first(name)
  }
}

const inSentence = (short: string): string => (short === 'You' ? 'you' : short)
const possessive = (short: string): string => (short === 'You' ? 'your' : `${short}’s`)

// The leftover units of an equal split, one per person, in the people's order (assertion 22).
function extras(shares: readonly Share[], people: readonly Person[]) {
  const base = Math.min(...shares.map((s) => s.amountMinor))
  const up = people.filter((p) => shares.some((s) => s.member === p.id && s.amountMinor > base)).map((p) => p.id)
  return { base, up }
}

// The per-head line, from the shares the core will write (06-add-expense-typing): it names
// everyone who gets a leftover cent (assertion 22, DESIGN §3 Long content).
export function perHead(shares: readonly Share[], people: readonly Person[], me: MemberId, digits: number): readonly Segment[] | null {
  const short = shortNames(people, me)
  const [only] = shares
  if (only === undefined) return null
  if (shares.length === 1) return [{ figure: amount(only.amountMinor, digits) }, `, just ${inSentence(short(only.member))}.`]
  const { base, up } = extras(shares, people)
  const each = { figure: amount(base, digits) }
  if (up.length === 0) return [each, ' each.']
  // Others in the people's order, my share always last (owner, 2026-12-05; DESIGN §10.40).
  const ordered = [...up.filter((id) => id !== me), ...up.filter((id) => id === me)]
  const whose = `${list(ordered.map((id) => possessive(short(id))))} ${up.length === 1 ? 'share' : 'shares'}`
  const tail = up.length > 1 && digits === 2 ? ', one cent each.' : '.'
  return [each, ' each. The extra ', { figure: amount(up.length, digits) }, ` will be added to ${whose}${tail}`]
}

// The split sheet's total (06-add-expense-split-equally): "5.31 each; Maya and Sam 5.32".
export function eachLine(shares: readonly Share[], people: readonly Person[], me: MemberId, digits: number): readonly Segment[] {
  if (shares.length === 0) return []
  const short = shortNames(people, me)
  const { base, up } = extras(shares, people)
  const each = { figure: amount(base, digits) }
  if (up.length === 0) return [each, ' each']
  const names = up.map((id, i) => (i === 0 ? short(id) : inSentence(short(id))))
  return [each, ` each; ${list(names)} `, { figure: amount(base + 1, digits) }]
}

export type SplitMode = 'equal' | 'exact' | 'percent'

// What the split sheet edits. Each mode keeps its own entries while another is chosen.
export type SplitDraft = {
  readonly mode: SplitMode
  readonly left: readonly MemberId[]
  readonly amounts: Readonly<Record<MemberId, string>>
  readonly percents: Readonly<Record<MemberId, string>>
}

export const EVERYONE: SplitDraft = { mode: 'equal', left: [], amounts: {}, percents: {} }

const typedOf = (entries: Readonly<Record<MemberId, string>>, id: MemberId): string => entries[id] ?? ''

export function splitInput(draft: SplitDraft, ids: readonly MemberId[], digits: number): SplitInput {
  switch (draft.mode) {
    case 'equal':
      return { kind: 'equal', members: ids.filter((id) => !draft.left.includes(id)) }
    case 'exact':
      return { kind: 'exact', shares: ids.map((member) => ({ member, amountMinor: minorOf(typedOf(draft.amounts, member), digits) })).filter((s) => s.amountMinor > 0) }
    case 'percent':
      return { kind: 'percent', parts: ids.map((member) => ({ member, basisPoints: percentOf(typedOf(draft.percents, member)) })).filter((p) => p.basisPoints > 0) }
  }
}

export const sharingOf = (split: SplitInput): number =>
  split.kind === 'equal' ? split.members.length : split.kind === 'exact' ? split.shares.length : split.parts.length

// What is still to assign: minor units by amount, basis points by percentage; never for equal.
export function splitGap(split: SplitInput, amountMinor: number): number {
  if (split.kind === 'exact') return amountMinor - split.shares.reduce((sum, s) => sum + s.amountMinor, 0)
  if (split.kind === 'percent') return WHOLE - split.parts.reduce((sum, p) => sum + p.basisPoints, 0)
  return 0
}

// The blanks of a by-amount split take what is left between them.
export function fillBlanks(draft: SplitDraft, ids: readonly MemberId[], amountMinor: number, digits: number): SplitDraft {
  const blank = ids.filter((id) => minorOf(typedOf(draft.amounts, id), digits) === 0)
  const gap = splitGap(splitInput(draft, ids, digits), amountMinor)
  if (blank.length === 0 || gap < 1) return draft
  const filled = Object.fromEntries(splitEqually(gap, blank).shares.map((s) => [s.member, amount(s.amountMinor, digits).replace(/,/g, '')]))
  return { ...draft, amounts: { ...draft.amounts, ...filled } }
}

// What each empty field suggests (DESIGN §10.47): by amount, what "Split the X between the N left
// blank" would fill; by percentage, the core's split of what is left of 100%. A hint, never a value.
export function suggestedOf(draft: SplitDraft, ids: readonly MemberId[], amountMinor: number, digits: number): Readonly<Record<MemberId, string>> {
  if (amountMinor < 1) return {}
  if (draft.mode === 'exact') {
    const filled = fillBlanks(draft, ids, amountMinor, digits)
    return filled === draft ? {} : Object.fromEntries(blanksOf(draft, ids, digits).map((id) => [id, typedOf(filled.amounts, id)]))
  }
  if (draft.mode !== 'percent') return {}
  const blank = ids.filter((id) => percentOf(typedOf(draft.percents, id)) === 0)
  const left = WHOLE - ids.reduce((sum, id) => sum + percentOf(typedOf(draft.percents, id)), 0)
  if (blank.length === 0 || left < 1) return {}
  return Object.fromEntries(splitEqually(left, blank).shares.map((s) => [s.member, percentText(s.amountMinor)]))
}

export function blanksOf(draft: SplitDraft, ids: readonly MemberId[], digits: number): readonly MemberId[] {
  return ids.filter((id) => minorOf(typedOf(draft.amounts, id), digits) === 0)
}

// Who paid: one person, or several with what each put in (06-add-expense-sheet-several-payers).
export type PayerDraft = { readonly member: MemberId } | { readonly amounts: Readonly<Record<MemberId, string>> }

export function payersOf(draft: PayerDraft, amountMinor: number, ids: readonly MemberId[], digits: number): readonly Payer[] {
  if ('member' in draft) return [{ member: draft.member, amountMinor }]
  return ids.filter((id) => id in draft.amounts).map((member) => ({ member, amountMinor: minorOf(typedOf(draft.amounts, member), digits) }))
}

export const payerGap = (payers: readonly Payer[], amountMinor: number): number => amountMinor - payers.reduce((sum, p) => sum + p.amountMinor, 0)

// The Split row's value. Null: nobody picked yet, which the row says in placeholder.
export function splitWords(split: SplitInput, everyone: number, gap: number, digits: number): string | null {
  if (split.kind === 'exact') return gap === 0 ? 'By amount' : `By amount, ${amount(gap, digits)} ${gap > 0 ? 'to go' : 'over'}`
  if (split.kind === 'percent') return 'By percentage'
  const k = split.members.length
  if (k === 0) return null
  if (k < everyone) return `Equally, ${k} of ${everyone}`
  return everyone === 2 ? 'Equally, both' : `Equally, all ${count(everyone)}`
}

// Percentages back from stored shares: largest remainder over 10 000, ties in share order.
// A percent split stores amounts only, so this is what the shares say, not what was typed.
export function basisPointsOf(shares: readonly Share[], amountMinor: number): readonly number[] {
  const floors = shares.map((s) => Math.floor((s.amountMinor * WHOLE) / amountMinor))
  const remainders = shares.map((s, i) => ({ i, r: (s.amountMinor * WHOLE) % amountMinor }))
  let left = WHOLE - floors.reduce((sum, n) => sum + n, 0)
  for (const { i } of remainders.sort((a, b) => b.r - a.r || a.i - b.i)) {
    if (left === 0) break
    floors[i] = (floors[i] ?? 0) + 1
    left -= 1
  }
  return floors
}

export type Drafts = { readonly entry: string; readonly payers: PayerDraft; readonly split: SplitDraft }

// A stored expense as the form's drafts, so Edit opens on what is there (07-expense-3-edit).
export function draftsOf(money: Money, ids: readonly MemberId[], digits: number): Drafts {
  const text = (minor: number) => amount(minor, digits).replace(/,/g, '')
  const [only] = money.payers
  const payers: PayerDraft = money.payers.length === 1 && only !== undefined ? { member: only.member } : { amounts: Object.fromEntries(money.payers.map((p) => [p.member, text(p.amountMinor)])) }
  const { kind, shares } = money.split
  const sharing = shares.map((s) => s.member)
  const split: SplitDraft =
    kind === 'equal'
      ? { ...EVERYONE, left: ids.filter((id) => !sharing.includes(id)) }
      : kind === 'exact'
        ? { ...EVERYONE, mode: 'exact', amounts: Object.fromEntries(shares.map((s) => [s.member, text(s.amountMinor)])) }
        : { ...EVERYONE, mode: 'percent', percents: Object.fromEntries(basisPointsOf(shares, money.amountMinor).map((bp, i) => [sharing[i] ?? '', percentText(bp)])) }
  return { entry: text(money.amountMinor), payers, split }
}

// Money in another currency as the core takes it back: its code and its rate in major units,
// exactly (ADR-0006). Undefined when its rate is to a currency the group no longer uses.
export function currencyInput(money: Money, group: string): { readonly currency?: string; readonly rate?: Ratio } | undefined {
  if (money.currency === group) return {}
  const from = exponentOf(money.currency)
  const to = exponentOf(group)
  if (money.rate?.to !== group || from === undefined || to === undefined) return undefined
  return { currency: money.currency, rate: majorRate(money.rate, from, to) }
}

// What "Put it back" writes: the values as they were, through the form's own drafts.
export function inputOf({ money, words }: Values, ids: readonly MemberId[], digits: number, group: string): ExpenseInput | undefined {
  const currency = currencyInput(money, group)
  if (currency === undefined) return undefined
  const drafts = draftsOf(money, ids, digits)
  return {
    ...currency,
    amountMinor: money.amountMinor,
    payers: payersOf(drafts.payers, money.amountMinor, ids, digits),
    split: splitInput(drafts.split, ids, digits),
    description: words.description,
    date: words.date,
    ...(words.note === undefined ? {} : { note: words.note }),
  }
}

// A typed amount kept to another currency's minor digits, as if typed in it.
export function reDigit(entry: string, digits: number): string {
  const [whole = '', fraction] = entry.split('.')
  if (fraction === undefined || digits === 0) return whole
  return `${whole}.${fraction.slice(0, digits)}`
}

export type CurrencyChoice = { readonly code: string; readonly name: string }

// The currency sheet (06-add-expense-sheet-currency): the group's currency, then those other
// expenses here used, newest first; the rest by code. No reason the app cannot show to be
// true (owner, 2026-12-11: no home currency, no "last week").
export function currencyChoices(
  group: string,
  used: readonly { readonly currency: string; readonly added: number }[],
  names: readonly CurrencyChoice[],
): { readonly suggested: readonly (CurrencyChoice & { readonly line: string })[]; readonly rest: readonly CurrencyChoice[] } {
  const nameOf = (code: string) => names.find((c) => c.code === code)?.name ?? code
  const here = [...used]
    .sort((a, b) => b.added - a.added)
    .map((u) => u.currency)
    .filter((code, i, all) => code !== group && all.indexOf(code) === i && names.some((c) => c.code === code))
  const suggested = [{ code: group, name: nameOf(group), line: 'This group’s currency' }, ...here.map((code) => ({ code, name: nameOf(code), line: 'Used in this group' }))]
  return { suggested, rest: names.filter((c) => !suggested.some((s) => s.code === c.code)) }
}
