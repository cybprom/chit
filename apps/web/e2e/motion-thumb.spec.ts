// Things under the thumb (DESIGN §3 Motion 7–10, ADR-0025): sheets that follow a finger and
// spring, keys that dip, digits that enter, circles that pop, dots that wave, groups that arrive.
import { expect, type Locator, type Page } from '@playwright/test'
import { springEasing } from '../src/ui/spring.ts'
import { test } from './fixtures.ts'
import { motionDuring, offReduced, played, slowed } from './motion.ts'
import { LISBON, ready, seed } from './seed.ts'
import { boxOf, hold, tap, tapNow, typeInto } from './touch.ts'

const sheet = (page: Page) => page.getByRole('dialog')
const handle = (page: Page) => sheet(page).locator('[data-sheet-handle]')
const top = async (target: Locator) => (await boxOf(target)).y
const opacity = (page: Page) => page.locator('#root').evaluate((el) => Number(getComputedStyle(el).opacity))

async function settled(target: Locator): Promise<void> {
  await expect(target).toBeVisible()
  await expect(target).toHaveCSS('translate', 'none')
}

// The add form's When sheet, open and still.
async function openWhen(page: Page): Promise<void> {
  await seed(page, LISBON)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
  await page.locator('main li button', { hasText: /^When/ }).click()
  await settled(sheet(page))
  await expect.poll(() => opacity(page)).toBe(0.45)
}

// Each frame while `act` runs, until the sheet is gone or has been still for a while: its top, the
// screen behind's opacity, and the easing of what moves it.
type Frame = { y: number | null; dim: number; easing: string | null }
async function framesDuring(page: Page, act: () => Promise<void>): Promise<Frame[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[]; __done: boolean }
    w.__frames = []
    w.__done = false
    const root = document.getElementById('root')
    const tick = () => {
      const dialog = document.querySelector('dialog[open]')
      const motion = dialog?.getAnimations().find((a) => !(a instanceof CSSTransition))
      w.__frames.push({
        y: dialog === null || dialog === undefined ? null : dialog.getBoundingClientRect().y,
        dim: root === null ? 1 : Number(getComputedStyle(root).opacity),
        easing: motion === undefined ? null : String((motion.effect as KeyframeEffect).getTiming().easing),
      })
      const last = w.__frames.slice(-20)
      const still = last.length === 20 && last.every((f) => f.y === last[0]?.y && f.easing === null)
      if (dialog !== null && !still) requestAnimationFrame(tick)
      else w.__done = true
    }
    requestAnimationFrame(tick)
  })
  await act()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __done: boolean }).__done), { timeout: 10_000 }).toBe(true)
  return page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames)
}
const tops = (frames: Frame[]) => frames.flatMap((f) => (f.y === null ? [] : [f.y]))
// Its first value after 0, however the browser writes it back.
const firstStop = (easing: string) => Number(/^linear\(\s*0(?:\.0+)?(?:\s+0%)?\s*,\s*([\d.]+)/.exec(easing)?.[1] ?? Number.NaN)

test.describe('a sheet under the thumb (DESIGN §3 Motion 8)', () => {
  test('stays exactly under the finger, gives a third above its top, 24 at most, and the scrim follows', async ({ page }) => {
    await openWhen(page)
    const open = await top(sheet(page))
    const finger = await hold(page, handle(page))
    await finger.to(100)
    expect(await top(sheet(page))).toBeCloseTo(open + 100, 0)
    const dim = await opacity(page)
    expect(dim).toBeGreaterThan(0.45)
    expect(dim).toBeLessThan(1)
    await finger.to(150)
    expect(await top(sheet(page))).toBeCloseTo(open + 150, 0)
    expect(await opacity(page)).toBeGreaterThan(dim)
    await finger.to(-60, { steps: 20, ms: 1000 })
    expect(await top(sheet(page))).toBeCloseTo(open - 20, 0)
    expect(await opacity(page)).toBe(0.45)
    await finger.to(-300, { steps: 20, ms: 1000 })
    expect(await top(sheet(page))).toBeCloseTo(open - 24, 0)
    await finger.to(-30, { steps: 20, ms: 1000 })
    await finger.lift()
    await settled(sheet(page))
    expect(await top(sheet(page))).toBeCloseTo(open, 0)
    await expect.poll(() => opacity(page)).toBe(0.45)
  })

  test('let go short of closing, it springs back without passing open, and still works', async ({ page }) => {
    await openWhen(page)
    const open = await top(sheet(page))
    const finger = await hold(page, handle(page))
    await finger.to(80, { steps: 20, ms: 800 })
    const frames = await framesDuring(page, () => finger.lift())
    const ys = tops(frames)
    expect(ys.length).toBeGreaterThan(3)
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeLessThanOrEqual((ys[i - 1] ?? 0) + 0.5)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(open - 0.5)
    await settled(sheet(page))
    await expect.poll(() => opacity(page)).toBe(0.45)
    await sheet(page).getByRole('button', { name: /^Yesterday/ }).click()
    await expect(sheet(page)).toHaveCount(0)
    await expect(page.locator('main li button', { hasText: /^When/ })).toContainText('Yesterday')
  })

  test('flicked, it takes the flick’s speed and goes, never back up, never past closed, the scrim with it', async ({ page }) => {
    await openWhen(page)
    const finger = await hold(page, handle(page))
    const frames = await framesDuring(page, () => finger.flick(60))
    await expect(sheet(page)).toHaveCount(0)
    const ys = tops(frames)
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual((ys[i - 1] ?? 0) - 0.5)
    const viewport = page.viewportSize()?.height ?? 0
    expect(Math.max(...ys)).toBeLessThanOrEqual(viewport + 0.5)
    const easing = frames.find((f) => f.easing !== null)?.easing ?? ''
    expect(firstStop(easing), easing).toBeGreaterThan(firstStop(springEasing(0)))
    const dims = frames.map((f) => f.dim)
    expect(dims.some((d) => d > 0.5 && d < 0.95), dims.join(' ')).toBe(true)
  })

  test('springing away, it can be caught and pulled back open', async ({ page }) => {
    // Slow enough that it barely moves between finding the handle and pressing it, on a loaded run.
    await slowed(page, 30)
    await openWhen(page)
    const open = await top(sheet(page))
    const height = (await boxOf(sheet(page))).height
    const finger = await hold(page, handle(page))
    await finger.to(height / 2, { steps: 20, ms: 1000 })
    await finger.lift()
    await page.waitForTimeout(500)
    const again = await hold(page, handle(page), { now: true })
    // Caught: nothing is moving it any more.
    expect(await sheet(page).evaluate((el) => el.getAnimations().length)).toBe(0)
    const caught = await top(sheet(page))
    expect(caught).toBeGreaterThan(open + height / 2)
    await page.waitForTimeout(300)
    expect(await top(sheet(page))).toBeCloseTo(caught, 0)
    await again.to(open - caught, { steps: 20, ms: 1500 })
    await again.lift()
    await expect(sheet(page)).toHaveCSS('translate', 'none', { timeout: 15_000 })
    await sheet(page).getByRole('button', { name: /^Yesterday/ }).click()
    await expect(sheet(page)).toHaveCount(0)
  })

  test('a tap while it springs back does its job', async ({ page }) => {
    await slowed(page, 10)
    await openWhen(page)
    const finger = await hold(page, handle(page))
    await finger.to(120, { steps: 20, ms: 1000 })
    await finger.lift()
    await page.waitForTimeout(300)
    expect(await sheet(page).evaluate((el) => el.getAnimations().length)).toBeGreaterThan(0)
    await tapNow(page, sheet(page).getByRole('button', { name: /^Yesterday/ }))
    await expect(sheet(page)).toHaveCount(0)
    await expect(page.locator('main li button', { hasText: /^When/ })).toContainText('Yesterday')
  })

  test('closed by a tap, the scrim fades as it slides away', async ({ page }) => {
    await openWhen(page)
    const frames = await framesDuring(page, () => sheet(page).getByRole('button', { name: 'Cancel' }).click())
    await expect(sheet(page)).toHaveCount(0)
    const dims = frames.filter((f) => f.y !== null).map((f) => f.dim)
    expect(dims.some((d) => d > 0.5 && d < 0.95), dims.join(' ')).toBe(true)
    expect(await opacity(page)).toBe(1)
  })

  test('under reduced motion it still follows a finger, and arrives at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openWhen(page)
    const open = await top(sheet(page))
    const height = (await boxOf(sheet(page))).height
    let finger = await hold(page, handle(page))
    await finger.to(80, { steps: 20, ms: 800 })
    expect(await top(sheet(page))).toBeCloseTo(open + 80, 0)
    expect(offReduced(await motionDuring(page, () => finger.lift()))).toEqual([])
    expect(await top(sheet(page))).toBeCloseTo(open, 0)
    finger = await hold(page, handle(page))
    await finger.to(height / 2, { steps: 20, ms: 1000 })
    expect(offReduced(await motionDuring(page, () => finger.lift()))).toEqual([])
    await expect(sheet(page)).toHaveCount(0)
    expect(await opacity(page)).toBe(1)
  })
})

