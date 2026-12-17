// The only place script animates (ADR-0025). Durations are the tokens in theme.css. Under
// reduced motion, or where the browser cannot, it returns null and the change shows at once.
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
// The build may write 250ms as .25s.
const milliseconds = (name: string): number => {
  const value = token(name)
  return Number.parseFloat(value) * (value.endsWith('ms') ? 1 : 1000)
}

// `on`: a pseudo-element. `reduced`: a fade that runs under reduced motion, as nothing else does.
type Timing = { readonly duration: `--duration-${string}`; readonly delay?: number; readonly ease?: `--ease-${string}`; readonly on?: string; readonly reduced?: boolean }

function play(element: Element, keyframes: Keyframe[], { duration, delay = 0, ease = '--ease-spring', on, reduced = false }: Timing): Animation | null {
  if (reducedMotion() && !reduced) return null
  try {
    return element.animate(keyframes, { duration: milliseconds(duration), delay, easing: token(ease), fill: 'both', ...(on !== undefined && { pseudoElement: on }) })
  } catch {
    return null
  }
}

// A column of digits, from `left` digits below its place up to it; `turn` is its turn from the right.
export const rollUp = (column: Element, left: number, turn: number): Animation | null =>
  play(column, [{ transform: `translateY(${left * 100}%)` }, { transform: 'translateY(0)' }], { duration: '--duration-roll', delay: turn * milliseconds('--stagger-column') })

export const slide = (element: Element, from: number, to: number, turn: number): Animation | null =>
  play(element, [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: '--duration-roll', delay: turn * milliseconds('--stagger-column') })

// Content that takes another's place: the old is already gone. Not on the spring, which is
// three-quarters done in its first third: a fade on it is over before it is seen.
export const fadeIn = (element: Element): void =>
  void play(element, [{ opacity: 0, filter: 'blur(4px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: '--duration-label', ease: '--ease-release' })?.finished.then(
    (shown) => shown.cancel(),
    () => undefined,
  )

// Where a transform has an element right now, in px.
export function offsetOf(element: Element): { x: number; y: number } {
  const { m41, m42 } = new DOMMatrixReadOnly(getComputedStyle(element).transform)
  return { x: m41, y: m42 }
}

// One edge sweeping left to right across `row`, uncovering each part as it reaches it. Parts
// are clipped, not the row: a clip takes away taps, and the pill's button must work throughout.
export function drawAcross(row: Element, parts: Iterable<Element>): void {
  const whole = row.getBoundingClientRect()
  for (const part of parts) {
    const right = part.getBoundingClientRect().right - whole.left
    play(part, [{ clipPath: `inset(0 ${right}px 0 0)` }, { clipPath: `inset(0 ${right - whole.width}px 0 0)` }], { duration: '--duration-draw' })?.finished.then(
      (drawn) => drawn.cancel(),
      () => undefined,
    )
  }
}

// Released at its end, so nothing is left holding a style.
const once = (motion: Animation | null): void =>
  void motion?.finished.then(
    () => motion.cancel(),
    () => undefined,
  )
const FADE_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }]

// The plan's count (DESIGN §3 Motion 2): the old figure is struck, the new one drops in, then
// the rows arrive one by one, the sixth bringing the rest.
export function simplify(count: Element, rows: readonly Element[]): void {
  const [now, strike] = [count.querySelector('[data-count="now"]'), count.querySelector('[data-strike]')]
  if (now === null || strike === null) return
  once(play(strike, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: '--duration-strike', ease: '--ease-release' }))
  const struck = milliseconds('--duration-strike')
  once(play(now, [{ transform: 'translateY(-100%)' }, { transform: 'translateY(0)' }], { duration: '--duration-arrive', delay: struck }))
  once(play(now, FADE_IN, { duration: '--duration-arrive', delay: struck, ease: '--ease-release' }))
  const dropped = struck + milliseconds('--duration-arrive')
  for (const [i, row] of rows.entries()) once(play(row, FADE_IN, { duration: '--duration-arrive', delay: dropped + Math.min(i, 5) * milliseconds('--stagger-item'), ease: '--ease-release' }))
}

export type Cards = { readonly chosen: Element; readonly others: readonly Element[]; readonly before: Element | null }

