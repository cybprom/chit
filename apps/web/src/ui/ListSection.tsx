import type { ReactNode } from 'react'
import { Words } from './Words.tsx'

// A section label, an optional note on the right, then its list, 10 apart (DESIGN §3).
export function ListSection({ label, labelId, aside, children }: { label: string; labelId?: string; aside?: string | null | undefined; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-10">
      <div className="flex items-baseline justify-between gap-12">
        <h2 id={labelId} className="type-section-label text-ink-secondary">
          {label}
        </h2>
        {aside && (
          <span className="type-secondary text-ink-secondary">
            <Words text={aside} />
          </span>
        )}
      </div>
      {children}
    </section>
  )
}

// The white list sheet: radius 24, inset 4 (DESIGN §3 Surface). Rows of your move sit 6 apart.
export function ListSheet({ move = false, children }: { move?: boolean; children: ReactNode }) {
  return <div className={`flex flex-col rounded-list bg-surface p-4 ${move ? 'gap-6' : ''}`}>{children}</div>
}
