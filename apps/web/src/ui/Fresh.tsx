// A box whose content fades in when `k` changes, never on first showing (DESIGN §3 Motion 16):
// held across both sides of a swap, as an action and the undo that replaces it.
import type { ReactNode } from 'react'
import { useFresh } from './in-place.ts'

export function Fresh({ k, className, children }: { k: unknown; className?: string; children: ReactNode }) {
  const ref = useFresh<HTMLDivElement>(k)
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  )
}
