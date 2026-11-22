// Client-side routing over the History API (ADR-0011). No router dependency for a handful of routes.
import type { GroupId } from 'chit-ledger'

export type Route =
  | { readonly screen: 'groups' }
  | { readonly screen: 'new-group' }
  | { readonly screen: 'group'; readonly group: GroupId }
  | { readonly screen: 'add-expense'; readonly group: GroupId }
  | { readonly screen: 'specimen' }
  | { readonly screen: 'none' }

// The group path mirrors the server's, so a link names the same thing in both places.
export function routeOf(pathname: string): Route {
  const path = pathname.replace(/([^/])\/$/, '$1')
  if (path === '/') return { screen: 'groups' }
  if (path === '/new') return { screen: 'new-group' }
  if (path === '/specimen') return { screen: 'specimen' }
  const [, group, add] = /^\/g\/([^/]+)(\/add)?$/.exec(path) ?? []
  if (group === undefined) return { screen: 'none' }
  return add === undefined ? { screen: 'group', group } : { screen: 'add-expense', group }
}

export const groupPath = (group: GroupId): string => `/g/${group}`
export const addPath = (group: GroupId): string => `/g/${group}/add`

export const onNavigate = (listener: () => void): (() => void) => {
  addEventListener('popstate', listener)
  return () => removeEventListener('popstate', listener)
}

// pushState fires nothing, so announce it the way the browser announces back and forward.
export function navigate(path: string, { replace = false }: { replace?: boolean } = {}): void {
  if (replace) history.replaceState(null, '', path)
  else history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}
