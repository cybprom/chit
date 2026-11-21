import type { ReactNode } from 'react'

// One centred column at phone width (DESIGN §10.15). Content scrolls; the bottom stays,
// so the next action is always on screen (§10.18).
export function Screen({ header, bottom, children }: { header: ReactNode; bottom: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex h-dvh max-w-md flex-col bg-field text-ink">
      {header}
      <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      <div className="flex flex-col gap-3 px-6 pt-7 pb-6">{bottom}</div>
    </div>
  )
}
