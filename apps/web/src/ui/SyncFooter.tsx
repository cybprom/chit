import { useId } from 'react'
import type { FooterLine, Mark } from './footer-state.ts'

// One centred line: a mark and the words (DESIGN §3 Sync footer). Hollow: something here has
// not reached the others, or nothing has been tried; filled: up to date; a bar while catching
// up, the only thing in the footer that moves. The only place sync is spoken of (assertion 19).
// The 7px dot and the 48×4 bar are frame sizes with no token (DESIGN §10.28).
export function SyncFooter({ line }: { line: FooterLine }) {
  return (
    <p role="status" data-sync-footer className="flex items-center justify-center gap-8 type-secondary text-ink-secondary">
      <MarkIcon mark={line.mark} />
      <span>
        {line.parts.map((part, i) =>
          typeof part === 'number' ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line never reorder
            <span key={i} className="type-figure-plain">
              {part}
            </span>
          ) : (
            part
          ),
        )}
      </span>
    </p>
  )
}

const BAR = { width: 48, height: 4, radius: 2 }

function MarkIcon({ mark }: { mark: Mark }) {
  const clip = useId()
  if (mark === 'filled' || mark === 'hollow') {
    return (
      <svg aria-hidden="true" viewBox="0 0 7 7" width="7" height="7" className="shrink-0">
        {mark === 'filled' ? <circle cx="3.5" cy="3.5" r="3.5" fill="currentColor" /> : <circle cx="3.5" cy="3.5" r="3" fill="none" stroke="currentColor" strokeWidth="1" />}
      </svg>
    )
  }
  const { width, height, radius } = BAR
  const shift = (Math.min(mark.done, mark.total) / mark.total - 1) * width
  return (
    <svg aria-hidden="true" data-catch-up viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="shrink-0">
      <clipPath id={clip}>
        <rect width={width} height={height} rx={radius} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width={width} height={height} className="fill-progress-track" />
        <rect width={width} height={height} rx={radius} fill="currentColor" className="catch-up-motion" style={{ translate: `${shift}px 0` }} />
      </g>
    </svg>
  )
}
