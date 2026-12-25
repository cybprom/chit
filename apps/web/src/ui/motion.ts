import type { Opening } from '../route.ts'
import { onLift, onPress } from './at-rest.ts'
import { type Release, release, springEasing } from './spring.ts'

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

// What changing words move, or a card makes room for (DESIGN §3 Motion 16): a part slides from
// where it was, or moves its height, on the sheet's curve. Running ones are settled first, so
// where each is now can be read without them.
const SHIFT = 'shift'
export function settleShifts(parts: Iterable<Element>): void {
  for (const part of parts) for (const motion of part.getAnimations()) if (motion.id === SHIFT) motion.cancel()
}
export function shift(part: Element, change: { readonly by: { x: number; y: number } } | { readonly height: { from: number; to: number } }): void {
  const timing = { duration: '--duration-sheet-open', ease: '--ease-sheet' } as const
  const motion =
    'by' in change
      ? play(part, [{ translate: `${change.by.x}px ${change.by.y}px` }, { translate: '0 0' }], timing)
      : play(part, [{ height: `${change.height.from}px`, overflow: 'clip' }, { height: `${change.height.to}px`, overflow: 'clip' }], timing)
  if (motion !== null) motion.id = SHIFT
  once(motion)
}

// A sheet's running total and Done ride down with the keypad as it goes, from `by` above where
// they now are, on the keypad's own curve (DESIGN §3 Motion, Keypad). How long it takes: 0
// under reduced motion.
// A field taking input again before it is over (moving from one to the next) settles it.
export function rideDown(part: Element, by: number): { readonly ms: number; readonly settle: () => void } {
  const motion = play(part, [{ translate: `0 ${-by}px` }, { translate: '0 0' }], { duration: '--duration-sheet-close', ease: '--ease-close' })
  once(motion)
  return { ms: motion === null ? 0 : milliseconds('--duration-sheet-close'), settle: () => motion?.cancel() }
}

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

type Name = (element: Element | null, as: string) => void
type Part = (on: string, keyframes: Keyframe[], ease?: `--ease-${string}`) => void

// The change of screen now on its way: whether the new screen is still to be drawn, and how to end it.
let running: { waiting: boolean; stop: () => void } | undefined

// One View Transition under ADR-0025's conditions. `was` names what is on screen; `change` draws
// the new screen and always runs; `is` names its parts, or says there is nothing to move to;
// `move` says how they get there. Whatever else starts, or any touch, ends it.
function changeScreen({ was, change, is, move }: { was: (name: Name) => void; change: () => boolean; is: (name: Name) => boolean; move: (part: Part) => void }): void {
  running?.stop()
  const named = new Set<HTMLElement>()
  const name: Name = (element, as) => {
    if (!(element instanceof HTMLElement)) return
    named.add(element)
    element.style.setProperty('view-transition-name', as)
  }
  was(name)

  let changing = false
  let ended = false
  const transition = document.startViewTransition(() => {
    changing = true
    const opened = change()
    changing = false
    self.waiting = false
    if (ended || !opened || !is(name)) transition.skipTransition()
  })
  // Held until the end and then let go, or they would take hold of the next one's groups.
  const ours: (Animation | null)[] = []
  transition.ready.then(
    () => {
      if (!ended) move((on, keyframes, ease) => void ours.push(play(document.documentElement, keyframes, { duration: '--duration-screen', on: `::view-transition-${on}`, ...(ease && { ease }) })))
    },
    () => undefined,
  )

  // A touch, or going anywhere else, ends it at once: the browser's picture of what moves
  // takes no taps, and its own back-swipe must never run under ours.
  const end = () => {
    if (changing) return
    ended = true
    transition.skipTransition()
  }
  const clear = () => {
    for (const motion of ours) motion?.cancel()
    for (const element of named) element.style.removeProperty('view-transition-name')
    removeEventListener('pointerdown', end, { capture: true })
    removeEventListener('popstate', end)
    if (running === self) running = undefined
  }
  const self = {
    waiting: true,
    stop: () => {
      end()
      clear()
    },
  }
  running = self
  addEventListener('pointerdown', end, { capture: true })
  addEventListener('popstate', end)
  transition.finished.then(clear, clear)
}