const key = (page: Page, name: string) => page.locator('[data-keypad]').getByRole('button', { name, exact: true })
const shownAmount = (page: Page) => page.locator('[data-amount] > span').nth(1)
const scaleOf = (target: Locator) => target.evaluate((el) => getComputedStyle(el).scale)

async function openForm(page: Page): Promise<void> {
  await seed(page, LISBON)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
}

test.describe('keys and digits (DESIGN §3 Motion 7)', () => {
  // A CDP touch never sets :active in Chromium, so the press is a pointer's, as the states test's.
  test('a key’s face dips to 96% on press, at once, while the key keeps its size, and springs back', async ({ page }) => {
    await openForm(page)
    const seven = key(page, '7')
    const face = seven.locator('.key-face')
    const before = await boxOf(seven)
    await seven.hover()
    await page.mouse.down()
    // The next frame after the press, not after a transition.
    expect(await face.evaluate((el) => new Promise<string>((done) => requestAnimationFrame(() => done(getComputedStyle(el).scale))))).toBe('0.96')
    expect(await boxOf(seven)).toEqual(before)
    expect(before.height).toBe(50)
    const lifted = await motionDuring(page, () => page.mouse.up())
    expect(lifted.filter((m) => m.moves.includes('scale')).map((m) => m.ms)).toEqual([180])
    await expect.poll(() => scaleOf(face)).toMatch(/^(none|1)$/)
    await expect(shownAmount(page)).toHaveText('7')
  })

  test('a typed digit enters from below; a deleted one goes at once', async ({ page }) => {
    await openForm(page)
    await key(page, '4').click()
    const typing = await motionDuring(page, () => key(page, '2').click())
    expect(typing.filter((m) => m.moves.includes('transform')).map((m) => `${m.on} ${m.moves} ${m.ms}`)).toEqual(['span transform,clipPath 120'])
    await expect(shownAmount(page)).toHaveText('42')
    const deleting = await motionDuring(page, () => key(page, 'Delete').click())
    expect(deleting.filter((m) => m.moves.includes('transform'))).toEqual([])
    await expect(shownAmount(page)).toHaveText('4')
  })

  test('ten fast keys all register, with every motion slowed tenfold', async ({ page }) => {
    await slowed(page, 10)
    await openForm(page)
    await page.evaluate(() => document.documentElement.style.setProperty('--duration-key', '1800ms'))
    for (const name of ['1', '2', '3', '4', '5', '6', '7', 'Decimal point', '8', '9']) await tapNow(page, key(page, name))
    await expect(shownAmount(page)).toHaveText('1,234,567.89')
    await expect(page.locator('[data-amount]')).toHaveAccessibleName(/1,234,567\.89|1234567\.89/)
  })

  test('under reduced motion, no dip and no rise: the digit at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openForm(page)
    await key(page, '5').hover()
    await page.mouse.down()
    expect(await scaleOf(key(page, '5').locator('.key-face'))).toMatch(/^(none|1)$/)
    expect(offReduced(await motionDuring(page, () => page.mouse.up()))).toEqual([])
    expect(offReduced(await motionDuring(page, () => key(page, '3').click()))).toEqual([])
    await expect(shownAmount(page)).toHaveText('53')
  })
})

