// Each screen's single obligation, derived once from the View (ADR-0015, DESIGN §10.1).
// A Signal can only be made here, so no component can decide to be yellow by itself
// (DESIGN failure mode 1).
import { compareText, type Debt, type GroupId, type MemberId, type View } from 'chit-ledger'
import { amount, currencyOf, firstName } from './format.ts'

declare const signalBrand: unique symbol
export type ActionSignal = { readonly colour: 'action'; readonly [signalBrand]: true }
// Clay: contested or losable. Never a fill (DESIGN §4), so it never reaches a command.
export type AttendSignal = { readonly colour: 'attend'; readonly [signalBrand]: true }
export type Signal = ActionSignal | AttendSignal

const ACTION = { colour: 'action' } as ActionSignal
const ATTEND = { colour: 'attend' } as AttendSignal

// DESIGN §4: above three rows, content yellow collapses to one summary row.
const REGION_CAP = 3

export type Command = { readonly words: string; readonly signal: ActionSignal }

export type BalanceObligation = {
  readonly signal: ActionSignal
  // The command button's words, which repeat the content region's (assertion 04).
  readonly words: string
  // The rows that carry the signal, in drawn order, or the summary row. Empty when the
  // obligation is the command alone (adding the first expense, screen 21).
  readonly region: readonly MemberId[] | 'summary'
  readonly debts: readonly Debt[]
  readonly totalMinor: number
}

// Largest first, then member id, so the order never depends on insertion.
export const byAmount = (a: Debt, b: Debt): number => b.amountMinor - a.amountMinor || compareText(a.to, b.to) || compareText(a.from, b.from)

export const isEmptyGroup = (view: View): boolean => !view.expenses.some((e) => e.status === 'live')

// What I owe is my next move; what I am owed needs the other person (assertion 05). With
// nothing added yet, adding the first expense is the next move (screen 21).
export function balanceObligation(view: View, me: MemberId): BalanceObligation | null {
  if (view.group === null) return null
  if (isEmptyGroup(view)) return { signal: ACTION, words: 'ADD THE FIRST ONE', region: [], debts: [], totalMinor: 0 }
  const debts = view.balances.pairwise.filter((d) => d.from === me).sort(byAmount)
  if (debts.length === 0) return null
  const { digits } = currencyOf(view.group.currency)
  const totalMinor = debts.reduce((sum, d) => sum + d.amountMinor, 0)
  const total = amount(totalMinor, digits)
  const [only] = debts
  if (debts.length === 1 && only !== undefined) {
    const name = view.members.find((m) => m.id === only.to)?.name ?? ''
    return { signal: ACTION, words: `PAY ${firstName(name).toUpperCase()} ${total}`, region: [only.to], debts, totalMinor }
  }
  if (debts.length <= REGION_CAP) {
    return { signal: ACTION, words: `PAY ${debts.length} PEOPLE ${total}`, region: debts.map((d) => d.to), debts, totalMinor }
  }
  return { signal: ACTION, words: `SETTLE ${debts.length} DEBTS ${total}`, region: 'summary', debts, totalMinor }
}

// A command that needs input first is inactive and says what is missing (DESIGN §10.9, §10.36).
export type Pending = { readonly words: string; readonly inactive: true }

export const startCommand = (name: string): Command | Pending =>
  name.trim() === '' ? { words: 'TYPE A NAME', inactive: true } : { words: 'START', signal: ACTION }

export const createCommand = (name: string): Command | Pending =>
  name.trim() === '' ? { words: 'NAME THE GROUP', inactive: true } : { words: `CREATE ${name.trim().toUpperCase()}`, signal: ACTION }

// Adding is screen 01's one action; the button repeats the amount (assertion 04).
export function addCommand(amountMinor: number, sharing: number, digits: number): Command | Pending {
  if (amountMinor < 1) return { words: 'TYPE AN AMOUNT', inactive: true }
  if (sharing === 0) return { words: 'PICK WHO SHARED', inactive: true }
  return { words: `ADD ${amount(amountMinor, digits)}`, signal: ACTION }
}

// The field taking keypad input carries the rail as a cursor while the keypad is open:
// the same next action mid-flight (DESIGN §4, assertion 06).
export const keypadCursor = (): ActionSignal => ACTION

// With no groups, making one is the only thing to do (screen 21, left).
export const firstGroupCommand = (): Command => ({ words: 'MAKE A GROUP', signal: ACTION })

export type GroupEntry = { readonly group: GroupId; readonly view: View; readonly me: MemberId }

export type GroupNeed = 'contested' | 'owe' | 'empty' | 'owed' | 'square'

// What a group asks of me, at group level (DESIGN §10.32). Clay wins over yellow.
export function groupNeed(view: View, me: MemberId): GroupNeed {
  if (view.expenses.some((e) => e.contested.length > 0)) return 'contested'
  if (view.balances.pairwise.some((d) => d.from === me)) return 'owe'
  if (isEmptyGroup(view)) return 'empty'
  return view.balances.pairwise.some((d) => d.to === me) ? 'owed' : 'square'
}

export const owedBy = (view: View, me: MemberId): number =>
  view.balances.pairwise.filter((d) => d.from === me).reduce((sum, d) => sum + d.amountMinor, 0)

const groupName = (entry: GroupEntry): string => entry.view.group?.name ?? ''

export const byGroupName = (a: GroupEntry, b: GroupEntry): number => compareText(groupName(a), groupName(b)) || compareText(a.group, b.group)

export type GroupsObligation = {
  // Groups where I owe, largest first, then clay groups; the drawn order of NEEDS YOU.
  readonly owe: readonly GroupId[]
  readonly contested: readonly GroupId[]
  // The yellow rows, or the summary row above them at four or more (DESIGN §10.34).
  readonly region: readonly GroupId[] | 'summary'
  readonly action: ActionSignal
  readonly attend: AttendSignal
}

export function groupsObligation(entries: readonly GroupEntry[]): GroupsObligation {
  const owe = entries
    .filter((e) => groupNeed(e.view, e.me) === 'owe')
    .sort((a, b) => owedBy(b.view, b.me) - owedBy(a.view, a.me) || byGroupName(a, b))
    .map((e) => e.group)
  const contested = entries
    .filter((e) => groupNeed(e.view, e.me) === 'contested')
    .sort(byGroupName)
    .map((e) => e.group)
  return { owe, contested, region: owe.length > REGION_CAP ? 'summary' : owe, action: ACTION, attend: ATTEND }
}