// How much of an element its scroller hides, above and below: a captured element is drawn
// outside its scroller, so what was hidden has to be clipped again. More than its height when it
// is out of sight altogether, so that its edge stays at the scroller's while it moves.
function hidden(element: Element): { top: number; bottom: number; height: number } {
  const box = element.getBoundingClientRect()
  const view = element.closest('[data-scroller]')?.getBoundingClientRect() ?? box
  return { top: Math.max(0, view.top - box.top), bottom: Math.max(0, box.bottom - view.bottom), height: box.height }
}

// Choosing a version (DESIGN §3 Motion 3): `change` opens the expense's screen; its
// `[data-grows]` grows out of the chosen card while the others leave. `change` always runs,
// says whether it did open it, and the new screen is real before anything moves.
export function growInto({ chosen, others, before }: Cards, change: () => boolean): void {
  const grown = () => document.querySelector<HTMLElement>('[data-grows]')
  if (reducedMotion() || typeof document.startViewTransition !== 'function') {
    // A microtask: still before the next paint, and outside React's commit.
    queueMicrotask(() => {
      if (!change()) return
      const screen = grown()
      if (reducedMotion() && screen !== null) once(play(screen, FADE_IN, { duration: '--duration-reduced', ease: '--ease-release', reduced: true }))
    })
    return
  }

  const named = new Set<HTMLElement>()
  const name = (element: Element | null, as: string) => {
    if (!(element instanceof HTMLElement)) return
    named.add(element)
    element.style.setProperty('view-transition-name', as)
  }
  const leaving = others.map((card, i) => {
    const box = card.getBoundingClientRect()
    const column = card.parentElement?.getBoundingClientRect() ?? box
    const right = box.left + box.width / 2 > column.left + column.width / 2
    name(card, `other-${i}`)
    return { as: `other-${i}`, cut: hidden(card), by: right ? innerWidth - box.left : -box.right }
  })
  name(before, 'before')
  name(chosen, 'chosen')
  const was = hidden(chosen)
  const folded = before === null ? null : hidden(before)

  let changing = false
  const transition = document.startViewTransition(() => {
    changing = true
    const opened = change()
    changing = false
    if (opened) name(grown(), 'chosen')
    else transition.skipTransition()
  })
  // Held until the end and then let go, or they would take hold of the next one's groups.
  const ours: (Animation | null)[] = []
  const part = (on: string, keyframes: Keyframe[], ease?: `--ease-${string}`) => void ours.push(play(document.documentElement, keyframes, { duration: '--duration-screen', on: `::view-transition-${on}`, ...(ease && { ease }) }))
  const group = (as: string, keyframes: Keyframe[]) => part(`group(${as})`, keyframes)
  transition.ready.then(
    () => {
      const screen = grown()
      if (screen !== null) {
        const is = hidden(screen)
        group('chosen', [
          { clipPath: `inset(${was.top}px 0 ${was.bottom}px 0 round ${token('--radius-row')})`, backgroundColor: token('--color-surface') },
          { clipPath: `inset(${is.top}px 0 ${is.bottom}px 0 round 0px)`, backgroundColor: token('--color-page') },
        ])
        // One after the other, so the two sets of words are never read through each other.
        part('old(chosen)', [{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], '--ease-release')
        part('new(chosen)', [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], '--ease-release')
      }
      for (const { as, cut, by } of leaving) {
        const clipPath = `inset(${cut.top}px 0 ${cut.bottom}px 0)`
        group(as, [{ clipPath, translate: '0' }, { clipPath, translate: `${by}px` }])
      }
      if (folded !== null) group('before', [{ clipPath: `inset(${folded.top}px 0 ${folded.bottom}px 0)` }, { clipPath: `inset(${folded.top}px 0 ${folded.height - folded.top}px 0)` }])
    },
    () => undefined,
  )

  // A touch, or going anywhere else, ends it at once: the browser's picture of what moves
  // takes no taps, and its own back-swipe must never run under ours.
  const end = () => {
    if (!changing) transition.skipTransition()
  }
  addEventListener('pointerdown', end, { capture: true })
  addEventListener('popstate', end)
  const clear = () => {
    for (const motion of ours) motion?.cancel()
    for (const element of named) element.style.removeProperty('view-transition-name')
    removeEventListener('pointerdown', end, { capture: true })
    removeEventListener('popstate', end)
  }
  transition.finished.then(clear, clear)
}