// A line through a removed amount (DESIGN §3 Motion 13), drawn left to right, or back out the
// way it came. From wherever it is, if it was already on its way. Null under reduced motion.
export function strike(line: Element, on: boolean): Animation | null {
  const now = Number.parseFloat(getComputedStyle(line).scale)
  const from = Number.isNaN(now) ? (on ? 0 : 1) : now
  for (const motion of line.getAnimations()) motion.cancel()
  const motion = play(line, [{ scale: `${from} 1` }, { scale: `${on ? 1 : 0} 1` }], { duration: '--duration-strike', ease: '--ease-release' })
  // Drawn out, it holds at nothing until the line is taken away: cancelled, it would rest drawn
  // for a frame before React removes it.
  if (on) once(motion)
  return motion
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

  const leaving = others.map((card, i) => {
    const box = card.getBoundingClientRect()
    const column = card.parentElement?.getBoundingClientRect() ?? box
    const right = box.left + box.width / 2 > column.left + column.width / 2
    return { card, as: `other-${i}`, cut: hidden(card), by: right ? innerWidth - box.left : -box.right }
  })
  const was = hidden(chosen)
  const folded = before === null ? null : hidden(before)
  changeScreen({
    was: (name) => {
      for (const { card, as } of leaving) name(card, as)
      name(before, 'before')
      name(chosen, 'chosen')
    },
    change,
    is: (name) => {
      name(grown(), 'chosen')
      return true
    },
    move: (part) => {
      const screen = grown()
      if (screen !== null) {
        const is = hidden(screen)
        part('group(chosen)', [
          { clipPath: `inset(${was.top}px 0 ${was.bottom}px 0 round ${token('--radius-row')})`, backgroundColor: token('--color-surface') },
          { clipPath: `inset(${is.top}px 0 ${is.bottom}px 0 round 0px)`, backgroundColor: token('--color-page') },
        ])
        // One after the other, so the two sets of words are never read through each other.
        part('old(chosen)', [{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], '--ease-release')
        part('new(chosen)', [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], '--ease-release')
      }
      for (const { as, cut, by } of leaving) {
        const clipPath = `inset(${cut.top}px 0 ${cut.bottom}px 0)`
        part(`group(${as})`, [{ clipPath, translate: '0' }, { clipPath, translate: `${by}px` }])
      }
      if (folded !== null) part('group(before)', [{ clipPath: `inset(${folded.top}px 0 ${folded.bottom}px 0)` }, { clipPath: `inset(${folded.top}px 0 ${folded.height - folded.top}px 0)` }])
    },
  })
}

// What you sent travels (DESIGN §3 Motion 11): `change` opens the balance, where the card of the
// claim just written grows out of the plan's Your move card. Under reduced motion the balance's
// content fades in. The claim is already written, and `change` always runs.
export function carry(card: Element, claim: string, change: () => void): void {
  const waiting = () => document.querySelector(`main [data-claim="${CSS.escape(claim)}"]`)
  if (reducedMotion() || typeof document.startViewTransition !== 'function') {
    change()
    const screen = document.querySelector('main [data-scroller]')
    if (reducedMotion() && screen !== null) once(play(screen, FADE_IN, { duration: '--duration-reduced', ease: '--ease-release', reduced: true }))
    return
  }
  const was = hidden(card)
  changeScreen({
    was: (name) => name(card, 'sent'),
    change: () => {
      change()
      return true
    },
    is: (name) => {
      const found = waiting()
      name(found, 'sent')
      return found !== null
    },
    move: (part) => {
      const found = waiting()
      if (found === null) return
      const is = hidden(found)
      part('group(sent)', [
        { clipPath: `inset(${was.top}px 0 ${was.bottom}px 0 round ${token('--radius-move-card')})` },
        { clipPath: `inset(${is.top}px 0 ${is.bottom}px 0 round ${token('--radius-row')})` },
      ])
      // One after the other, as a chosen version's: two cards' words are never read through each other.
      part('old(sent)', [{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], '--ease-release')
      part('new(sent)', [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], '--ease-release')
    },
  })
}

// How words sit in their box: what the scroller hides of it, the size of their type, how far down
// the first line starts, and how long they are when they are whole on one line.
function setting(element: Element) {
  const range = document.createRange()
  range.selectNodeContents(element)
  // The words only: a line struck through them is not a line of them.
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let last: Node | null = null
  for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) last = text
  if (last !== null) range.setEndAfter(last)
  const lines = range.getClientRects()
  const line = lines[0] ?? element.getBoundingClientRect()
  const whole = lines.length === 1 && element.scrollWidth <= Math.ceil(element.getBoundingClientRect().width)
  return { ...hidden(element), size: Number.parseFloat(getComputedStyle(element).fontSize), down: line.top - element.getBoundingClientRect().top, long: whole ? line.width : null }
}

// Opening a row (DESIGN §3 Motion 5): its name, and an expense's amount, grow into the new
// screen's, and back. Only the new words are drawn, as long as the old at first: the two are set
// at different weights, and over each other read as a figure with a digit too many. They keep
// their shape, scaled alike both ways, with the first line where it was. False, with nothing done, when there is nothing
// to grow; otherwise `change` draws the new screen.
export function growRow({ row, opens, amount }: Opening, change: () => void): boolean {
  const pairs = [{ as: 'name', across: '0' }, ...(amount ? [{ as: 'amount', across: '-100vw' }] : [])]
  const inRow = (): (Element | null)[] => {
    const link = [...document.querySelectorAll('main a')].find((a) => a.getAttribute('href') === row && a.closest('[inert]') === null)
    return pairs.map(({ as }) => link?.querySelector(`[data-${as}]`) ?? null)
  }
  const onScreen = (): (Element | null)[] => pairs.map(({ as }) => document.querySelector(as === 'name' ? 'main [data-title]' : 'main [data-figure]'))
  const from = opens ? inRow() : onScreen()
  const to = opens ? onScreen : inRow
  // Two taps in one frame: the second has nowhere to grow from that anyone has seen.
  const waiting = running?.waiting === true
  if (waiting || reducedMotion() || typeof document.startViewTransition !== 'function' || from.includes(null)) return false

  const were = from.map((element) => element && setting(element))
  changeScreen({
    was: (name) => {
      for (const [i, { as }] of pairs.entries()) name(from[i] ?? null, as)
    },
    change: () => {
      change()
      return true
    },
    is: (name) => {
      const found = to()
      if (found.includes(null)) return false
      for (const [i, { as }] of pairs.entries()) name(found[i] ?? null, as)
      return true
    },
    move: (part) => {
      const found = to()
      for (const [i, { as, across }] of pairs.entries()) {
        const [was, element] = [were[i], found[i]]
        if (!was || !element) continue
        const is = setting(element)
        const by = was.long !== null && is.long !== null ? was.long / is.long : was.size / is.size
        part(`group(${as})`, [{ clipPath: `inset(${was.top}px ${across} ${was.bottom}px ${across})` }, { clipPath: `inset(${is.top}px ${across} ${is.bottom}px ${across})` }])
        part(`new(${as})`, [{ transform: `translateY(${was.down - is.down * by}px) scale(${by})` }, { transform: 'translateY(0) scale(1)' }])
        part(`old(${as})`, [{ opacity: 0 }, { opacity: 0 }])
      }
    },
  })
  return true
}

// A typed digit enters from below, uncovered as it rises into its line (DESIGN §3 Motion 7).
export const typeIn = (digit: Element): void =>
  once(play(digit, [{ transform: 'translateY(100%)', clipPath: 'inset(0 0 100% 0)' }, { transform: 'translateY(0)', clipPath: 'inset(0 0 0% 0)' }], { duration: '--duration-digit' }))

// A person toggled in a split: their circle pops to 108% and back, once (DESIGN §3 Motion 7).
export const pop = (circle: Element | null): void => {
  if (circle !== null) once(play(circle, [{ scale: 1 }, { scale: 1.08 }, { scale: 1 }], { duration: '--duration-pop' }))
}

// Groups a move brings appear one after another, at least --stagger-item apart, however close
// together they land; the sixth brings any more with it (DESIGN §3 Motion 10).
let lastAppeared = Number.NEGATIVE_INFINITY
export function appearInTurn(rows: readonly Element[]): void {
  const gap = milliseconds('--stagger-item')
  // On the animations' own timeline, so the gap holds to the frame.
  const now = Number(document.timeline.currentTime ?? performance.now())
  const first = Math.max(now, lastAppeared + gap)
  for (const [i, row] of rows.entries()) {
    const at = first + Math.min(i, 5) * gap
    const motion = play(row, FADE_IN, { duration: '--duration-arrive', ease: '--ease-release' })
    if (motion !== null) motion.startTime = at
    once(motion)
    lastAppeared = at
  }
}

// A sheet changes (DESIGN §3 Motion 14): it moves from the height it had to the one its new content
// gives it, on the sheet's curve. Max height too, as a step can change it. Under reduced motion, at once.
let resizing: Animation | null = null
export function resizeSheet(sheet: Element, from: number, to: number): void {
  resizing?.cancel()
  resizing = Math.abs(from - to) < 1 ? null : play(sheet, [{ height: `${from}px`, maxHeight: 'none' }, { height: `${to}px`, maxHeight: 'none' }], { duration: '--duration-sheet-open', ease: '--ease-sheet' })
  once(resizing)
}
// Its height now, without a resize still running.
export function sheetHeight(sheet: Element): number {
  const height = sheet.getBoundingClientRect().height
  resizing?.cancel()
  resizing = null
  return height
}

// A step: the new content comes in from one side as a picture of the old leaves by the other, with
// the height. `leaving` is that picture, inert; it goes at the end. Reduced motion: a 120ms crossfade.
let stepping: { motions: (Animation | null)[]; leaving: Element } | undefined
export function stepSheet(sheet: Element, entering: Element, leaving: Element, forward: boolean): void {
  endStep()
  const reduced = reducedMotion()
  const timing = reduced ? ({ duration: '--duration-reduced', ease: '--ease-release', reduced: true } as const) : ({ duration: '--duration-sheet-open', ease: '--ease-sheet' } as const)
  // To and from the sheet's own edges, past its padding: by their own width they would stop
  // short, a strip still showing through the curve's long tail.
  const frame = sheet.getBoundingClientRect()
  const [now, was] = [entering.getBoundingClientRect(), leaving.getBoundingClientRect()]
  const from = forward ? frame.right - now.left : frame.left - now.right
  const to = forward ? frame.left - was.right : frame.right - was.left
  const motions = reduced
    ? [play(entering, FADE_IN, timing), play(leaving, [{ opacity: 1 }, { opacity: 0 }], timing)]
    : [play(entering, [{ transform: `translateX(${from}px)` }, { transform: 'translateX(0)' }], timing), play(leaving, [{ transform: 'translateX(0)' }, { transform: `translateX(${to}px)` }], timing)]
  const self = { motions, leaving }
  stepping = self
  const [first] = motions
  if (first === null || first === undefined) {
    endStep()
    return
  }
  first.finished.then(
    () => stepping === self && endStep(),
    () => undefined,
  )
}
export function endStep(): void {
  if (stepping === undefined) return
  for (const motion of stepping.motions) motion?.cancel()
  stepping.leaving.remove()
  stepping = undefined
}

// A sheet under a finger, let go, and caught (DESIGN §3 Motion 8). While held it is placed by
// hand, the scrim and the screen behind as far open as it is; let go, all three spring together.
const behind = (): HTMLElement | null => document.getElementById('root')
let sprung: { sheet: HTMLElement; motions: (Animation | null)[] } | undefined
// Held to their end, so they are let go with the sheet.
const fades: (Animation | null)[] = []

// How dim the screen behind an open sheet is: the utility's own value.
function dimmed(): number {
  const probe = document.createElement('span')
  probe.className = 'behind-sheet'
  document.body.append(probe)
  const opacity = Number(getComputedStyle(probe).opacity)
  probe.remove()
  return opacity
}
// 1 open, 0 closed.
const scrimAt = (shown: number) => ({
  colour: `color-mix(in srgb, ${token('--color-scrim')} ${(shown * 100).toFixed(2)}%, ${token('--color-page')})`,
  opacity: String(1 - (1 - dimmed()) * shown),
})
const shownAt = (sheet: HTMLElement, offset: number): number => 1 - Math.min(Math.max(offset / sheet.offsetHeight, 0), 1)

// Where a sheet is right now, px down from open.
const placeOf = (sheet: HTMLElement): number => Number.parseFloat(getComputedStyle(sheet).translate.split(' ')[1] ?? '0') || 0

export function holdSheet(sheet: HTMLElement, offset: number): void {
  document.documentElement.dataset.sheetHeld = ''
  sheet.dataset.dragging = ''
  sheet.style.translate = `0 ${offset}px`
  const { colour, opacity } = scrimAt(shownAt(sheet, offset))
  document.documentElement.style.backgroundColor = colour
  behind()?.style.setProperty('opacity', opacity)
}

// Stops a sheet that is springing where it is, held; null when none is.
export function catchSheet(sheet: HTMLElement): number | null {
  if (sprung?.sheet !== sheet) return null
  const offset = placeOf(sheet)
  for (const motion of sprung.motions) motion?.cancel()
  sprung = undefined
  holdSheet(sheet, offset)
  return offset
}

// Back to the stylesheet: nothing held, nothing springing; `also`, more for it to take over. With
// transitions held off until it has: WebKit would run one from the hand-set value.
export function restSheet(sheet: HTMLElement | null, also: () => void = () => undefined): void {
  const html = document.documentElement
  const screen = behind()
  html.dataset.sheetHeld = ''
  if (sheet !== null) sheet.dataset.dragging = ''
  if (sprung !== undefined && (sheet === null || sprung.sheet === sheet)) {
    for (const motion of sprung.motions) motion?.cancel()
    sprung = undefined
  }
  for (const fade of fades.splice(0)) fade?.cancel()
  sheet?.style.removeProperty('translate')
  html.style.removeProperty('background-color')
  screen?.style.removeProperty('opacity')
  also()
  void getComputedStyle(html).backgroundColor
  if (screen !== null) void getComputedStyle(screen).opacity
  if (sheet !== null) void getComputedStyle(sheet).translate
  delete html.dataset.sheetHeld
  if (sheet !== null) delete sheet.dataset.dragging
}

// Let go: open or closed by today's thresholds, setting off at the finger's speed. `arrived`
// says whether it got there uncaught; null under reduced motion, where it is there at once.
export function letGo(sheet: HTMLElement, finger: Pick<Release, 'speed' | 'since' | 'cancelled'>): { to: 'open' | 'closed'; arrived: Promise<boolean> | null } {
  const from = placeOf(sheet)
  const height = sheet.offsetHeight
  const duration = milliseconds('--duration-sheet-open')
  const { to, speed } = release({ ...finger, dy: from, height, duration })
  if (reducedMotion()) return { to, arrived: null }
  const end = to === 'open' ? 0 : height
  const timing = { duration, easing: springEasing(speed), fill: 'both' } as const
  const { colour, opacity } = scrimAt(to === 'open' ? 1 : 0)
  const moving = sheet.animate([{ translate: `0 ${from}px` }, { translate: `0 ${end}px` }], timing)
  sprung = { sheet, motions: [moving, document.documentElement.animate([{ backgroundColor: colour }], timing), behind()?.animate([{ opacity }], timing) ?? null] }
  return {
    to,
    arrived: moving.finished.then(
      () => sprung?.sheet === sheet,
      () => false,
    ),
  }
}

// Closed by a tap, the scrim fades as the sheet slides away, from wherever it is.
export function fadeScrim(): void {
  const { colour, opacity } = scrimAt(0)
  fades.push(play(document.documentElement, [{ backgroundColor: colour }], { duration: '--duration-scrim', ease: '--ease-release' }))
  const screen = behind()
  if (screen !== null) fades.push(play(screen, [{ opacity }], { duration: '--duration-scrim', ease: '--ease-release' }))
}

// Rows still opening. They stop while a finger is down, so that none moves from under it.
const opening = new Set<Animation>()
onPress(() => {
  for (const motion of opening) {
    // A pause alone waits for the next frame, one step too late.
    const { currentTime } = motion
    motion.pause()
    motion.currentTime = currentTime
  }
})
onLift(() => {
  for (const motion of opening) motion.play()
})
let growing: { list: Element; motion: Animation } | undefined

// Arrivals (DESIGN §3 Motion 6). A row from another phone opens its height and slides in from
// under the one above, all that came together at once; `was` is the list's height before them.
// A row of one's own fades in. Nothing to open in reduced motion: every row fades.
export function arrive(list: Element, was: number, { own, others }: { readonly own: readonly Element[]; readonly others: readonly Element[] }): void {
  const reduced = reducedMotion()
  const fade = (row: Element) => once(play(row, FADE_IN, { duration: reduced ? '--duration-reduced' : '--duration-arrive', ease: '--ease-release', reduced: true }))
  for (const row of own) fade(row)
  if (reduced) for (const row of others) fade(row)
  if (reduced || others.length === 0) return

  const open = (element: Element, keyframes: Keyframe[]): Animation | null => {
    const motion = play(element, keyframes, { duration: '--duration-expand' })
    if (motion === null) return null
    opening.add(motion)
    const done = () => {
      opening.delete(motion)
      motion.cancel()
    }
    motion.finished.then(done, () => opening.delete(motion))
    return motion
  }
  // More arriving in the middle goes on from the height on screen. A row's own height is never
  // animated, only the room it is given, so the list's full height can be read at any time.
  const from = growing?.list === list && opening.has(growing.motion) ? list.getBoundingClientRect().height : was
  if (growing?.list === list) growing.motion.cancel()
  const full = [...list.children].reduce((sum, row) => sum + row.getBoundingClientRect().height, 0)
  const motion = open(list, [{ height: `${from}px` }, { height: `${full}px` }])
  growing = motion === null ? undefined : { list, motion }
  for (const row of others) {
    const { height } = row.getBoundingClientRect()
    open(row, [
      { marginBottom: `${-height}px`, transform: `translateY(${-height}px)`, clipPath: `inset(${height}px 0 0 0)` },
      { marginBottom: '0px', transform: 'translateY(0)', clipPath: 'inset(0px 0 0 0)' },
    ])
  }
}
