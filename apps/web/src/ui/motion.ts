// The only place script animates (ADR-0025). Durations are the tokens in theme.css. Under
// reduced motion, or where the browser cannot, it returns null and the change shows at once.
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
// The build may write 250ms as .25s.
const milliseconds = (name: string): number => {
  const value = token(name)
  return Number.parseFloat(value) * (value.endsWith('ms') ? 1 : 1000)
}

type Timing = { readonly duration: `--duration-${string}`; readonly delay?: number; readonly ease?: `--ease-${string}` }

function play(element: Element, keyframes: Keyframe[], { duration, delay = 0, ease = '--ease-spring' }: Timing): Animation | null {
  if (reducedMotion()) return null
  try {
    return element.animate(keyframes, { duration: milliseconds(duration), delay, easing: token(ease), fill: 'both' })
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
