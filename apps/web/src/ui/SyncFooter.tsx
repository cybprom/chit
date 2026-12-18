import { useId } from 'react'
import type { FooterLine, Mark } from './footer-state.ts'
import { Initials } from './Initials.tsx'

// One centred line: a mark and the words (DESIGN §3 Sync footer). Hollow: something here has
// not reached the others, or nothing has been tried; filled: up to date; a bar while catching
// up, the only thing in the footer that moves. The only place sync is spoken of (assertion 19).
export function SyncFooter({ line }: { line: FooterLine }) {
  const presence = typeof line.mark === 'object' && 'presence' in line.mark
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
      {presence && <Dots />}
    </p>
  )
}

// The bar's own coordinates; its size on screen is --spacing-sync-bar × --spacing-sync-bar-height.
const BAR = { width: 48, height: 4, radius: 2 }

function MarkIcon({ mark }: { mark: Mark }) {
  const clip = useId()
  if (mark === 'filled' || mark === 'hollow') {
    return (
      <svg aria-hidden="true" viewBox="0 0 7 7" className="size-sync-dot shrink-0">
        {mark === 'filled' ? <circle cx="3.5" cy="3.5" r="3.5" fill="currentColor" /> : <circle cx="3.5" cy="3.5" r="3" fill="none" stroke="currentColor" strokeWidth="1" />}
      </svg>
    )
  }
  if ('presence' in mark) return <Initials face={mark.presence} size="footer" />
  const { width, height, radius } = BAR
  const shift = (Math.min(mark.done, mark.total) / mark.total - 1) * width
  return (
    <svg aria-hidden="true" data-catch-up viewBox={`0 0 ${width} ${height}`} className="h-sync-bar-height w-sync-bar shrink-0">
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

// 05: three dots in a slow wave, never dimmed; still under reduced motion (DESIGN §3 Motion 9, §10.21).
function Dots() {
  return (
    <span aria-hidden="true" className="flex shrink-0 gap-4">
      {[0, 1, 2].map((i) => (
        <span key={i} className="presence-dot size-4 rounded-pill fill-progress" />
      ))}
    </span>
  )
}
