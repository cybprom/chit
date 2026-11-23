import type { ReactNode } from 'react'

// 05-balance-no-expenses, 02-groups-empty. The frames' 26px title is not a token; it is the
// screen title role (DESIGN §2). Never terracotta, never the dark card (failure mode 2).
export function EmptyState({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-12 px-24 py-20 text-center">
      <span aria-hidden="true" className="flex size-button items-center justify-center rounded-pill bg-surface text-ink-secondary">
        {icon}
      </span>
      <h2 className="type-title text-ink">{title}</h2>
      <p className="type-body text-ink-secondary">{body}</p>
    </div>
  )
}
