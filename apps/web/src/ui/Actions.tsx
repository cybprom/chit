// The actions under a balance: the money move with Add beside it, or Add alone.
import { useLayoutEffect, useRef, useState } from 'react'
import type { ActionSignal } from '../obligation.ts'
import { Plus } from './icons.tsx'
import { useFresh } from './in-place.ts'
import { signalFill } from './signal.ts'
import { Words } from './Words.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const BUTTON = `focus-ring flex h-button items-center justify-center rounded-pill type-button ${RELEASE}`

export type MoveCommand = { readonly words: string; readonly amount: string; readonly signal: ActionSignal }
// The payee's answer names no amount: its card does (DESIGN §4, "Yes, it arrived").
export type MoveWords = { readonly words: string; readonly amount?: string; readonly signal: ActionSignal }

// Terracotta only when handed the screen's signal, and then its words and amount repeat the
// region's (assertions 02, 04). When the words and amount do not fit beside Add, Add becomes
// a 56px plus; a long name truncates and the amount stays (DESIGN §3 Long content).
export function Actions({ add, onAdd, move, onMove }: { add: string; onAdd: () => void; move: MoveCommand | null; onMove?: (() => void) | undefined }) {
  const row = useRef<HTMLDivElement>(null)
  const words = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(0)
  // The words and width at which the words were cut off beside the full Add.
  const [cut, setCut] = useState<string | null>(null)
  const at = move === null ? null : `${move.words} ${move.amount}@${width}`
  const plus = at !== null && cut === at
  // The move coming or going, or its words changing, fades the row in (DESIGN §3 Motion 16); a
  // new amount alone changes at once.
  useFresh(move?.words ?? null, row)

  useLayoutEffect(() => {
    const el = row.current
    if (el === null) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry?.contentRect.width ?? 0)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const el = words.current
    if (at === null || plus || el === null) return
    if (el.scrollWidth > el.clientWidth) setCut(at)
  })

  if (move === null) {
    // Confirm: Add alone is not a money move (DESIGN §3 States).
    return (
      <div ref={row}>
        <button type="button" onClick={onAdd} className={`${BUTTON} w-full border-ink bg-surface px-24 text-ink hover:bg-field active:bg-selected`}>
          {add}
        </button>
      </div>
    )
  }

  return (
    <div ref={row} className="flex gap-10">
      {plus ? (
        <button type="button" aria-label={add} onClick={onAdd} className={`${BUTTON} size-button shrink-0 bg-surface text-ink hover:bg-field active:bg-selected`}>
          <Plus size={20} />
        </button>
      ) : (
        <button type="button" onClick={onAdd} className={`${BUTTON} shrink-0 bg-surface px-28 text-ink hover:bg-field active:bg-selected`}>
          {add}
        </button>
      )}
      <button type="button" onClick={onMove} className={`${BUTTON} min-w-0 flex-1 gap-8 px-24 ${signalFill(move.signal)}`}>
        <span ref={words} className="min-w-0 truncate">
          <Words text={move.words} />
        </span>{' '}
        <span className="shrink-0 type-figure-button">{move.amount}</span>
      </button>
    </div>
  )
}

// The money move alone, full width (09-settle-1-action-view): terracotta only because it is
// handed the screen's signal (assertions 02, 04). A long name truncates; the amount stays.
export function MoveButton({ move, onMove }: { move: MoveWords; onMove?: (() => void) | undefined }) {
  return (
    <button type="button" onClick={onMove} className={`${BUTTON} w-full gap-8 px-24 ${signalFill(move.signal)}`}>
      <span className="min-w-0 truncate">
        <Words text={move.words} />
      </span>
      {move.amount !== undefined && (
        <>
          {' '}
          <span className="shrink-0 type-figure-button">{move.amount}</span>
        </>
      )}
    </button>
  )
}

// The other answers on a card: confirm style, outlined (DESIGN §3 States), or the quieter
// secondary pill the frames draw beside a money move ("Not yet", "Keep waiting").
export function CardButton({ words, onClick, outlined = false }: { words: string; onClick: () => void; outlined?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`${BUTTON} w-full px-24 bg-surface text-ink hover:bg-field active:bg-selected ${outlined ? 'border-ink' : ''}`}>
      <span className="min-w-0 truncate">{words}</span>
    </button>
  )
}
