// Undo inside the short undo's window (DESIGN §10.36): a chip whose bottom carries a bar
// that shrinks linearly over the 8 seconds. Under reduced motion nothing moves and the label
// counts down instead, "Undo · 8s", once a second (owner, 2026-11-26).
import { useEffect, useState } from 'react'
import { UNDO_MS } from './short-undo.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function UndoButton({ onUndo }: { onUndo: () => void }) {
  const [still] = useState(reduced)
  const [left, setLeft] = useState(UNDO_MS / 1000)
  useEffect(() => {
    if (!still) return
    const started = Date.now()
    const tick = setInterval(() => setLeft(Math.max(0, Math.ceil((UNDO_MS - (Date.now() - started)) / 1000))), 1000)
    return () => clearInterval(tick)
  }, [still])
  return (
    <button type="button" onClick={onUndo} className={`focus-ring relative min-h-tap shrink-0 overflow-hidden rounded-pill bg-field px-12 type-section-label text-ink ${RELEASE} hover:bg-chip-hover active:bg-selected`}>
      {still ? (
        <>
          Undo · <span className="type-figure-plain">{left}</span>s
        </>
      ) : (
        'Undo'
      )}
      {!still && <span aria-hidden="true" data-undo-bar className="undo-motion absolute inset-x-0 bottom-0 h-sync-bar-height fill-progress" />}
    </button>
  )
}
