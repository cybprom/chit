// Input the way a person gives it: a tap on the control they can see. The point tapped is
// hit-tested first, so a control hidden, covered or still sliding in fails here instead
// of being clicked through a locator. Touch on touch profiles, as DevTools device mode
// and phones send it; mouse otherwise.
import { expect, type Locator, type Page } from '@playwright/test'

type Box = { x: number; y: number; width: number; height: number }

// A person scrolls to a control and taps it once it has stopped moving.
export async function centre(target: Locator): Promise<{ x: number; y: number }> {
  await expect(target).toBeVisible()
  await target.scrollIntoViewIfNeeded()
  let box = await target.boundingBox()
  await expect
    .poll(async () => {
      const last = box
      box = await target.boundingBox()
      return JSON.stringify(box) === JSON.stringify(last)
    }, { intervals: [50] })
    .toBe(true)
  if (box === null) throw new Error('tap: no box')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

// A row a sheet's footer uncovers takes no tap until the footer has stopped and 100ms more
// (DESIGN §3 Keypad); a person sees it land before aiming at it. Every page records when that
// is: the footer's ride ending, or the keypad leaving under reduced motion. Installed by
// fixtures.ts on every context.
export function recordUncovered(): void {
  const w = window as unknown as { __uncovered?: number }
  const until = (ms: number) => {
    w.__uncovered = Math.max(w.__uncovered ?? 0, performance.now() + ms + 100)
  }
  const animate = Element.prototype.animate
  Element.prototype.animate = function (...args: Parameters<Element['animate']>) {
    const made = animate.apply(this, args)
    if (this.matches('[data-sheet-foot]')) until(Number(made.effect?.getComputedTiming().endTime ?? 0))
    return made
  }
  new MutationObserver((changes) => {
    for (const change of changes)
      for (const node of change.removedNodes)
        if (node instanceof Element && node.matches('[data-keypad]') && change.target instanceof Element && change.target.closest('dialog')) until(0)
  }).observe(document, { childList: true, subtree: true })
}

// A margin past the 100ms, for the page's own timer.
const AIMED = 50

export async function tap(page: Page, target: Locator): Promise<void> {
  const { x, y } = await centre(target)
  await page.waitForFunction((margin) => performance.now() > ((window as unknown as { __uncovered?: number }).__uncovered ?? 0) + margin, AIMED)
  const hit = await target.evaluate((el, point) => {
    const top = document.elementFromPoint(point.x, point.y)
    if (top !== null && (top === el || el.contains(top))) return 'hit'
    return `${el.outerHTML.slice(0, 80)} is under ${top?.outerHTML.slice(0, 120) ?? 'nothing'}`
  }, { x, y })
  expect(hit, 'the control is the topmost thing at the point tapped').toBe('hit')
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
}

// A tap that does not wait for anything to stop moving: where the control is now, at once.
export async function tapNow(page: Page, target: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(target)
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await page.touchscreen.tap(x + width / 2, y + height / 2)
  else await page.mouse.click(x + width / 2, y + height / 2)
}

// Typing into a field after tapping it, as a keyboard would.
export async function typeInto(page: Page, field: Locator, text: string): Promise<void> {
  await tap(page, field)
  // WebKit can apply a tap's focus after the tap returns; a person waits for the caret.
  await expect(field).toBeFocused()
  await page.keyboard.type(text)
}

export async function boxOf(target: Locator): Promise<Box> {
  const box = await target.boundingBox()
  if (box === null) throw new Error('no box')
  return box
}

// Watches `target` while `act` runs and for a while after: every frame must match `before`.
export async function expectStill(page: Page, target: Locator, act: () => Promise<void>): Promise<void> {
  const before = await boxOf(target)
  await target.evaluate((el) => {
    const w = window as unknown as { __frames: DOMRect[]; __watch: boolean }
    w.__frames = []
    w.__watch = true
    const tick = () => {
      if (!el.isConnected) w.__frames.push(new DOMRect(Number.NaN, Number.NaN, 0, 0))
      else w.__frames.push(el.getBoundingClientRect())
      if (w.__watch) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await act()
  await page.waitForTimeout(400)
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __frames: DOMRect[]; __watch: boolean }
    w.__watch = false
    return w.__frames.map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }))
  })
  const moved = frames.filter((f) => f.x !== before.x || f.y !== before.y || f.width !== before.width || f.height !== before.height)
  expect(moved, `keypad box stays at ${JSON.stringify(before)} on every frame`).toEqual([])
  expect(await boxOf(target)).toEqual(before)
}

