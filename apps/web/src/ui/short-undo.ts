// A short undo, never a confirmation (DESIGN §10.36): for an action the person cannot
// reverse alone, the control's place says what is happening with Undo for 8 seconds, and
// the record is written only when the window ends. Hidden or closed during the window,
// it is written at once, so a real action is never lost.
import { useCallback, useEffect, useRef, useState } from 'react'

export const UNDO_MS = 8_000

export function useShortUndo<T>(commit: (value: T) => Promise<unknown>): { pending: T | null; start: (value: T) => void; undo: () => void } {
  // The window's length is the token --duration-undo; UNDO_MS mirrors it for the timer.
  const [pending, setPending] = useState<T | null>(null)
  const held = useRef<{ value: T; timer: ReturnType<typeof setTimeout> } | null>(null)
  const write = useRef(commit)
  write.current = commit

  const flush = useCallback(() => {
    const now = held.current
    if (now === null) return
    held.current = null
    clearTimeout(now.timer)
    setPending(null)
    void write.current(now.value).catch(() => undefined)
  }, [])

  const start = useCallback(
    (value: T) => {
      flush()
      held.current = { value, timer: setTimeout(flush, UNDO_MS) }
      setPending(value)
    },
    [flush],
  )

  const undo = useCallback(() => {
    const now = held.current
    if (now === null) return
    held.current = null
    clearTimeout(now.timer)
    setPending(null)
  }, [])

  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', hidden)
    addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      removeEventListener('pagehide', flush)
      // Leaving the screen is not Undo.
      flush()
    }
  }, [flush])

  return { pending, start, undo }
}
