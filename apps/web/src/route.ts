// Client-side routing over the History API (ADR-0011). No router dependency: four routes.
import type { GroupId } from 'chit-ledger'

export type Route =
  | { readonly screen: 'groups' }
  | { readonly screen: 'new-group' }
  | { readonly screen: 'group'; readonly group: GroupId }
  | { readonly screen: 'specimen' }
  | { readonly screen: 'none' }

// The group path mirrors the server's, so a link names the same thing in both places.
export function routeOf(pathname: string): Route {
  const path = pathname.replace(/([^/])\/$/, '$1')
  if (path === '/') return { screen: 'groups' }
  if (path === '/new') return { screen: 'new-group' }
  if (path === '/specimen') return { screen: 'specimen' }
  const group = /^\/g\/([^/]+)$/.exec(path)?.[1]
  return group === undefined ? { screen: 'none' } : { screen: 'group', group }
}

export const groupPath = (group: GroupId): string => `/g/${group}`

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