// Tab to the next control. WebKit on macOS skips buttons and links on plain Tab unless
// "Press Tab to highlight each item" is on; Option-Tab is how a Safari keyboard user moves.
export async function tabToNext(page: Page): Promise<void> {
  const webkit = page.context().browser()?.browserType().name() === 'webkit'
  await page.keyboard.press(webkit ? 'Alt+Tab' : 'Tab')
}

// Pointer moves are delivered with the next frame: two, and the last has landed.
const frames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

export type Finger = {
  // Down by `dy` from where it went down, in `steps` moves over `ms`.
  readonly to: (dy: number, options?: { steps?: number; ms?: number }) => Promise<void>
  readonly lift: () => Promise<void>
  // Down by `dy` quickly, in three moves, and lifted: a flick, however loaded the run.
  readonly flick: (dy: number) => Promise<void>
}

// A finger held on `target`, to be moved and lifted with checks between. Touch through CDP on
// Chromium, as touchDrag; on WebKit, which Playwright gives no touch-move, the same pointer events
// from a mouse. Every event is stamped with the time it is sent. `now`: where it is, moving or not.
export async function hold(page: Page, target: Locator, { now = false } = {}): Promise<Finger> {
  const box = now ? await boxOf(target) : null
  const { x, y } = box === null ? await centre(target) : { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const webkit = page.context().browser()?.browserType().name() === 'webkit'
  let at = 0
  if (webkit) {
    await page.mouse.move(x, y)
    await page.mouse.down()
    const to = async (dy: number, { steps = 10, ms = 100 } = {}) => {
      const from = at
      for (let i = 1; i <= steps; i++) {
        await page.waitForTimeout(ms / steps)
        await page.mouse.move(x, y + from + ((dy - from) * i) / steps)
      }
      at = dy
      await frames(page)
    }
    return {
      to,
      lift: () => page.mouse.up(),
      // Mouse events carry no timestamp: no sleeps and no frame wait, or a loaded run is slower
      // than a flick and lifts outside its window.
      flick: async (dy) => {
        for (let i = 1; i <= 3; i++) await page.mouse.move(x, y + at + ((dy - at) * i) / 3)
        at = dy
        await page.mouse.up()
      },
    }
  }
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', to: number | null, ms = Date.now()) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: to === null ? [] : [{ x, y: y + to, id: 1 }], timestamp: ms / 1000 })
  await send('touchStart', 0)
  const to = async (dy: number, { steps = 10, ms = 100 } = {}) => {
    const from = at
    for (let i = 1; i <= steps; i++) {
      await page.waitForTimeout(ms / steps)
      await send('touchMove', from + ((dy - from) * i) / steps)
    }
    at = dy
    await frames(page)
  }
  const lift = async () => {
    await send('touchEnd', null)
    await cdp.detach()
  }
  return {
    to,
    lift,
    // Stamped 15ms apart and lifted 5ms after, however long each send takes.
    flick: async (dy) => {
      const start = Date.now()
      for (let i = 1; i <= 3; i++) await send('touchMove', at + ((dy - at) * i) / 3, start + 15 * i)
      at = dy
      await send('touchEnd', null, start + 50)
      await cdp.detach()
    },
  }
}

// A real finger drag on Chromium: touch events through the browser's input pipeline (CDP),
// so touch-action and pointer events behave as on a phone. Playwright has no touch-move
// input for WebKit, so callers skip it there.
export async function touchDrag(page: Page, target: Locator, dy: number, { steps, ms }: { steps: number; ms: number }): Promise<void> {
  const { x, y } = await centre(target)
  const cdp = await page.context().newCDPSession(page)
  const at = (to: number) => [{ x, y: to, id: 1 }]
  // Each event carries the time the gesture gives it, so the page measures the drag's own
  // speed, not how long each call took to arrive under a loaded run.
  const start = Date.now() / 1000
  const time = (i: number) => start + (i * ms) / steps / 1000
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(y), timestamp: time(0) })
  for (let i = 1; i <= steps; i++) {
    await page.waitForTimeout(ms / steps)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(y + (dy * i) / steps), timestamp: time(i) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: time(steps) })
  await cdp.detach()
}
