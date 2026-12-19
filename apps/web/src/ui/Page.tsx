import type { ReactNode, RefObject } from 'react'
import { Breadcrumb, type Crumb } from './TopBar.tsx'

// One centred column. Content scrolls; the actions and the footer stay below it, so the
// next move is always on screen (DESIGN §10.25). Spacing: DESIGN §3 (edge 20, content top 8,
// bottom 28, sections on a balance 24, on detail and history 20, fields on a form 16). The 24 above the actions is
// split 12 and 12, so scrolled content never runs into them. A screen with no top bar
// starts 20 down, the screen-edge value, as nothing else sits above it (owner, 2026-11-23).
// A keypad sits under the actions, which then end 20 above it (06-add-expense-typing).
// The whole column is the main landmark, actions and footer included, so moving by landmarks
// never skips the next move; the breadcrumb is its own navigation above it.
// Above the wide breakpoint the breadcrumb, where the screen has a trail, spans the window over the column, which starts
// 24 below it (12-wide-balance-laptop). Only the column paints --page, so a sheet's scrim
// still reaches the window's edges.
export function Page({
  trail,
  bottom,
  children,
  form = false,
  detail = false,
  bare = false,
  keypad,
  keypadUp = false,
  content,
}: { trail?: readonly Crumb[]; bottom: ReactNode; children: ReactNode; form?: boolean; detail?: boolean; bare?: boolean; keypad?: ReactNode; keypadUp?: boolean; content?: RefObject<HTMLDivElement | null> }) {
  return (
    <div className="flex h-dvh flex-col text-ink">
      {trail && <Breadcrumb trail={trail} />}
      <main className="mx-auto flex min-h-0 w-full max-w-column flex-1 flex-col bg-page wide:pt-24">
        <div data-scroller className="min-h-0 flex-1 overflow-y-auto">
          <div ref={content} className={`flex min-h-full flex-col ${form ? 'gap-16' : detail ? 'gap-20' : 'gap-24'} px-20 ${bare ? 'pt-20' : 'pt-8'} pb-12`}>{children}</div>
        </div>
        <div className={`flex flex-col gap-24 px-20 pt-12 ${keypadUp ? 'pb-20' : 'pb-28'}`}>{bottom}</div>
        {keypad}
      </main>
    </div>
  )
}
