// The released sheet (DESIGN §3 Motion 8, ADR-0025): the app's critically damped spring, started
// at the finger's speed, as a linear() easing. Pure, so it can be tested without a browser.

// ω times the duration: the value at which this spring is --ease-spring.
export const SETTLE = 9.25

// Faster than SETTLE it would pass its end; away from its end it would first go the wrong way.
const capped = (speed: number): number => (Number.isNaN(speed) ? 0 : Math.min(Math.max(speed, 0), SETTLE))

// Progress at `s` of the way through, setting off at `speed` (progress per whole duration).
export function springAt(s: number, speed: number): number {
  if (s <= 0) return 0
  if (s >= 1) return 1
  return 1 - (1 + (SETTLE - capped(speed)) * s) * Math.exp(-SETTLE * s)
}

// Closer together at the start, where it moves most.
const STOPS = 24
export function springEasing(speed: number): string {
  const points: string[] = []
  for (let i = 1; i < STOPS; i++) {
    const s = (i / STOPS) ** 1.5
    points.push(`${springAt(s, speed).toFixed(4)} ${(s * 100).toFixed(2)}%`)
  }
  return `linear(0, ${points.join(', ')}, 1)`
}

// Above its top the sheet gives a third of the finger's distance, 24 at most.
const GIVE = 24
export const give = (dy: number): number => (dy >= 0 ? dy : Math.max(-GIVE, dy / 3))

// Today's thresholds (local choices, DESIGN §10): past a third of the height, or a flick down.
const CLOSE_AT = 1 / 3
const FLICK = 0.5 // px per ms
const FLICK_WINDOW = 100 // ms: an older movement is not a flick

export type Release = {
  readonly dy: number // where the sheet is, down from open, in px
  readonly height: number
  readonly speed: number // the finger's last speed, px per ms, down positive
  readonly since: number // ms since that movement
  readonly cancelled: boolean
  readonly duration: number // ms the spring takes
}

// Where it goes, and its starting speed in progress per spring.
export function release({ dy, height, speed, since, cancelled, duration }: Release): { to: 'open' | 'closed'; speed: number } {
  const recent = since < FLICK_WINDOW ? speed : 0
  const closes = !cancelled && (dy > height * CLOSE_AT || recent > FLICK)
  const left = (closes ? height : 0) - dy
  return { to: closes ? 'closed' : 'open', speed: left === 0 ? 0 : capped((recent * duration) / left) }
}