test.describe('a person toggled in a split (DESIGN §3 Motion 7)', () => {
  const person = (page: Page, name: RegExp) => sheet(page).getByRole('button', { name })
  const circle = (page: Page, name: RegExp) => person(page, name).locator('[data-initials]')
  const level = (page: Page, name: RegExp) => circle(page, name).locator('[class*="circle-fill"]')

  async function openSplit(page: Page): Promise<void> {
    await openForm(page)
    for (const name of ['1', '0']) await key(page, name).click()
    await page.locator('main li button', { hasText: /^Split/ }).click()
    await settled(sheet(page))
  }

  test('opening the sheet pops nothing; a toggle pops the circle once as the colour drains or fills', async ({ page }) => {
    await seed(page, LISBON)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
    for (const name of ['1', '0']) await key(page, name).click()
    await page.waitForTimeout(400)
    const opening = await motionDuring(page, () => page.locator('main li button', { hasText: /^Split/ }).click())
    expect(opening.filter((m) => /scale|clip/.test(m.moves))).toEqual([])
    await settled(sheet(page))

    const theo = /^Theo B\./
    const out = await motionDuring(page, () => person(page, theo).click())
    expect(out.filter((m) => /scale|clip/.test(m.moves)).map((m) => `${m.on} ${m.moves} ${m.ms}`).sort()).toEqual(['span clip-path 200', 'span scale 200'])
    await expect(person(page, theo)).toHaveAttribute('aria-pressed', 'false')
    await expect(person(page, theo)).toContainText('Left out')
    // At rest: an empty --field circle, the initial in --initials-ink, no colour left.
    await expect(level(page, theo)).toHaveCSS('clip-path', 'inset(100% 0px 0px)')
    const field = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-field').trim())
    const [bg, probe] = await circle(page, theo).evaluate((el, f) => {
      const p = document.createElement('span')
      p.style.backgroundColor = f
      document.body.append(p)
      const out = [getComputedStyle(el).backgroundColor, getComputedStyle(p).backgroundColor]
      p.remove()
      return out
    }, field)
    expect(bg).toBe(probe)

    const back = await motionDuring(page, () => person(page, theo).click())
    expect(back.filter((m) => /scale|clip/.test(m.moves)).map((m) => m.moves).sort()).toEqual(['clip-path', 'scale'])
    await expect(level(page, theo)).toHaveCSS('clip-path', 'inset(0px)')
  })

  test('quick toggles of two people, in the middle of each pop, both land', async ({ page }) => {
    await slowed(page, 10)
    await openSplit(page)
    await page.evaluate(() => document.documentElement.style.setProperty('--duration-pop', '2000ms'))
    await tapNow(page, person(page, /^Theo B\./))
    await tapNow(page, person(page, /^Maya O\./))
    await tapNow(page, person(page, /^Theo B\./))
    await expect(person(page, /^Theo B\./)).toHaveAttribute('aria-pressed', 'true')
    await expect(person(page, /^Maya O\./)).toHaveAttribute('aria-pressed', 'false')
  })

  test('under reduced motion the colour goes and comes at once, with no pop', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSplit(page)
    expect(offReduced(await motionDuring(page, () => person(page, /^Theo B\./).click()))).toEqual([])
    await expect(level(page, /^Theo B\./)).toHaveCSS('clip-path', 'inset(100% 0px 0px)')
  })
})

