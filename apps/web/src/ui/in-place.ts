// Words that change in place (DESIGN §3 Motion 16, ADR-0025): the old go at once, the new fade
// in out of a blur, and what they move slides to its new place. Only where a screen asks.
import { createContext, type RefObject, useContext, useLayoutEffect, useRef } from 'react'
import { fadeIn, settleShifts, shift } from './motion.ts'

// When `key` changes, never on first showing, the element fades in. `key` is what counts as a
// change: a figure that changes alone stays at once. `own`: a ref the caller also uses.
export function useFresh<T extends Element>(key: unknown, own?: RefObject<T | null>): RefObject<T | null> {
  const made = useRef<T>(null)
  const ref = own ?? made
  const was = useRef(key)
  useLayoutEffect(() => {
    if (Object.is(was.current, key)) return
    was.current = key
    if (ref.current !== null) fadeIn(ref.current)
  })
  return ref
}

// Where a part is seen, and where layout puts it, its slide aside.
type Place = { readonly x: number; readonly y: number; readonly height: number; readonly layoutX: number; readonly layoutY: number }
const partsOf = (box: HTMLElement): HTMLElement[] => [...(box.matches('[data-shift]') ? [box] : []), ...box.querySelectorAll<HTMLElement>('[data-shift]')]
function slidOf(part: Element): { x: number; y: number } {
  const [x = '0', y = '0'] = getComputedStyle(part).translate.split(' ')
  return { x: Number.parseFloat(x) || 0, y: Number.parseFloat(y) || 0 }
}
// A part not laid out (hidden while empty) has no place: shown later, it arrives, not slides
// in from the window's corner.
function placesOf(box: HTMLElement): Map<string, Place> {
  const origin = box.getBoundingClientRect()
  return new Map(
    partsOf(box).filter((part) => part.getClientRects().length > 0).map((part) => {
      const at = part.getBoundingClientRect()
      const slid = slidOf(part)
      const [x, y] = [at.left - origin.left, at.top - origin.top]
      return [part.dataset.shift ?? '', { x, y, height: at.height, layoutX: x - slid.x, layoutY: y - slid.y }]
    }),
  )
}

// Every commit, for a screen whose parts can change without one key saying so.
export const EVERY = Symbol('every commit')

// When `key` changes (or on every commit, with EVERY), each `[data-shift]` part of `box` (itself
// included) whose place changed slides from where it was seen: one already sliding turns back
// from there, and one whose place did not change keeps going. Marked `data-shift-height`, a part
// moves its height instead, and what follows comes with it. Marked `data-shift-appear`, a part
// that was not there fades in where it stands. Where they were is read in the render that
// changes them, while the old is still on screen; nothing plays on first showing.
export function useShift(box: RefObject<HTMLElement | null>, key: unknown): void {
  const shown = useRef(key)
  const before = useRef<Map<string, Place> | null>(null)
  const changed = () => key === EVERY || !Object.is(shown.current, key)
  if (changed() && before.current === null && box.current !== null) before.current = placesOf(box.current)
  useLayoutEffect(() => {
    const was = before.current
    before.current = null
    if (!changed()) return
    shown.current = key
    const element = box.current
    if (element === null || was === null) return
    const now = placesOf(element)
    for (const part of partsOf(element)) {
      const name = part.dataset.shift ?? ''
      const [from, to] = [was.get(name), now.get(name)]
      if (to === undefined) continue
      if (from === undefined) {
        if (part.dataset.shiftAppear !== undefined) fadeIn(part)
      } else if (part.dataset.shiftHeight !== undefined) {
        settleShifts([part])
        const height = part.getBoundingClientRect().height
        if (Math.abs(from.height - height) >= 1) shift(part, { height: { from: from.height, to: height } })
      } else if (Math.abs(from.layoutX - to.layoutX) >= 1 || Math.abs(from.layoutY - to.layoutY) >= 1) {
        settleShifts([part])
        shift(part, { by: { x: from.x - to.layoutX, y: from.y - to.layoutY } })
      }
    }
  })
}

// A screen's box, for the parts of it that change on their own (an undo, a note told once).
const Area = createContext<RefObject<HTMLElement | null>>({ current: null })
export const ShiftArea = Area.Provider
export function useShiftArea(key: unknown): void {
  useShift(useContext(Area), key)
}
