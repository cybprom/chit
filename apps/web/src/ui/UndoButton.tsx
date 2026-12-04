// Undo inside the short undo's window (DESIGN §10.36): the chip's darker fill drains left to
// right over the 8 seconds and the label counts them, "Undo · 7s". Under reduced motion the
// fill is not drawn and only the number changes (owner, 2026-12-04).
import { useEffect, useState } from 'react'
import { UNDO_MS } from './short-undo.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function UndoButton({ onUndo }: { onUndo: () => void }) {
  const [still] = useState(reduced)
  const [left, setLeft] = useState(UNDO_MS / 1000)
  useEffect(() => {
    const started = Date.now()
    const tick = setInterval(() => setLeft(Math.max(0, Math.ceil((UNDO_MS - (Date.now() - started)) / 1000))), 250)
    return () => clearInterval(tick)
  }, [])
  return (
    <button type="button" onClick={onUndo} className={`focus-ring relative isolate min-h-tap shrink-0 overflow-hidden rounded-pill bg-field px-12 type-section-label text-ink ${RELEASE} hover:bg-chip-hover active:bg-selected`}>
      {!still && <span aria-hidden="true" data-undo-fill className="undo-motion absolute inset-0 -z-10 bg-selected" />}
      Undo · <span className="type-figure-plain">{left}</span>s
    </button>
  )
}