test.describe('shares re-deal (DESIGN §3 Motion 12)', () => {
  const person = (page: Page, name: RegExp) => sheet(page).getByRole('button', { name })
  // Each person's share as it reads, or "Left out".
  const shares = (page: Page) => sheet(page).locator('ul button[aria-pressed]').evaluateAll((els) => els.map((el) => el.lastElementChild?.textContent ?? ''))
  const rolled = async (page: Page) => (await played(page)).filter((p) => p.kind === 'roll').map((p) => `${p.was}>${p.now}`)
  const still = (page: Page) => expect(sheet(page).locator('.roll')).toHaveCount(0, { timeout: 20_000 })
  // Who gets the odd cent goes by member id, which each seed draws afresh.
  const THIRDS = ['3.33', '3.33', '3.34']
  const thirds = async (page: Page) => {
    const now = await shares(page)
    return [...now.slice(0, 3)].sort().concat(now.slice(3))
  }
  const finish = async (page: Page) => {
    await page.evaluate(() => {
      // Not the caret, which blinks for as long as it shows.
      for (const a of document.getAnimations()) if (!(a instanceof CSSTransition) && a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) a.finish()
    })
    await still(page)
  }

  // Four of us share 10.00: 2.50 each.
  async function openSplit(page: Page, times: number): Promise<void> {
    await slowed(page, times)
    await openForm(page)
    for (const name of ['1', '0']) await key(page, name).click()
    await page.locator('main li button', { hasText: /^Split/ }).click()
    await settled(sheet(page))
    await finish(page)
    await played(page)
  }

  test('the others’ shares roll, changed digits only, the odd cent with them; the toggled one and the words do not', async ({ page }) => {
    await openSplit(page, 40)
    expect(await shares(page)).toEqual(['2.50', '2.50', '2.50', '2.50'])
    await person(page, /^Theo B\./).click()
    // The new figures are the text from the first frame: that is what a screen reader is given.
    expect(await thirds(page)).toEqual([...THIRDS, 'Left out'])
    const cent = sheet(page).locator('ul button[aria-pressed]', { hasText: '3.34' })
    await expect(cent).toHaveAccessibleName(`${await cent.locator('.truncate').textContent()} 3.34`)
    await expect(person(page, /^Theo B\./)).toHaveAccessibleName('Theo B. Left out')
    await expect(sheet(page)).toContainText('3 of 4 sharing')
    await expect(sheet(page).locator('.roll')).toHaveCount(3)
    const plays = await played(page)
    // The count and the line under the list fade in; no other words do (DESIGN §3 Motion 16).
    expect(plays.filter((p) => p.kind === 'fade').map((p) => p.now)).toEqual(['3', expect.stringMatching(/each/)])
    expect(plays.filter((p) => p.kind === 'roll').map((p) => `${p.was}>${p.now}`).sort()).toEqual(['0>3', '0>4', '0>3', '2>3', '2>3', '2>3', '5>3', '5>3', '5>3'].sort())
    await finish(page)
    expect(await thirds(page)).toEqual([...THIRDS, 'Left out'])

    // Back in: his share comes back as it is, and only the others roll.
    await person(page, /^Theo B\./).click()
    expect(await shares(page)).toEqual(['2.50', '2.50', '2.50', '2.50'])
    await expect(sheet(page).locator('.roll')).toHaveCount(3)
    await expect(person(page, /^Theo B\./).locator('.roll')).toHaveCount(0)
    await finish(page)
  })

  test('ten quick toggles, each in the middle of the last roll, end on the right shares', async ({ page }) => {
    await openSplit(page, 20)
    const order = ['Theo', 'Maya', 'Inés', 'Theo', 'Maya', 'Theo', 'Inés', 'Maya', 'Theo', 'Inés']
    for (const name of order) await tapNow(page, person(page, new RegExp(`^${name} `)))
    // Theo in, Maya and Inés out: Aleks and Theo halve it.
    expect(await shares(page)).toEqual(['5.00', 'Left out', 'Left out', '5.00'])
    expect((await rolled(page)).length).toBeGreaterThan(0)
    await still(page)
    expect(await shares(page)).toEqual(['5.00', 'Left out', 'Left out', '5.00'])
    // What shows, not only the text: every digit is at rest in its own place.
    const drawn = await sheet(page).locator('ul button[aria-pressed] > :last-child').evaluateAll((els) => els.map((el) => el.querySelector('[data-was]') === null))
    expect(drawn).toEqual([true, true, true, true])
  })

  test('a tap in the middle of a roll does its job: Done closes the sheet with the split as shown', async ({ page }) => {
    await openSplit(page, 100)
    await person(page, /^Maya O\./).click()
    await expect(sheet(page).locator('.roll').first()).toBeVisible()
    await tapNow(page, sheet(page).getByRole('button', { name: 'Done', exact: true }))
    await expect(sheet(page)).toHaveCount(0)
    await expect(page.locator('main li button', { hasText: /^Split/ })).toContainText('Equally, 3 of 4')
  })

  test('nothing rolls on opening the sheet, changing mode and back, or reopening it', async ({ page }) => {
    await openSplit(page, 1)
    await person(page, /^Theo B\./).click()
    await still(page)
    await played(page)
    await sheet(page).getByRole('button', { name: 'By amount', exact: true }).click()
    await sheet(page).getByRole('button', { name: 'Equally', exact: true }).click()
    await sheet(page).getByRole('button', { name: 'Done', exact: true }).click()
    await expect(sheet(page)).toHaveCount(0)
    await page.locator('main li button', { hasText: /^Split/ }).click()
    await settled(sheet(page))
    expect(await thirds(page)).toEqual([...THIRDS, 'Left out'])
    expect(await rolled(page)).toEqual([])
  })

  test('under reduced motion the new shares, at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSplit(page, 1)
    expect(offReduced(await motionDuring(page, () => person(page, /^Theo B\./).click()))).toEqual([])
    expect(await thirds(page)).toEqual([...THIRDS, 'Left out'])
    expect(await rolled(page)).toEqual([])
  })
})

// On the list with one group, Lisbon, as a named phone: as one that has just tapped "Join all".
async function onList(page: Page): Promise<void> {
  await ready(page)
  await typeInto(page, page.getByLabel('What should people call you?'), 'Aleks R.')
  await tap(page, page.getByRole('button', { name: 'Continue as Aleks R.', exact: true }))
  await page.evaluate(() => window.chit?.create('Lisbon', 'EUR', 'Aleks R.'))
  await expect(page.locator('h1')).toHaveText('Lisbon')
  await page.getByRole('link', { name: 'Groups' }).click()
  await expect(page.locator('h1')).toHaveText('Groups')
}

