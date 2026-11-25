import type { ReactNode } from 'react'
import { ChevronRight } from './icons.tsx'
import { Link } from './Link.tsx'
import { Words } from './Words.tsx'

// A section label, an optional note or link on the right, then its list, 10 apart (DESIGN §3).
export function ListSection({ label, labelId, aside, action, children }: { label: string; labelId?: string; aside?: string | null | undefined; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-10">
      <div className="flex items-baseline justify-between gap-12">
        {/* A date heading a list sets its digits as figures (assertion 25). */}
        <h2 id={labelId} className="type-section-label text-ink-secondary">
          <Words text={label} />
        </h2>
        {aside && (
          <span className="type-secondary text-ink-secondary">
            <Words text={aside} />
          </span>
        )}
        {action}
      </div>
      {children}
    </section>
  )
}

// A row of a list or sheet (DESIGN §3 Lists): 4 clear above and below, the hairline in the
// gap between rows. A highlighted row's rounded fill sits inside that, so it never touches a
// line, and no line is ever hidden. `last` drops the line under the final row.
export const listItem = (last: boolean): string => `py-4 ${last ? '' : 'border-b border-line'}`
export const LIST_ITEM = 'border-b border-line py-4 last:border-b-0'

// The white list sheet: radius 24, inset 4 (DESIGN §3 Surface). Rows of your move sit 6 apart.
export function ListSheet({ move = false, children }: { move?: boolean; children: ReactNode }) {
  return <div className={`flex flex-col rounded-list bg-surface p-4 ${move ? 'gap-6' : ''}`}>{children}</div>
}

// "See all ›" beside a section label (05-history-1): the label's role in --ink. A 44px target
// whose extra height hangs over the gaps, so the label row keeps its own height (assertion 20).
export function SectionLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="focus-ring -my-14 inline-flex min-h-tap shrink-0 items-center gap-4 rounded-pill type-section-label text-ink">
      {children}
      <ChevronRight size={14} />
    </Link>
  )
}
