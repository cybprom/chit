// Client-side routing over the History API (ADR-0011). No router dependency for a handful of routes.
import type { ExpenseId, GroupId, PaymentId } from 'chit-ledger'

export type Route =
  | { readonly screen: 'groups' }
  | { readonly screen: 'new-group' }
  | { readonly screen: 'group'; readonly group: GroupId }
  | { readonly screen: 'add-expense'; readonly group: GroupId }
  | { readonly screen: 'history'; readonly group: GroupId }
  | { readonly screen: 'expense'; readonly group: GroupId; readonly expense: ExpenseId }
  | { readonly screen: 'edit-expense'; readonly group: GroupId; readonly expense: ExpenseId }
  | { readonly screen: 'choose'; readonly group: GroupId; readonly expense: ExpenseId }
  | { readonly screen: 'merged'; readonly group: GroupId; readonly expense: ExpenseId }
  | { readonly screen: 'people'; readonly group: GroupId }
  | { readonly screen: 'plan'; readonly group: GroupId }
  | { readonly screen: 'audit'; readonly group: GroupId }
  | { readonly screen: 'duplicate'; readonly group: GroupId; readonly claim: PaymentId; readonly record: PaymentId }
  | { readonly screen: 'join' }
  | { readonly screen: 'paste-link' }
  | { readonly screen: 'specimen' }
  | { readonly screen: 'none' }

// The group path mirrors the server's, so a link names the same thing in both places.
export function routeOf(pathname: string): Route {
  const path = pathname.replace(/([^/])\/$/, '$1')
  if (path === '/') return { screen: 'groups' }
  if (path === '/new') return { screen: 'new-group' }
  if (path === '/specimen') return { screen: 'specimen' }
  // The invite itself is in the fragment (ADR-0021).
  if (path === '/j') return { screen: 'join' }
  if (path === '/join') return { screen: 'paste-link' }
  const [, group, rest = ''] = /^\/g\/([^/]+)(\/.*)?$/.exec(path) ?? []
  if (group === undefined) return { screen: 'none' }
  if (rest === '') return { screen: 'group', group }
  if (rest === '/add') return { screen: 'add-expense', group }
  if (rest === '/history') return { screen: 'history', group }
  if (rest === '/people') return { screen: 'people', group }
  if (rest === '/settle') return { screen: 'plan', group }
  if (rest === '/settle/positions') return { screen: 'audit', group }
  const [, claim, record] = /^\/twice\/([^/]+)\/([^/]+)$/.exec(rest) ?? []
  if (claim !== undefined && record !== undefined) return { screen: 'duplicate', group, claim, record }
  const [, expense, then] = /^\/e\/([^/]+)(?:\/(edit|choose|merged))?$/.exec(rest) ?? []
  if (expense === undefined) return { screen: 'none' }
  if (then === undefined) return { screen: 'expense', group, expense }
  return { screen: then === 'edit' ? 'edit-expense' : then === 'choose' ? 'choose' : 'merged', group, expense }
}

export const groupPath = (group: GroupId): string => `/g/${group}`
export const addPath = (group: GroupId): string => `/g/${group}/add`
export const historyPath = (group: GroupId): string => `/g/${group}/history`
export const peoplePath = (group: GroupId): string => `/g/${group}/people`
export const planPath = (group: GroupId): string => `/g/${group}/settle`
export const auditPath = (group: GroupId): string => `/g/${group}/settle/positions`
export const duplicatePath = (group: GroupId, claim: PaymentId, record: PaymentId): string => `/g/${group}/twice/${claim}/${record}`
export const PASTE_LINK_PATH = '/join'
export const expensePath = (group: GroupId, expense: ExpenseId): string => `/g/${group}/e/${expense}`
export const editPath = (group: GroupId, expense: ExpenseId): string => `${expensePath(group, expense)}/edit`
export const choosePath = (group: GroupId, expense: ExpenseId): string => `${expensePath(group, expense)}/choose`
export const mergedPath = (group: GroupId, expense: ExpenseId): string => `${expensePath(group, expense)}/merged`

// A row that opens a screen named after it: a group on the list, an expense on the balance.
// `row` is where it leads; `opens` is false on the way back (DESIGN §3 Motion 5).
export type Opening = { readonly row: string; readonly opens: boolean; readonly amount: boolean }

export function openingOf(from: string, to: string): Opening | null {
  const listOf = (path: string): string | null => {
    const route = routeOf(path)
    return route.screen === 'group' ? '/' : route.screen === 'expense' ? groupPath(route.group) : null
  }
  const amount = (path: string) => routeOf(path).screen === 'expense'
  if (listOf(to) === from) return { row: to, opens: true, amount: amount(to) }
  if (listOf(from) === to) return { row: from, opens: false, amount: amount(from) }
  return null
}

// The path the app's own last navigation left; null after back, forward or a reload. It tells
// a screen opened by a tap from one merely opened (ADR-0025 rule 1).
let left: string | null = null
let announcing = false
export const cameFrom = (): string | null => left

export const onNavigate = (listener: (event: PopStateEvent) => void): (() => void) => {
  const heard = (event: PopStateEvent) => {
    if (!announcing) left = null
    listener(event)
  }
  addEventListener('popstate', heard)
  return () => removeEventListener('popstate', heard)
}

// pushState fires nothing, so announce it the way the browser announces back and forward.
export function navigate(path: string, { replace = false }: { replace?: boolean } = {}): void {
  left = location.pathname
  if (replace) history.replaceState(null, '', path)
  else history.pushState(null, '', path)
  announcing = true
  dispatchEvent(new PopStateEvent('popstate'))
  announcing = false
}