test.describe('groups a move brings (DESIGN §3 Motion 10)', () => {
  const ARRIVING = ['Berlin', 'Porto', 'Rome']
  // Several joins landing at once.
  const land = (page: Page) =>
    page.evaluate((names) => Promise.all(names.map((name) => window.chit?.create(name, 'EUR', 'Aleks R.', { stay: true }))), ARRIVING)
  const row = (page: Page, name: string) => page.locator('main a', { hasText: name })

  test('landing together, they appear one after another, at least 60ms apart', async ({ page }) => {
    await onList(page)
    await page.evaluate(() => {
      const w = window as unknown as { __appear: Record<string, number> }
      w.__appear = {}
      const tick = () => {
        for (const a of document.querySelectorAll('main a')) {
          const name = a.textContent ?? ''
          const fade = a.getAnimations().find((m) => !(m instanceof CSSTransition))
          if (fade !== undefined && fade.startTime !== null && !(name in w.__appear)) w.__appear[name] = Number(fade.startTime) + Number(fade.effect?.getTiming().delay ?? 0)
        }
        if (Object.keys(w.__appear).length < 3) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await land(page)
    for (const name of ARRIVING) await expect(row(page, name)).toHaveCount(1)
    await expect.poll(() => page.evaluate(() => Object.keys((window as unknown as { __appear: object }).__appear).length)).toBe(3)
    const times = Object.values(await page.evaluate(() => (window as unknown as { __appear: Record<string, number> }).__appear)).sort((a, b) => a - b)
    for (let i = 1; i < times.length; i++) expect((times[i] ?? 0) - (times[i - 1] ?? 0)).toBeGreaterThanOrEqual(59.5)
    expect(await row(page, 'Lisbon').evaluate((el) => el.getAnimations().length)).toBe(0)
  })

  test('each can be tapped as soon as it is there, while the rest still come', async ({ page }) => {
    await slowed(page, 10)
    await onList(page)
    await land(page)
    const first = page.locator('main a').filter({ hasText: new RegExp(ARRIVING.join('|')) })
    await expect(first).toHaveCount(3)
    // The first to appear, the moment it starts to.
    await expect.poll(async () => {
      for (const name of ARRIVING) if ((await row(page, name).evaluate((el) => Number(getComputedStyle(el).opacity))) > 0) return name
      return null
    }, { intervals: [16] }).not.toBeNull()
    const shown = await (async () => {
      for (const name of ARRIVING) if ((await row(page, name).evaluate((el) => Number(getComputedStyle(el).opacity))) > 0) return name
      return ''
    })()
    expect(await page.evaluate(() => document.getAnimations().filter((a) => !(a instanceof CSSTransition)).length)).toBeGreaterThan(0)
    await tapNow(page, row(page, shown))
    await expect(page.locator('h1')).toHaveText(shown)
  })

  test('under reduced motion every group is there at once; opening or reloading the list plays nothing', async ({ page }) => {
    await onList(page)
    const rowMotions = () => page.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.matches('main a') === true).length)
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Groups')
    expect(await rowMotions()).toBe(0)
    await page.locator('main a', { hasText: 'Lisbon' }).click()
    const back = await motionDuring(page, () => page.getByRole('link', { name: 'Groups' }).click())
    expect(back.filter((m) => m.on === 'a' && m.moves !== 'background-color')).toEqual([])
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const landed = await motionDuring(page, () => land(page).then(() => undefined))
    expect(offReduced(landed)).toEqual([])
    expect(landed.filter((m) => m.on === 'a')).toEqual([])
    for (const name of ARRIVING) await expect(row(page, name)).toHaveCount(1)
  })
})

test.describe('presence (DESIGN §3 Motion 9)', () => {
  const dots = (page: Page) => page.locator('[data-specimen-sync="05 Someone adding"] .presence-dot')
  const loops = (page: Page) =>
    page.evaluate(() =>
      document.getAnimations().flatMap((a) => {
        if ((a.effect?.getTiming().iterations ?? 1) !== Number.POSITIVE_INFINITY) return []
        const target = (a.effect as KeyframeEffect | null)?.target
        return [target instanceof Element ? (target.classList.contains('presence-dot') ? 'dot' : target.classList.contains('caret-blink') ? 'caret' : target.outerHTML.slice(0, 80)) : '?']
      }),
    )

  test('the three dots rise and fall in a slow wave, each after the one before', async ({ page }) => {
    await page.goto('/specimen')
    await expect(dots(page)).toHaveCount(3)
    const waves = await dots(page).evaluateAll((all) =>
      all.map((el) => {
        const [wave] = el.getAnimations()
        const timing = wave?.effect?.getTiming()
        return { name: (wave as CSSAnimation | undefined)?.animationName, ms: Number(timing?.duration), delay: Number(timing?.delay), iterations: timing?.iterations }
      }),
    )
    expect(waves.map((w) => [w.name, w.ms, w.iterations])).toEqual(Array(3).fill(['presence-wave', 2400, Number.POSITIVE_INFINITY]))
    expect(waves.map((w) => w.delay)).toEqual([0, 300, 600])
    // It moves: 2px at its height, never dimmed.
    const ys = new Set<number>()
    for (let i = 0; i < 12; i++) {
      ys.add(Math.round((await boxOf(dots(page).first())).y * 4) / 4)
      await page.waitForTimeout(50)
    }
    expect(ys.size).toBeGreaterThan(2)
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(2.01)
    await expect(dots(page).first()).toHaveCSS('opacity', '1')
  })

  test('under reduced motion the dots are still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/specimen')
    await expect(dots(page)).toHaveCount(3)
    expect(await dots(page).evaluateAll((all) => all.flatMap((el) => el.getAnimations()).length)).toBe(0)
  })

  test('nothing else in the app loops: the list, a balance, the add form and its sheet, the specimen', async ({ page }) => {
    await page.goto('/specimen')
    await expect(dots(page)).toHaveCount(3)
    expect([...new Set(await loops(page))].sort()).toEqual(['dot'])
    await onList(page)
    expect(await loops(page)).toEqual([])
    await page.locator('main a', { hasText: 'Lisbon' }).click()
    await expect(page.locator('h1')).toHaveText('Lisbon')
    expect(await loops(page)).toEqual([])
    await page.getByRole('button', { name: 'Add the first expense', exact: true }).click()
    await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
    expect(await loops(page)).toEqual(['caret'])
    await page.locator('main li button', { hasText: /^When/ }).click()
    await settled(sheet(page))
    expect(await loops(page)).toEqual(['caret'])
  })
})

