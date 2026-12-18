// The keypad tray (DESIGN §3 Surface): --surface, top radius 28, padding 14 14 28, keys
// --page radius 14, 50 high, 8 apart. Identical in every state, decimal bottom-left, so
// nothing under the thumb changes meaning. Enters on the sheet curve (§3 Motion).
import { useEffect, useRef, useState } from 'react'
import type { Key } from '../screens/add-expense-model.ts'
import { Delete } from './icons.tsx'

const KEYS: readonly Key[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del']

// Slides up when it appears and down when it goes, on the sheet's curves; under reduced
// motion it shows and hides at once (DESIGN §3 Motion). A sheet opening over it moves nothing.
export function Keypad({ open, onKey, decimal }: { open: boolean; onKey: (key: Key) => void; decimal: boolean }) {
  const [mounted, setMounted] = useState(open)
  const tray = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) return setMounted(true)
    const element = tray.current
    if (element === null || matchMedia('(prefers-reduced-motion: reduce)').matches) return setMounted(false)
    const gone = () => setMounted(false)
    const ended = (event: TransitionEvent) => event.target === element && gone()
    element.addEventListener('transitionend', ended)
    // A transition that never runs still ends.
    const timer = setTimeout(gone, 400)
    return () => {
      element.removeEventListener('transitionend', ended)
      clearTimeout(timer)
    }
  }, [open])
  // Reduced motion: gone at once, with no closing frame (DESIGN §3 Motion).
  // Open, it is there in the same commit, so what makes room for it can measure it.
  if (!(open || mounted) || (!open && matchMedia('(prefers-reduced-motion: reduce)').matches)) return null
  return (
    <div
      ref={tray}
      data-keypad
      data-closing={open ? undefined : true}
      inert={!open}
      className="keypad-motion grid shrink-0 grid-cols-3 gap-8 rounded-t-sheet bg-surface px-14 pt-14 pb-28"
    >
      {KEYS.map((key) => {
        // A currency with no minor unit has no decimal key; the slot stays, empty.
        if (key === '.' && !decimal) return <span key={key} />
        return (
          <button
            key={key}
            type="button"
            aria-label={key === 'del' ? 'Delete' : key === '.' ? 'Decimal point' : undefined}
            // Keep focus where it is, so the amount stays the field taking input.
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onKey(key)}
            className="group focus-ring flex h-key rounded-key type-keypad text-ink"
          >
            {/* The face dips on touch-down; the button stays 50 high and full width (DESIGN §3 Motion 7). */}
            <span className="key-face flex flex-1 items-center justify-center rounded-key bg-page group-hover:bg-selected group-active:bg-key-pressed">
              {key === 'del' ? <Delete size={22} /> : key}
            </span>
          </button>
        )
      })}
    </div>
  )
}
