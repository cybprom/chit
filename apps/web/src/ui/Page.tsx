import type { ReactNode } from 'react'

// One centred column. Content scrolls; the actions and the footer stay below it, so the
// next move is always on screen (DESIGN §10.25). Spacing: DESIGN §3 (edge 20, content top 8,
// bottom 28, sections on a balance 24). The 24 above the actions is split 12 and 12, so
// scrolled content never runs into them.
export function Page({ bottom, children }: { bottom: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex h-dvh max-w-md flex-col bg-page text-ink">
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full flex-col gap-24 px-20 pt-8 pb-12">{children}</div>
      </main>
      <div className="flex flex-col gap-24 px-20 pt-12 pb-28">{bottom}</div>
    </div>
  )
}