test.describe('a sheet changes (DESIGN §3 Motion 14)', () => {
  const height = (page: Page) => sheet(page).evaluate((el) => el.getBoundingClientRect().height)
  const step = (page: Page) => sheet(page).locator('[data-sheet-step]')
  const pictures = (page: Page) => sheet(page).locator('[aria-hidden="true"][inert]')
  // A step and a height, four times as long: a loaded run still draws enough frames to read
  // their shape by, and its last frame with the old picture is close to the end.
  const slowSteps = (page: Page) => page.evaluate(() => document.documentElement.style.setProperty('--duration-sheet-open', '1040ms'))
  // Every frame while `act` runs, and until the step and the height have settled: the sheet's
  // height and where its content is across.
  async function watch(page: Page, act: () => Promise<void>) {
    await page.evaluate(() => {
      const w = window as unknown as { __seen: { h: number; x: number; pictures: number }[]; __watching: boolean }
      w.__seen = []
      w.__watching = true
      const tick = () => {
        const dialog = document.querySelector('dialog[open]')
        const content = dialog?.querySelector('[data-sheet-step]')
        if (dialog && content) w.__seen.push({ h: dialog.getBoundingClientRect().height, x: content.getBoundingClientRect().x, pictures: dialog.querySelectorAll('[inert]').length })
        if (w.__watching) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await act()
    await expect(pictures(page)).toHaveCount(0)
    await expect.poll(() => sheet(page).evaluate((el) => el.getAnimations().length)).toBe(0)
    return page.evaluate(() => {
      const w = window as unknown as { __seen: { h: number; x: number; pictures: number }[]; __watching: boolean }
      w.__watching = false
      return w.__seen
    })
  }
  const monotonic = (values: number[], up: boolean) => values.every((v, i) => i === 0 || (up ? v >= (values[i - 1] ?? 0) - 0.5 : v <= (values[i - 1] ?? 0) + 0.5))

  async function openSplitAt(page: Page): Promise<void> {
    await openForm(page)
    for (const name of ['1', '0']) await key(page, name).click()
    await page.locator('main li button', { hasText: /^Split/ }).click()
    await settled(sheet(page))
  }
  async function openPaidBy(page: Page): Promise<void> {
    await openForm(page)
    for (const name of ['1', '0']) await key(page, name).click()
    await page.locator('main li button', { hasText: /^Paid by/ }).click()
    await settled(sheet(page))
  }

  test('a mode moves the sheet to its new height on the sheet’s curve, and back', async ({ page }) => {
    await openSplitAt(page)
    const equally = await height(page)
    const motions = await motionDuring(page, () => sheet(page).getByRole('button', { name: 'By amount' }).click())
    expect(motions.filter((m) => m.on === 'dialog' && m.moves.includes('height')).map((m) => m.ms)).toEqual([260])
    const byAmount = await height(page)
    expect(byAmount).not.toBeCloseTo(equally, 0)
    const back = await watch(page, () => sheet(page).getByRole('button', { name: 'Equally' }).click())
    const hs = back.map((f) => f.h)
    expect(hs.length).toBeGreaterThan(3)
    expect(monotonic(hs, byAmount < equally)).toBe(true)
    expect(new Set(hs.map(Math.round)).size).toBeGreaterThan(2)
    expect(await height(page)).toBeCloseTo(equally, 0)
    await expect(pictures(page)).toHaveCount(0)
  })

  test('a step slides in from the right with the height, and back reverses it; the old is only a picture', async ({ page }) => {
    await openPaidBy(page)
    await slowSteps(page)
    const one = await height(page)
    const left = (await boxOf(step(page))).x
    const forward = await watch(page, () => sheet(page).getByRole('button', { name: 'Several people paid' }).click())
    // From the frame it starts, furthest out, it only comes in.
    const xs = forward.map((f) => f.x)
    const out = xs.indexOf(Math.max(...xs))
    expect(xs[out] ?? 0).toBeGreaterThan(left + 50)
    expect(monotonic(xs.slice(out), false)).toBe(true)
    expect(forward.some((f) => f.pictures === 1)).toBe(true)
    expect(monotonic(forward.map((f) => f.h), true)).toBe(true)
    expect(await height(page)).toBeGreaterThan(one)
    await expect(pictures(page)).toHaveCount(0)
    expect((await boxOf(step(page))).x).toBeCloseTo(left, 0)

    const several = await height(page)
    const backward = await watch(page, () => sheet(page).getByRole('button', { name: 'Back' }).click())
    // It starts from the height it had: the shorter step's max height does not cut in.
    const during = backward.filter((f) => f.pictures === 1).map((f) => f.h)
    expect(during[0] ?? 0).toBeGreaterThan(several - (several - one) / 4)
    expect(backward.filter((f) => f.h < several - 0.5 && f.h > one + 0.5).length).toBeGreaterThan(2)
    const bs = backward.map((f) => f.x)
    const from = bs.indexOf(Math.min(...bs))
    expect(bs[from] ?? 0).toBeLessThan(left - 50)
    expect(monotonic(bs.slice(from), true)).toBe(true)
    expect(await height(page)).toBeCloseTo(one, 0)
    await expect(sheet(page).getByRole('button', { name: 'Several people paid' })).toBeVisible()
  })

  test('a step’s old content leaves the sheet entirely, and the new starts outside it, both ways', async ({ page }) => {
    await openPaidBy(page)
    await slowSteps(page)
    // How much of the leaving picture, and of the entering content, the sheet shows: on the
    // picture's last frame and the content's first.
    const edges = async (act: () => Promise<void>) => {
      await page.evaluate(() => {
        const w = window as unknown as { __edges: { picture: number | null; content: number }[]; __on: boolean }
        w.__edges = []
        w.__on = true
        const shown = (el: Element, frame: DOMRect) => {
          const box = el.getBoundingClientRect()
          return Math.max(0, Math.min(box.right, frame.right) - Math.max(box.left, frame.left))
        }
        const tick = () => {
          const dialog = document.querySelector('dialog[open]')
          const content = dialog?.querySelector('[data-sheet-step]')
          const picture = dialog?.querySelector('[inert]')
          if (dialog && content) {
            const frame = dialog.getBoundingClientRect()
            w.__edges.push({ picture: picture ? shown(picture, frame) : null, content: shown(content, frame) })
          }
          if (w.__on) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      await act()
      await expect(pictures(page)).toHaveCount(0)
      return page.evaluate(() => {
        const w = window as unknown as { __edges: { picture: number | null; content: number }[]; __on: boolean }
        w.__on = false
        return w.__edges
      })
    }
    for (const name of ['Several people paid', 'Back']) {
      const seen = await edges(() => sheet(page).getByRole('button', { name }).click())
      const during = seen.filter((f) => f.picture !== null)
      expect(during.length, name).toBeGreaterThan(3)
      expect(during.at(-1)?.picture ?? 99, `${name}: the old is out by its last frame`).toBeLessThan(2)
      const width = Math.max(...seen.map((f) => f.content))
      expect(during[0]?.content ?? 99, `${name}: the new starts outside`).toBeLessThan(width / 4)
    }
  })

  test('mid-step, the new content works and a screen reader hears it once', async ({ page }) => {
    // Slow, and late in the slide where it barely moves, so a loaded run taps where it measured.
    await slowed(page, 30)
    await openPaidBy(page)
    await sheet(page).getByRole('button', { name: 'Several people paid' }).click()
    await page.waitForTimeout(2500)
    await expect(pictures(page)).toHaveCount(1)
    const people = sheet(page).getByRole('button', { name: /^Maya O\./ })
    await expect(people).toHaveCount(1)
    await tapNow(page, people)
    await expect(people).toHaveAttribute('aria-pressed', 'true')
    // Back in the middle of going back: the steps never pile up.
    await tapNow(page, sheet(page).getByRole('button', { name: 'Back' }))
    await page.waitForTimeout(200)
    await tapNow(page, sheet(page).getByRole('button', { name: 'Several people paid' }))
    await expect(pictures(page)).toHaveCount(1)
    await expect(pictures(page)).toHaveCount(0, { timeout: 15_000 })
    await expect(step(page)).toHaveCSS('transform', 'none')
  })

  test('opening the sheet moves no height; under reduced motion a mode cuts and a step crossfades', async ({ page }) => {
    await openForm(page)
    for (const name of ['1', '0']) await key(page, name).click()
    await page.waitForTimeout(400)
    const opening = await motionDuring(page, () => page.locator('main li button', { hasText: /^Split/ }).click())
    expect(opening.filter((m) => m.moves.includes('height'))).toEqual([])
    await settled(sheet(page))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(offReduced(await motionDuring(page, () => sheet(page).getByRole('button', { name: 'By amount' }).click()))).toEqual([])
    await sheet(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(sheet(page)).toHaveCount(0)
    await page.locator('main li button', { hasText: /^Paid by/ }).click()
    await settled(sheet(page))
    const stepping = await motionDuring(page, () => sheet(page).getByRole('button', { name: 'Several people paid' }).click())
    expect(offReduced(stepping)).toEqual([])
    expect(stepping.filter((m) => m.moves === 'opacity').length).toBeGreaterThan(0)
    await expect(pictures(page)).toHaveCount(0)
  })
})

test.describe('words change in place (DESIGN §3 Motion 16)', () => {
  const words = async (page: Page) => (await played(page)).filter((p) => p.kind === 'fade').map((p) => p.now)
  const shifts = async (page: Page) => (await played(page)).filter((p) => p.kind === 'shift')
  const row = (page: Page, label: string) => page.locator('main li button', { hasText: new RegExp(`^${label}`) })
  const finish = (page: Page) =>
    page.evaluate(() => {
      for (const a of document.getAnimations()) if (!(a instanceof CSSTransition) && a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) a.finish()
    })
  const fadeAt0 = (target: Locator) =>
    target.evaluate((el) => {
      const a = el.getAnimations().find((x) => !(x instanceof CSSTransition))
      if (a === undefined) return null
      a.pause()
      a.currentTime = 0
      const style = getComputedStyle(el)
      const timing = a.effect?.getTiming()
      return { opacity: style.opacity, filter: style.filter, ms: Number(timing?.duration), easing: timing?.easing }
    })
  // The form, with what the seed brought onto the balance already played.
  async function form(page: Page): Promise<void> {
    await seed(page, LISBON)
    await played(page)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
  }
  async function openSplit(page: Page, times: number, amount = '10'): Promise<void> {
    await slowed(page, times)
    await form(page)
    for (const name of amount) await key(page, name).click()
    await row(page, 'Split').click()
    await settled(sheet(page))
    await finish(page)
  }
  const card = (page: Page) => sheet(page).locator('[data-shift="card"]')
  const sheetKey = (page: Page, name: string) => sheet(page).locator('[data-keypad]').getByRole('button', { name, exact: true })

  test('a toggle: only the count and the line beside it fade in, out of a 4px blur, 400ms; nothing on opening', async ({ page }) => {
    await openSplit(page, 40)
    expect(await words(page), 'opening the form and the sheet').toEqual([])
    await sheet(page).getByRole('button', { name: /^Theo B\./ }).click()
    expect(await words(page)).toEqual(['3', expect.stringMatching(/each/)])
    const count = sheet(page).locator('span.inline-block', { hasText: /^3$/ })
    expect(await fadeAt0(count)).toEqual({ opacity: '0', filter: 'blur(4px)', ms: 400 * 40, easing: 'ease-out' })
    // The same width of digit: "of 4 sharing" has nowhere to go.
    expect(await shifts(page)).toEqual([])
    await expect(sheet(page).locator('[data-shift="rest"]')).toHaveText('of 4 sharing')
    expect(await sheet(page).locator('[data-shift="rest"]').evaluate((el) => el.getAnimations().length)).toBe(0)
  })

  test('a choice made in a sheet fades into its row; typing the amount and opening the form do not', async ({ page }) => {
    await slowed(page, 1)
    await form(page)
    for (const name of ['1', '0']) await key(page, name).click()
    await finish(page)
    expect(await words(page)).toEqual([])
    await row(page, 'When').click()
    await settled(sheet(page))
    await sheet(page).getByRole('button', { name: /^Yesterday/ }).click()
    await expect(sheet(page)).toHaveCount(0)
    expect(await words(page)).toEqual([expect.stringContaining('Yesterday')])
    // Back in the same day: nothing new, nothing fades.
    await row(page, 'When').click()
    await settled(sheet(page))
    await sheet(page).getByRole('button', { name: /^Yesterday/ }).click()
    await expect(sheet(page)).toHaveCount(0)
    expect(await words(page)).toEqual([])
  })

  test('by amount: the offer fades in as its words change, and filling it "Adds up" fades in as the card moves to its height', async ({ page }) => {
    await openSplit(page, 40, '100')
    await sheet(page).getByRole('button', { name: 'By amount', exact: true }).click()
    await finish(page)
    await played(page)
    await tap(page, sheet(page).getByRole('textbox').first())
    await tap(page, sheetKey(page, '1'))
    expect(await words(page), 'four left blank, then three').toEqual(['Split the 99.00 between the three left blank'])
    await finish(page)
    await tap(page, sheetKey(page, '2'))
    expect(await words(page), 'a figure alone').toEqual([])
    await finish(page)
    const tall = (await card(page).boundingBox())?.height ?? 0
    await tap(page, sheet(page).getByRole('button', { name: /^Split the 88\.00/ }))
    expect(await words(page)).toEqual(['Adds up'])
    const height = await card(page).evaluate((el) => {
      const [a] = el.getAnimations()
      a?.pause()
      if (a) a.currentTime = 0
      return el.getBoundingClientRect().height
    })
    expect(height, 'starts at the height it had').toBeCloseTo(tall, 0)
    await finish(page)
    expect((await card(page).boundingBox())?.height ?? 0).toBeLessThan(tall)
  })

  test('a tap while the card moves does its job: Done closes with the split', async ({ page }) => {
    await openSplit(page, 100, '100')
    await sheet(page).getByRole('button', { name: 'By amount', exact: true }).click()
    await finish(page)
    await tap(page, sheet(page).getByRole('button', { name: /^Split the 100\.00/ }))
    expect(await card(page).evaluate((el) => el.getAnimations().length)).toBeGreaterThan(0)
    await tapNow(page, sheet(page).getByRole('button', { name: 'Done', exact: true }))
    await expect(sheet(page)).toHaveCount(0, { timeout: 60_000 })
    await expect(row(page, 'Split')).toContainText('By amount')
  })

  test('under reduced motion every word and part changes at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSplit(page, 1, '100')
    expect(offReduced(await motionDuring(page, () => sheet(page).getByRole('button', { name: /^Theo B\./ }).click()))).toEqual([])
    await sheet(page).getByRole('button', { name: 'By amount', exact: true }).click()
    expect(offReduced(await motionDuring(page, () => tap(page, sheet(page).getByRole('button', { name: /^Split the 100\.00/ }))))).toEqual([])
    await expect(card(page)).toContainText('Adds up')
    await sheet(page).getByRole('button', { name: 'Done', exact: true }).click()
    await expect(sheet(page)).toHaveCount(0)
    await row(page, 'When').click()
    await settled(sheet(page))
    expect(offReduced(await motionDuring(page, () => sheet(page).getByRole('button', { name: /^Yesterday/ }).click()))).toEqual([])
    expect((await played(page)).filter((p) => p.kind === 'fade' || p.kind === 'shift')).toEqual([])
  })
})
