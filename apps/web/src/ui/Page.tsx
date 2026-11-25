import type { ReactNode } from 'react'

// One centred column. Content scrolls; the actions and the footer stay below it, so the
// next move is always on screen (DESIGN §10.25). Spacing: DESIGN §3 (edge 20, content top 8,
// bottom 28, sections on a balance 24, fields on a form 16). The 24 above the actions is
// split 12 and 12, so scrolled content never runs into them. A screen with no top bar
// starts 20 down, the screen-edge value, as nothing else sits above it (owner, 2026-11-23).
// A keypad sits under the actions, which then end 20 above it (06-add-expense-typing).
export function Page({
  bottom,
  children,
  form = false,
  bare = false,
  keypad,
  keypadUp = false,
}: { bottom: ReactNode; children: ReactNode; form?: boolean; bare?: boolean; keypad?: ReactNode; keypadUp?: boolean }) {
  return (
    <div className="mx-auto flex h-dvh max-w-column flex-col bg-page text-ink">
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className={`flex min-h-full flex-col ${form ? 'gap-16' : 'gap-24'} px-20 ${bare ? 'pt-20' : 'pt-8'} pb-12`}>{children}</div>
      </main>
      <div className={`flex flex-col gap-24 px-20 pt-12 ${keypadUp ? 'pb-20' : 'pb-28'}`}>{bottom}</div>
      {keypad}
    </div>
  )
}
