import type { FooterLine } from './footer-state.ts'

// One centred line: a 7px dot and the words (DESIGN §3 Sync footer). Hollow: something here
// has not reached the others, or nothing has been tried; filled: up to date. No motion. The
// only place sync is spoken of (assertion 19). The dot has no token (DESIGN §10.28).
export function SyncFooter({ line }: { line: FooterLine }) {
  return (
    <p role="status" data-sync-footer className="flex items-center justify-center gap-8 type-secondary text-ink-secondary">
      <svg aria-hidden="true" viewBox="0 0 7 7" width="7" height="7" className="shrink-0">
        {line.dot === 'filled' ? <circle cx="3.5" cy="3.5" r="3.5" fill="currentColor" /> : <circle cx="3.5" cy="3.5" r="3" fill="none" stroke="currentColor" strokeWidth="1" />}
      </svg>
      <span>
        {line.count !== null && (
          <>
            <span className="type-figure-plain">{line.count}</span>{' '}
          </>
        )}
        {line.words}
      </span>
    </p>
  )
}
