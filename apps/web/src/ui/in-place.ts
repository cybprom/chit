// Words that change in place (DESIGN §3 Motion 16, ADR-0025): the old go at once, the new fade
// in out of a blur, and what they move slides to its new place. Only where a screen asks.
import { type RefObject, useLayoutEffect, useRef } from 'react'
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

type Place = { readonly x: number; readonly y: number; readonly height: number }
const partsOf = (box: HTMLElement): HTMLElement[] => [...(box.matches('[data-shift]') ? [box] : []), ...box.querySelectorAll<HTMLElement>('[data-shift]')]
function placesOf(box: HTMLElement): Map<string, Place> {
  const origin = box.getBoundingClientRect()
  return new Map(
    partsOf(box).map((part) => {
      const at = part.getBoundingClientRect()
      return [part.dataset.shift ?? '', { x: at.left - origin.left, y: at.top - origin.top, height: at.height }]
    }),
  )
}

// When `key` changes, each `[data-shift]` part of `box` (itself included) slides from where it
// was; one marked `data-shift-height` moves its height instead, and what follows comes with it.
// Where they were is read in the render that changes them, while the old is still on screen.
export function useShift(box: RefObject<HTMLElement | null>, key: unknown): void {
  const shown = useRef(key)
  const before = useRef<Map<string, Place> | null>(null)
  if (!Object.is(shown.current, key) && before.current === null && box.current !== null) before.current = placesOf(box.current)
  useLayoutEffect(() => {
    const was = before.current
    before.current = null
    if (Object.is(shown.current, key)) return
    shown.current = key
    const element = box.current
    if (element === null || was === null) return
    const parts = partsOf(element)
    settleShifts(parts)
    const now = placesOf(element)
    for (const part of parts) {
      const name = part.dataset.shift ?? ''
      const [from, to] = [was.get(name), now.get(name)]
      if (from === undefined || to === undefined) continue
      if (part.dataset.shiftHeight !== undefined) {
        if (Math.abs(from.height - to.height) >= 1) shift(part, { height: { from: from.height, to: to.height } })
      } else if (Math.abs(from.x - to.x) >= 1 || Math.abs(from.y - to.y) >= 1) shift(part, { by: { x: from.x - to.x, y: from.y - to.y } })
    }
  })
}
