import type { MouseEvent, ReactNode } from 'react'
import { navigate } from '../route.ts'

// A real anchor, so it opens in a new tab or copies as a link; a plain click stays in the app.
export function Link({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(href)
  }
  return (
    <a href={href} onClick={follow} className={className}>
      {children}
    </a>
  )
}
