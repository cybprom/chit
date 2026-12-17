// Nothing moves a row from under a finger (DESIGN §3 Motion): while one is down on what
// scrolls, or a mouse button is, a screen that shows a ledger this way keeps what it shows.
import type { Replica, View } from 'chit-ledger'
import { useCallback, useRef, useSyncExternalStore } from 'react'

// A tap's click comes after the finger has gone, and must find the row it was meant for.
const CLICK_WITHIN_MS = 100

let down = false
let lifting: ReturnType<typeof setTimeout> | undefined
const pressed = new Set<() => void>()
const lifted = new Set<() => void>()
const listen = (to: Set<() => void>) => (listener: () => void): (() => void) => {
  to.add(listener)
  return () => void to.delete(listener)
}
export const onPress = listen(pressed)
export const onLift = listen(lifted)

const press = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element) || target.closest('[data-scroller]') === null) return false
  clearTimeout(lifting)
  lifting = undefined
  if (!down) {
    down = true
    for (const listener of [...pressed]) listener()
  }
  return true
}
const release = () => {
  clearTimeout(lifting)
  lifting = undefined
  if (!down) return
  down = false
  for (const listener of [...lifted]) listener()
}
const lift = () => {
  clearTimeout(lifting)
  lifting = setTimeout(release, CLICK_WITHIN_MS)
}

// Once, before anything renders.
export function watchFinger(): void {
  // Touch events, not pointer events: those end when a scroll begins, with the finger still down.
  addEventListener(
    'touchstart',
    ({ target }) => {
      if (target === null || !press(target)) return
      const ended = (event: Event) => {
        if ((event as TouchEvent).touches.length > 0) return
        target.removeEventListener('touchend', ended)
        target.removeEventListener('touchcancel', ended)
        lift()
      }
      // On what was touched: if it leaves the page, the window never hears the finger go.
      target.addEventListener('touchend', ended)
      target.addEventListener('touchcancel', ended)
    },
    { capture: true, passive: true },
  )
  addEventListener('pointerdown', (event) => void (event.pointerType === 'mouse' && event.button === 0 && !event.ctrlKey && press(event.target)), { capture: true })
  const up = (event: PointerEvent) => void (event.pointerType === 'mouse' && down && lift())
  addEventListener('pointerup', up, { capture: true })
  addEventListener('pointercancel', up, { capture: true })
  // After the app's own handlers, so what the tap does shows at once.
  addEventListener('click', () => void (lifting !== undefined && release()))
}

// What the ledger said when the finger came down, until it lifts.
export function useViewAtRest(replica: Replica): View {
  const shown = useRef<View | undefined>(undefined)
  const subscribe = useCallback(
    (listener: () => void) => {
      const offs = [replica.subscribe(listener), onLift(listener)]
      return () => {
        for (const off of offs) off()
      }
    },
    [replica],
  )
  const snapshot = useCallback(() => {
    if (!down || shown.current === undefined) shown.current = replica.getSnapshot()
    return shown.current
  }, [replica])
  return useSyncExternalStore(subscribe, snapshot)
}
