// The total rolls and the settlement line draws (DESIGN §3 Motion 1 and 4, ADR-0025): where a
// change is first seen, once, and never in the way of a tap.
import { type Browser, expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { motionDuring, offReduced, played, slowed } from './motion.ts'
import { FLAT_4B, LISBON, link, ready, seed, SKI_HOUSE, twoPhones } from './seed.ts'
import { tap, tapNow } from './touch.ts'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const total = (page: Page) => page.locator('main section').first().locator('[role]')
const line = (page: Page, other = 'Theo') => page.locator(`section[aria-label="You and ${other} settled"]`)
const still = (page: Page) => expect(page.locator('.roll')).toHaveCount(0)
// Runs everything script started to its end.
async function finish(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (!(a instanceof CSSTransition)) a.finish()
  })
  await still(page)
}
// "was>now" for each digit that rolled, from the right.
const rolled = async (page: Page) => (await played(page)).filter((p) => p.kind === 'roll').map((p) => `${p.was}>${p.now}`)
// The words over the total that faded in.
const worded = (plays: Awaited<ReturnType<typeof played>>) => plays.filter((p) => p.kind === 'words').map((p) => p.now)
// What played beside the opening of rows (motion-rows.spec.ts).
// Typed digits are the form's own (DESIGN §3 Motion 7), not something beside it.
const besides = async (page: Page, kind: 'screen' | 'row') => (await played(page)).filter((p) => p.kind !== kind && p.kind !== 'digit')
const kinds = async (page: Page) => [...new Set((await played(page)).map((p) => p.kind))]

const spend = (page: Page, amountMinor: number, description = 'Taxi', paidBy = 'Aleks R.') =>
  page.evaluate(([amountMinor, description, paidBy]) => window.chit?.spend({ amountMinor, paidBy, description }), [amountMinor, description, paidBy] as const)
const change = (page: Page, description: string, amountMinor: number) => page.evaluate(([description, amountMinor]) => window.chit?.change(description, amountMinor), [description, amountMinor] as const)

// Aleks and Theo, one expense: the total is half of it.
async function two(page: Page, amountMinor: number): Promise<string> {
  const group = await seed(page, { name: 'Porto', you: 'Aleks R.', others: ['Theo B.'], spends: [{ amountMinor, paidBy: 'Aleks R.', description: 'Dinner' }] })
  await finish(page)
  await played(page)
  return group
}

async function addExpense(page: Page, digits: string): Promise<void> {
  await tap(page, button(page, 'Add'))
  await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
  for (const key of digits) await tap(page, button(page, key))
  await tap(page, button(page, `Add ${digits}.00`))
  await expect(page.locator('h1')).toHaveText('Porto')
}

test.describe('the balance rolls', () => {
  test('my expense rolls the total it lands on, changed digits only, offline too', async ({ page, context }) => {
    const net = await link(context)
    await slowed(page, 1)
    await two(page, 3600)
    await net.cut()
    await addExpense(page, '10')
    await expect(total(page)).toHaveText('€23.00')
    expect(await rolled(page)).toEqual(['8>3', '1>2'])
    await still(page)
  })

  test('editing, removing and putting back each roll the balance they are next seen on', async ({ page }) => {
    await slowed(page, 1)
    await two(page, 3600)
    const open = async () => {
      await page.getByRole('link', { name: /Dinner/ }).click()
      await expect(button(page, 'Edit')).toBeVisible()
    }
    const back = async (figure: string) => {
      await page.getByRole('link', { name: 'Porto' }).first().click()
      await expect(total(page)).toHaveText(figure)
      const digits = await rolled(page)
      await still(page)
      return digits
    }
    await open()
    await button(page, 'Edit').click()
    await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
    while ((await button(page, /^Save/).count()) > 0) await tap(page, button(page, 'Delete'))
    for (const key of '46') await tap(page, button(page, key))
    await tap(page, button(page, 'Save 46.00'))
    await expect(page.locator('h1')).toHaveText('Dinner')
    expect(await besides(page, 'screen'), 'the expense’s own screen has no total to roll').toEqual([])
    expect(await back('€23.00')).toEqual(['8>3', '1>2'])

    // Another expense, so the group is not empty once Dinner goes.
    await spend(page, 1000, 'Coffee')
    await expect(total(page)).toHaveText('€28.00')
    await still(page)
    await played(page)
    await open()
    await button(page, 'Remove').click()
    await expect(button(page, 'Put it back')).toBeVisible()
    expect(await back('€5.00')).toEqual(['8>5', '2>'])

    await page.getByRole('link', { name: 'See all' }).click()
    await page.getByRole('link', { name: /Dinner/ }).click()
    await button(page, 'Put it back').click()
    await expect(button(page, 'Remove')).toBeVisible()
    expect(await back('€28.00')).toEqual(['5>8', ' >2'])

    await open()
    await button(page, 'Remove').click()
    await button(page, 'Put it back').click()
    await expect(button(page, 'Remove')).toBeVisible()
    expect(await back('€28.00'), 'removed and put back before it is seen: the total says what it said').toEqual([])
  })

  test('another phone’s expense rolls a balance that is showing, and not one opened later', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await phones(browser)
    await spend(a, 3600)
    await expect(total(t)).toHaveText('€18.00', { timeout: 45_000 })
    await still(t)
    await played(t)
    await spend(a, 1000, 'Coffee')
    await expect(total(t)).toHaveText('€23.00', { timeout: 45_000 })
    expect(await rolled(t)).toEqual(['8>3', '1>2'])

    await t.getByRole('link', { name: 'See all' }).click()
    await expect(t.locator('h1')).toHaveText('History')
    await spend(a, 1000, 'Bread')
    await expect(t.locator('main')).toContainText('Bread', { timeout: 45_000 })
    await t.getByRole('link', { name: 'Lisbon, March' }).first().click()
    await expect(total(t)).toHaveText('€28.00')
    expect(await played(t)).toEqual([])
    await close()
  })

  test('the first expense in an empty group rolls up from 0.00', async ({ page }) => {
    await slowed(page, 1)
    await seed(page, { name: 'Porto', you: 'Aleks R.', others: ['Theo B.'], spends: [] })
    await played(page)
    await spend(page, 3600)
    await expect(total(page)).toHaveText('€18.00')
    expect(await rolled(page)).toEqual(['0>8', ' >1'])
  })

  for (const [name, from, to, digits, slides] of [
    ['a new digit, with its comma', 199_998, 256_900, ['9>0', '9>5', '9>4', '9>8', '9>2', ' >,', ' >1'], true],
    ['a lost digit', 20_000, 4_000, ['0>2', '1>'], true],
    ['the step down in size', 19_000_000, 22_000_000, ['5>0', '9>1', ' >1'], true],
    ['the same number of digits', 3_600, 4_600, ['8>3', '1>2'], false],
  ] as const) {
    test(`${name}: the first frame is the old total, the last is the new, and no digit passes through another`, async ({ page }) => {
      await slowed(page, 1)
      await two(page, from)
      const was = (await total(page).textContent()) ?? ''
      await page.evaluate(() => {
        const frames: string[] = []
        ;(window as unknown as { frames: string[] }).frames = frames
        const look = () => {
          const window_ = document.querySelector('.roll')?.getBoundingClientRect()
          if (window_ !== undefined) {
            frames.push(
              [...document.querySelectorAll('.roll-column')]
                .map((c) => {
                  const y = new DOMMatrixReadOnly(getComputedStyle(c).transform).m42 / c.getBoundingClientRect().height
                  return `${c.getAttribute('data-was') ?? ''}>${c.textContent}@${y.toFixed(3)}`
                })
                .join('|'),
            )
          }
          requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      })
      await change(page, 'Dinner', to)
      await still(page)
      const plays = await played(page)
      expect(plays.some((p) => p.kind === 'slide')).toBe(slides)
      const frames = await page.evaluate(() => (window as unknown as { frames: string[] }).frames)
      expect(frames.length).toBeGreaterThan(3)
      const columns = frames.map((f) => f.split('|').map((c) => /^(.?)>(.?)@(.*)$/s.exec(c) ?? []))
      const first = columns[0] ?? []
      expect(`€${first.map(([, old, now]) => (old === '' ? now : old)).join('').trim()}`).toBe(was)
      for (const [i] of first.entries()) {
        const offsets = columns.map((f) => Number(f[i]?.[3]))
        expect(Math.min(...offsets), 'never past its place').toBeGreaterThanOrEqual(0)
        expect(Math.max(...offsets), 'never more than one digit away').toBeLessThanOrEqual(1)
        expect(offsets, 'never back the way it came').toEqual([...offsets].sort((a, b) => b - a))
        expect(new Set(columns.map((f) => `${f[i]?.[1]}>${f[i]?.[2]}`)).size, 'one old digit, one new').toBe(1)
      }
      expect(plays.filter((p) => p.kind === 'roll').map((p) => `${p.was}>${p.now}`)).toEqual(digits)
    })
  }

  for (const [name, from, to] of [['gains', 4_000, 20_000], ['loses', 20_000, 4_000]] as const) {
    test(`a total that ${name} a digit starts where the old one stood, and moves over only as that digit turns`, async ({ page }) => {
      await slowed(page, 20)
      await two(page, from)
      const right = (of: Locator) => of.evaluate((el) => el.getBoundingClientRect().right)
      const figure = total(page).locator('> span').last()
      const stood = await right(figure)
      await change(page, 'Dinner', to)
      await expect(page.locator('.roll')).toHaveCount(1)
      const at = (ms: number) =>
        page.evaluate((ms) => {
          for (const a of document.getAnimations()) {
            if (a instanceof CSSTransition) continue
            a.pause()
            a.currentTime = ms
          }
        }, ms)
      await at(0)
      expect(Math.abs((await right(page.locator('.roll-column').last())) - stood)).toBeLessThan(0.5)
      if (name === 'loses') {
        // Its turn is second, 30ms in: until then the old total must not close over it.
        await at(29 * 20)
        expect(Math.abs((await right(page.locator('.roll-column').last())) - stood)).toBeLessThan(0.5)
      }
      await finish(page)
      expect(Math.abs((await right(figure)) - stood)).toBeGreaterThan(10)
    })
  }

  test('a group emptied and started again while it shows rolls from 0.00, not from what it once said', async ({ page }) => {
    await slowed(page, 1)
    await two(page, 3600)
    // Opened with a total already, which is what it must not go back to.
    await page.reload()
    await expect(total(page)).toHaveText('€18.00')
    await page.evaluate(() => window.chit?.remove('Dinner'))
    await expect(page.locator('main')).toContainText('No expenses yet')
    await spend(page, 1000)
    await expect(total(page)).toHaveText('€5.00')
    expect(await rolled(page)).toEqual(['0>5'])
  })

  test('a second change in mid-roll goes on from what is showing to the latest total', async ({ page }) => {
    await slowed(page, 20)
    await two(page, 3600)
    await change(page, 'Dinner', 8400)
    await page.waitForTimeout(600)
    const units = () => page.evaluate(() => { const c = document.querySelectorAll('.roll-column')[1]; return c === undefined ? null : { was: c.getAttribute('data-was'), now: c.textContent, y: new DOMMatrixReadOnly(getComputedStyle(c).transform).m42 / c.getBoundingClientRect().height } })
    const before = await units()
    expect(before?.now).toBe('2')
    await played(page)
    await change(page, 'Dinner', 9000)
    await expect(total(page)).toHaveAttribute('aria-label', '45.00 euros')
    const after = await units()
    expect(after).toMatchObject({ was: '8\n2', now: '5' })
    expect(await rolled(page), 'the tens, already on their way to 4, are left alone').toEqual(['8\n2>5'])
    // One digit further to go, less the little that has moved between the two looks.
    expect((after?.y ?? 0) - (before?.y ?? 0)).toBeGreaterThan(0.6)
    expect((after?.y ?? 0) - (before?.y ?? 0)).toBeLessThanOrEqual(1.001)
    await finish(page)
    await expect(total(page)).toHaveText('€45.00')
  })

  test('says the new total once, at the start, and reads as it throughout', async ({ page }) => {
    await slowed(page, 20)
    await two(page, 3600)
    await page.evaluate(() => {
      const said: string[] = []
      ;(window as unknown as { said: string[] }).said = said
      const el = document.querySelector('main section [role]')
      if (el !== null) new MutationObserver(() => said.push(el.getAttribute('aria-label') ?? '')).observe(el, { attributes: true, attributeFilter: ['aria-label'] })
    })
    await change(page, 'Dinner', 8400)
    await expect(page.locator('.roll')).toHaveCount(1)
    expect(await total(page).textContent()).toBe('€42.00')
    await finish(page)
    expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(['42.00 euros'])
  })

  test('a tap in the middle of a roll does its job', async ({ page }) => {
    await slowed(page, 40)
    await two(page, 3600)
    await change(page, 'Dinner', 8400)
    await expect(page.locator('.roll')).toHaveCount(1)
    await tapNow(page, button(page, 'Add'))
    await expect(page.locator('[data-keypad]')).toBeVisible()
    await page.goBack()
    await expect(total(page)).toHaveText('€42.00')
    await still(page)
  })

  test('nothing runs on opening, reloading or going back', async ({ page }) => {
    await slowed(page, 20)
    const group = await seed(page, LISBON)
    await finish(page)
    await played(page)
    await page.getByRole('link', { name: 'See all' }).click()
    await expect(page.locator('h1')).toHaveText('History')
    await page.goBack()
    await expect(total(page)).toHaveText('€128.40')
    await page.getByRole('link', { name: 'Groups' }).first().click()
    // A seeded phone has no first-run name yet.
    await page.getByRole('textbox').fill('Aleks')
    await button(page, 'Continue as Aleks').click()
    await page.getByRole('link', { name: /Lisbon, March/ }).click()
    await expect(total(page)).toHaveText('€128.40')
    expect(await besides(page, 'screen')).toEqual([])
    await page.reload()
    await expect(total(page)).toHaveText('€128.40')
    await page.waitForTimeout(200)
    expect(await played(page)).toEqual([])
    expect(page.url()).toContain(group)
  })

  test('reduced motion: the new total, at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await slowed(page, 1)
    await two(page, 3600)
    expect(offReduced(await motionDuring(page, async () => void (await change(page, 'Dinner', 8400))))).toEqual([])
    await expect(total(page)).toHaveText('€42.00')
    expect(await played(page)).toEqual([])
  })
})

test.describe('the words over the total', () => {
  const words = (page: Page) => page.locator('main section').first().locator('h2')

  test('crossing sides fades the new words in, the old gone at once, even when no digit changes', async ({ page }) => {
    await slowed(page, 40)
    await two(page, 3600)
    await expect(words(page)).toHaveText('Overall, you’re owed')
    await spend(page, 7200, 'Taxi', 'Theo B.')
    await expect(words(page)).toHaveText('Overall, you owe')
    await expect(total(page)).toHaveText('€18.00')
    // The sections and buttons that change with it fade and slide as Motion 16; nothing else plays.
    expect((await besides(page, 'row')).filter((p) => p.kind !== 'fade' && p.kind !== 'shift')).toEqual([{ kind: 'words', was: '', now: 'Overall, you owe' }])
    const look = (ms: number) =>
      words(page).evaluate((el, ms) => {
        const [a, ...more] = el.getAnimations()
        if (a === undefined || more.length > 0) return null
        a.pause()
        a.currentTime = ms
        const { opacity, transform, scale, filter } = getComputedStyle(el)
        return { opacity: Number(opacity), still: [transform, scale], filter, lasts: a.effect?.getTiming().duration }
      }, ms)
    expect(await look(0)).toEqual({ opacity: 0, still: ['none', 'none'], filter: 'blur(4px)', lasts: 400 * 40 })
    expect((await look(100 * 40))?.opacity, 'slow enough to be seen').toBeLessThan(0.5)
    const half = (await look(200 * 40))?.opacity ?? 0
    expect(half).toBeGreaterThan(0.5)
    expect(half).toBeLessThan(1)
    await tapNow(page, button(page, 'Add'))
    await expect(page.locator('[data-keypad]')).toBeVisible()
    await page.goBack()
    await expect(words(page)).toHaveText('Overall, you owe')
    expect(worded(await played(page)), 'not again on the way back').toEqual([])
  })

  test('a change of side made on another screen fades on the balance, and leaves nothing running', async ({ page }) => {
    await slowed(page, 1)
    await two(page, 3600)
    await spend(page, 7200, 'Taxi', 'Theo B.')
    await expect(words(page)).toHaveText('Overall, you owe')
    await page.getByRole('link', { name: /Taxi/ }).click()
    await button(page, 'Remove').click()
    await expect(button(page, 'Put it back')).toBeVisible()
    await played(page)
    await page.getByRole('link', { name: 'Porto' }).first().click()
    await expect(words(page)).toHaveText('Overall, you’re owed')
    expect(await besides(page, 'screen')).toEqual([{ kind: 'words', was: '', now: 'Overall, you’re owed' }])
    await expect.poll(() => words(page).evaluate((el) => el.getAnimations().length)).toBe(0)
    await expect(words(page)).toHaveCSS('opacity', '1')
  })

  test('a total that changes under the same words leaves them alone, and the first expense has none to change', async ({ page }) => {
    await slowed(page, 1)
    await seed(page, { name: 'Porto', you: 'Aleks R.', others: ['Theo B.'], spends: [] })
    await played(page)
    await spend(page, 3600)
    await expect(total(page)).toHaveText('€18.00')
    await spend(page, 1000)
    await expect(total(page)).toHaveText('€23.00')
    const plays = await played(page)
    expect(plays.some((p) => p.kind === 'roll')).toBe(true)
    expect(worded(plays)).toEqual([])
  })

  test('reduced motion: the new words, at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await slowed(page, 1)
    await two(page, 3600)
    const motions = await motionDuring(page, async () => void (await spend(page, 7200, 'Taxi', 'Theo B.')))
    expect(offReduced(motions)).toEqual([])
    expect(motions.filter((m) => m.on === 'h2')).toEqual([])
    await expect(words(page)).toHaveText('Overall, you owe')
    expect(await besides(page, 'row')).toEqual([])
  })
})

async function phones(browser: Browser, times = 1) {
  const p = await twoPhones(browser)
  for (const page of [p.a, p.t]) {
    await slowed(page, times)
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect(page.locator('[data-sync-footer]')).toHaveText('Up to date', { timeout: 45_000 })
  }
  return p
}

// Theo has said he sent Aleks 18.00.
async function claimed(browser: Browser, times = 1) {
  const p = await phones(browser, times)
  await spend(p.a, 3600)
  await button(p.t, 'Pay Aleks 18.00').click({ timeout: 45_000 })
  await button(p.t, 'I’ve sent Aleks 18.00').click()
  await expect(p.t.locator('h1')).toHaveText('Lisbon, March')
  await expect(button(p.a, 'Yes, it arrived')).toBeVisible({ timeout: 45_000 })
  for (const page of [p.a, p.t]) {
    await expect(total(page)).toHaveText('€18.00')
    await finish(page)
    await played(page)
  }
  return p
}

test.describe('settling draws the line', () => {
  test('confirmed on the balance: after the undo the total rolls to 0.00, and History draws the line once', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await claimed(browser)
    await button(a, 'Yes, it arrived').click()
    await a.waitForTimeout(5_000)
    // Only the undo taking the answers' place (Motion 16).
    expect((await played(a)).map((p) => [p.kind, p.now]), 'nothing else before the undo has run out').toEqual([['fade', expect.stringMatching(/^Confirmed/)]])
    await expect(total(a)).toHaveText('€18.00')
    await expect(total(a)).toHaveText('€0.00', { timeout: 15_000 })
    await still(a)
    const settling = await played(a)
    expect(settling.filter((p) => p.kind === 'roll').map((p) => `${p.was}>${p.now}`)).toEqual(['8>0', '1>'])
    expect(worded(settling)).toEqual(['Everyone is square'])
    // The payer was on the balance: it rolls there, and the line is not theirs to play later.
    await expect(total(t)).toHaveText('€0.00', { timeout: 45_000 })
    expect(await rolled(t)).toEqual(['8>0', '1>'])

    const history = async (page: Page, other: string) => {
      await page.getByRole('link', { name: 'See all' }).click()
      await expect(line(page, other)).toBeVisible()
      const seen = await kinds(page)
      await page.goBack()
      await expect(total(page)).toHaveText('€0.00')
      return seen
    }
    expect(await history(a, 'Theo')).toEqual(['draw'])
    expect(await history(a, 'Theo'), 'drawn once').toEqual([])
    expect(await history(t, 'Aleks')).toEqual([])
    await a.getByRole('link', { name: 'See all' }).click()
    await a.reload()
    await expect(line(a)).toBeVisible()
    expect(await played(a)).toEqual([])
    await close()
  })

  test('confirmed and left at once: History draws the line, and the balance rolls on the way back', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, close } = await claimed(browser)
    await button(a, 'Yes, it arrived').click()
    await a.getByRole('link', { name: 'See all' }).click()
    await expect(line(a)).toBeVisible()
    expect((await kinds(a)).filter((k) => k !== 'fade')).toEqual(['draw'])
    await a.goBack()
    await expect(total(a)).toHaveText('€0.00')
    expect(await rolled(a)).toEqual(['8>0', '1>'])
    await close()
  })

  test('confirmed on the other phone while History shows: drawn in its place, every part by one edge, and its pill works throughout', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await claimed(browser, 40)
    await t.getByRole('link', { name: 'See all' }).click()
    await expect(t.locator('h1')).toHaveText('History')
    await played(t)
    await button(a, 'Yes, it arrived').click()
    const theirs = line(t, 'Aleks')
    await expect(theirs).toBeVisible({ timeout: 45_000 })
    expect((await played(t)).map((p) => p.kind)).toEqual(['draw', 'draw', 'draw'])
    const parts = () =>
      theirs.locator('[data-drawn]').evaluateAll((els) => {
        for (const x of document.getAnimations()) if (x.playState === 'running' && !(x instanceof CSSTransition)) x.pause()
        return els.map((el) => {
          const box = el.getBoundingClientRect()
          const right = Number(/inset\(0px ([-\d.]+)px/.exec(getComputedStyle(el).clipPath)?.[1])
          return { left: box.left, top: box.top, width: box.width, edge: box.right - right }
        })
      })
    const drawn = await parts()
    const edges = drawn.map((d) => Math.round(d.edge))
    expect(new Set(edges).size, 'one edge across all three').toBe(1)
    await tapNow(t, theirs.getByRole('button'))
    await expect(t.getByRole('dialog')).toBeVisible()
    await t.evaluate(() => { for (const x of document.getAnimations()) if (x.playState === 'paused') x.finish() })
    await expect(theirs.locator('[data-drawn]').first()).toHaveCSS('clip-path', 'none')
    const places = await theirs.locator('[data-drawn]').evaluateAll((els) => els.map((el) => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, width: b.width } }))
    expect(places, 'it never moves from its place (assertion 18)').toEqual(drawn.map(({ left, top, width }) => ({ left, top, width })))
    await close()
  })

  test('reduced motion: the line is there at once', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, close } = await claimed(browser)
    await a.emulateMedia({ reducedMotion: 'reduce' })
    await button(a, 'Yes, it arrived').click()
    expect(
      offReduced(
        await motionDuring(a, async () => {
          await a.getByRole('link', { name: 'See all' }).click()
          await expect(line(a)).toBeVisible()
        }),
      ),
    ).toEqual([])
    await expect(line(a).locator('[data-drawn]').first()).toHaveCSS('clip-path', 'none')
    await a.goBack()
    await expect(total(a)).toHaveText('€0.00')
    expect(await besides(a, 'row')).toEqual([])
    await close()
  })
})

test.describe('the plan simplifies', () => {
  const settle = (page: Page) => button(page, 'Pay Nkem 22.20')
  const count = (page: Page, which: 'now' | 'before') => page.locator(`[data-count="${which}"]`)
  const opened = (page: Page) => expect(page.locator('h1')).toHaveText('Settle up')

  // When each thing moves, in the page's own milliseconds.
  const timings = (page: Page, times: number) =>
    page.evaluate((times) => {
      const of = (selector: string) =>
        [...document.querySelectorAll(selector)].map((el) =>
          el.getAnimations().map((a) => {
            const { delay, duration } = a.effect?.getTiming() ?? {}
            return [Math.round(Number(delay) / times), Math.round(Number(duration) / times)]
          }),
        )
      return { strike: of('[data-strike]'), now: of('[data-count="now"]'), rows: of('main section li') }
    }, times)

  test('Settle up strikes the old count, drops in the new one, then the others one by one', async ({ page }) => {
    await slowed(page, 100)
    await seed(page, SKI_HOUSE)
    await finish(page)
    await settle(page).click()
    await opened(page)
    const { strike, now, rows } = await timings(page, 100)
    expect(strike).toEqual([[[0, 300]]])
    expect(now).toEqual([[[300, 180], [300, 180]]])
    expect(rows.length).toBeGreaterThan(1)
    expect(rows).toEqual(rows.map((_, i) => [[480 + i * 60, 180]]))
    // The words are whole from the first frame, and my move is not part of it.
    await expect(page.locator('h1 + p')).toHaveText(/^\d+ payments settle the whole group, instead of \d+$/)
    expect(await page.locator('section[aria-labelledby="your-move"]').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
    await finish(page)
    // At rest the old count stays struck, 1px, and nothing is left holding a style.
    await expect.poll(() => page.evaluate(() => document.querySelector('main')?.getAnimations({ subtree: true }).length)).toBe(0)
    const line = await page.locator('[data-strike]').evaluate((el) => ({ height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width, colour: getComputedStyle(el).backgroundColor }))
    expect(line).toEqual({ height: 1, width: (await count(page, 'before').boundingBox())?.width, colour: 'rgb(79, 92, 84)' })
    await expect(count(page, 'now')).toHaveCSS('opacity', '1')
  })

  test('past the sixth, the rest of the rows come in with it', async ({ page }) => {
    const others = ['Ana B.', 'Ben C.', 'Cleo D.', 'Dev E.', 'Eli F.', 'Fay G.', 'Gus H.', 'Hal I.', 'Ida J.']
    await slowed(page, 100)
    // Eight of us owe both Ana and Ben.
    await seed(page, {
      name: 'Big house',
      you: 'Aleks R.',
      others,
      spends: ['Aleks R.', ...others.slice(2)].flatMap((who, i) => [
        { amountMinor: 2000 + i * 200, paidBy: 'Ben C.', among: [who, 'Ben C.'], description: `Thing ${i}` },
        { amountMinor: 3000, paidBy: 'Ana B.', among: [who, 'Ana B.'], description: `House ${i}` },
      ]),
    })
    await finish(page)
    await button(page, /^(Settle|Pay) /).click()
    await opened(page)
    const { rows } = await timings(page, 100)
    expect(rows.length).toBeGreaterThan(6)
    expect(rows.map(([a]) => a?.[0])).toEqual(rows.map((_, i) => 480 + Math.min(i, 5) * 60))
  })

  test('“I’ve sent” is there in the first frame, and works at once', async ({ page }) => {
    await slowed(page, 100)
    await seed(page, SKI_HOUSE)
    await finish(page)
    await page.evaluate(() => {
      const look = () => {
        if (document.querySelector('[data-strike]') === null) return requestAnimationFrame(look)
        const sent = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('I’ve sent'))
        const box = sent?.getBoundingClientRect()
        const top = box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        ;(window as unknown as { first: unknown }).first = { there: sent?.contains(top ?? null) === true, moving: document.getAnimations().length > 0 }
      }
      requestAnimationFrame(look)
    })
    await settle(page).click()
    const sent = button(page, 'I’ve sent Nkem 22.20')
    await tapNow(page, sent)
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    await expect(page.locator('main')).toContainText('on its way to Nkem')
    expect(await page.evaluate(() => (window as unknown as { first: unknown }).first)).toEqual({ there: true, moving: true })
  })

  test('nothing runs on reload, on back, from every position, or where the plan saves nothing', async ({ page }) => {
    await slowed(page, 1)
    await seed(page, SKI_HOUSE)
    await still(page)
    await settle(page).click()
    await opened(page)
    expect(await kinds(page)).toEqual(expect.arrayContaining(['strike', 'drop', 'row']))
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    await page.goForward()
    await opened(page)
    expect(await played(page), 'forward, from the balance').toEqual([])
    await page.getByRole('link', { name: 'See every position' }).click()
    await expect(page.locator('h1')).not.toHaveText('Settle up')
    await page.goBack()
    await opened(page)
    expect(await played(page), 'back').toEqual([])
    await page.getByRole('link', { name: 'See every position' }).click()
    await page.getByRole('link', { name: 'Settle up' }).first().click()
    await opened(page)
    expect(await played(page), 'the link back').toEqual([])
    await page.reload()
    await opened(page)
    await expect(count(page, 'before')).toBeVisible()
    expect(await played(page), 'reload').toEqual([])

    await seed(page, FLAT_4B)
    await still(page)
    await played(page)
    await button(page, 'Pay Maya 12.40').click()
    await opened(page)
    await expect(page.locator('main')).toContainText('Nothing to simplify')
    expect(await played(page), 'nothing saved').toEqual([])
  })

  test('reduced motion: the struck count, the new one and every row, at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await slowed(page, 1)
    await seed(page, SKI_HOUSE)
    expect(offReduced(await motionDuring(page, () => settle(page).click()))).toEqual([])
    await opened(page)
    await expect(page.locator('[data-strike]')).toBeVisible()
    expect((await played(page)).filter((p) => p.kind !== 'row' || !/paid/.test(p.now)), 'all but the seeded rows of Recent').toEqual([])
  })
})

test.describe('what you sent travels', () => {
  const sent = (page: Page) => button(page, 'I’ve sent Nkem 22.20')
  const waiting = (page: Page) => page.locator('main [data-claim]')
  const captured = (page: Page) =>
    page.evaluate(() => [...new Set(document.getAnimations().flatMap((a) => (a.effect as KeyframeEffect).pseudoElement?.match(/^::view-transition-group\((.*)\)$/)?.[1] ?? []))].sort())
  // From the first frame the balance shows: what is on it, once per change.
  const watch = (page: Page) =>
    page.evaluate(() => {
      const frames: string[] = []
      ;(window as unknown as { frames: string[] }).frames = frames
      const look = () => {
        const title = document.querySelector('h1')?.textContent ?? 'BLANK'
        const button = [...document.querySelectorAll('button')].some((b) => b.textContent?.startsWith('I’ve sent'))
        const card = document.querySelector('main [data-claim]')?.textContent ?? ''
        const now = `${title}${button ? ' + I’ve sent' : ''}${card ? ` + ${card}` : ''}`
        if (frames.at(-1) !== now) frames.push(now)
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
  const seen = (page: Page) => page.evaluate(() => (window as unknown as { frames: string[] }).frames)
  async function onPlan(page: Page, times: number) {
    await slowed(page, times)
    await seed(page, SKI_HOUSE)
    await finish(page)
    await button(page, 'Pay Nkem 22.20').click()
    await expect(page.locator('h1')).toHaveText('Settle up')
    await finish(page)
    await played(page)
  }

  test('the Your move card becomes the waiting card on the balance, 280ms; the claim is written first and the button is gone at once', async ({ page }) => {
    await onPlan(page, 40)
    await watch(page)
    await sent(page).click()
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    await expect.poll(() => captured(page)).toEqual(['sent'])
    const timing = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => (a.effect as KeyframeEffect).pseudoElement === '::view-transition-group(sent)')
        .map((a) => Math.round(Number(a.effect?.getTiming().duration) / 40)),
    )
    expect(new Set(timing)).toEqual(new Set([280]))
    // The new screen is real under the picture: its card, and no button.
    await expect(waiting(page)).toContainText('on its way to Nkem')
    await expect(sent(page)).toHaveCount(0)
    await page.evaluate(() => {
      for (const a of document.getAnimations()) if (!(a instanceof CSSTransition)) a.finish()
    })
    await expect.poll(() => captured(page)).toEqual([])
    const frames = await seen(page)
    expect(frames[0]).toMatch(/^Settle up \+ I’ve sent$/)
    // Its first frame already has the card, written before anything moved, and no button.
    expect(frames.slice(1).every((f) => f.startsWith('Ski house, Jan') && !f.includes('I’ve sent') && f.includes('on its way to Nkem')), frames.join(' | ')).toBe(true)
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('view-transition-name') + [...document.querySelectorAll('[style*="view-transition-name"]')].length)).toBe('0')
  })

  test('a tap in the middle does its job, and a touch ends it', async ({ page }) => {
    await onPlan(page, 60)
    await sent(page).click()
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    await expect.poll(() => captured(page)).toEqual(['sent'])
    await tapNow(page, button(page, 'Add'))
    await expect(page.locator('[data-keypad]')).toBeVisible()
    await expect.poll(() => captured(page)).toEqual([])
  })

  test('a refused claim plays nothing: the plan stays, its button still there', async ({ page }) => {
    await onPlan(page, 40)
    await page.evaluate(() => {
      const refuse = () => {
        throw new DOMException('refused', 'UnknownError')
      }
      IDBObjectStore.prototype.put = refuse
      IDBObjectStore.prototype.add = refuse
    })
    await sent(page).click()
    await page.waitForTimeout(1_000)
    await expect(page.locator('h1')).toHaveText('Settle up')
    await expect(sent(page)).toBeVisible()
    await expect(page.locator('main')).not.toContainText('on its way to Nkem')
    expect(await captured(page)).toEqual([])
    expect(await played(page)).toEqual([])
  })

  test('nothing travels without a claim: the link back, back, forward and reload', async ({ page }) => {
    await onPlan(page, 1)
    const onBalance = () => expect(page.locator('h1')).toHaveText('Ski house, Jan')
    await page.getByRole('link', { name: 'Ski house, Jan' }).first().click()
    await onBalance()
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('Settle up')
    await page.goForward()
    await onBalance()
    await page.reload()
    await onBalance()
    expect((await played(page)).filter((p) => p.kind === 'screen')).toEqual([])
  })

  test('reduced motion: the balance fades in, 120ms', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await onPlan(page, 1)
    const motions = await motionDuring(page, () => sent(page).click())
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    await expect(waiting(page)).toContainText('on its way to Nkem')
    expect(offReduced(motions)).toEqual([])
    expect(motions.filter((m) => m.on === 'div' && m.moves === 'opacity')).toEqual([{ on: 'div', moves: 'opacity', ms: 120 }])
    expect((await played(page)).filter((p) => p.kind === 'screen')).toEqual([])
  })
})

test.describe('choosing a version', () => {
  // Within a pixel: engines round the same box differently.
  const near = (is: number, should: number) => expect(Math.abs(is - should), `${is} is not ${should}`).toBeLessThanOrEqual(1)
  const footer = (page: Page) => page.locator('[data-sync-footer]')
  const card = (page: Page, who: string) => page.locator('[data-version]').filter({ has: page.getByText(who, { exact: true }) })

  // Both phones on the decision screen: Aleks made it 150.00 and Theo 180.00.
  async function deciding(browser: Browser, times: number) {
    const p = await twoPhones(browser)
    await spend(p.a, 12000, 'Boat ticket')
    await expect(button(p.t, 'Pay Aleks 60.00')).toBeVisible({ timeout: 45_000 })
    await p.aNet.cut()
    await p.tNet.cut()
    await change(p.a, 'Boat ticket', 15000)
    await change(p.t, 'Boat ticket', 18000)
    p.aNet.restore()
    p.tNet.restore()
    for (const page of [p.a, p.t]) {
      await expect(button(page, 'Choose a version')).toBeVisible({ timeout: 45_000 })
      await expect(footer(page)).toHaveText('Up to date', { timeout: 45_000 })
      await slowed(page, times)
      await page.reload()
      await button(page, 'Choose a version').click()
      await expect(card(page, 'Theo').or(card(page, 'You')).first()).toBeVisible()
      await expect(footer(page)).toHaveText('Up to date', { timeout: 45_000 })
    }
    return p
  }

  // What every frame had on it, from now on.
  const watch = (page: Page) =>
    page.evaluate(() => {
      const frames: string[] = []
      ;(window as unknown as { frames: string[] }).frames = frames
      const look = () => {
        const title = document.querySelector('h1')?.textContent ?? 'BLANK'
        const now = `${title}${document.querySelector('[data-attend]') === null ? '' : ' + dark card'}`
        if (frames.at(-1) !== now) frames.push(now)
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
  const seen = (page: Page) => page.evaluate(() => (window as unknown as { frames: string[] }).frames)
  const DECIDING = 'Two versions of Boat ticket need your decision + dark card'

  const captured = (page: Page) =>
    page.evaluate(() => [...new Set(document.getAnimations().flatMap((a) => (a.effect as KeyframeEffect).pseudoElement?.match(/^::view-transition-group\((.*)\)$/)?.[1] ?? []))].sort())
  // Where a captured part is, `at` from 0 to 1 of the way.
  const look = (page: Page, name: string, at: number) =>
    page.evaluate(([name, at]) => {
      for (const a of document.getAnimations()) {
        if (a instanceof CSSTransition) continue
        a.pause()
        a.currentTime = Number(a.effect?.getTiming().duration) * at
      }
      const s = getComputedStyle(document.documentElement, `::view-transition-group(${name})`)
      return { width: Number.parseFloat(s.width), height: Number.parseFloat(s.height), translate: s.translate, clip: s.clipPath }
    }, [name, at] as const)
  // A window still changing size when a transition starts ends it; a person's has settled.
  const short = async (page: Page) => {
    await page.setViewportSize({ width: 412, height: 560 })
    await page.evaluate(() => new Promise<void>((done) => {
      const settled = () => (innerHeight === 560 ? requestAnimationFrame(() => requestAnimationFrame(() => done())) : requestAnimationFrame(settled))
      settled()
    }))
  }
  const over = (page: Page) => expect.poll(() => captured(page)).toEqual([])

  test('its card grows into the expense, the other leaves by its own side, Before folds, and no frame is blank', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, close } = await deciding(browser, 60)
    const box = await card(a, 'You').boundingBox()
    const other = await card(a, 'Theo').boundingBox()
    await watch(a)
    await button(a, 'Keep my 150.00').click()
    await expect(a.locator('h1')).toHaveText('Boat ticket')
    await expect.poll(() => captured(a), { message: 'only what moves; never the page' }).toEqual(['before', 'chosen', 'other-0'])
    await expect.poll(() => seen(a)).toEqual([DECIDING, 'Boat ticket'])

    // The overlay lets every point through, without a touch to end it first.
    const edit = await button(a, 'Edit').evaluate((el) => {
      const b = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    })
    expect(edit).toBe(true)

    // The card's words are gone before the expense's can be read.
    for (const at of [0, 0.1, 0.2, 0.3, 0.5, 0.8, 1]) {
      await look(a, 'chosen', at)
      const [old, now] = await a.evaluate(() => ['old', 'new'].map((x) => Number(getComputedStyle(document.documentElement, `::view-transition-${x}(chosen)`).opacity)))
      expect(Math.min(old ?? 1, now ?? 1), `both readable at ${at}`).toBeLessThan(0.1)
    }

    const start = await look(a, 'chosen', 0)
    near(start.width, box?.width ?? 0)
    near(start.height, box?.height ?? 0)
    expect(Number.parseFloat((await look(a, 'other-0', 0)).translate) || 0).toBe(0)
    const gone = Number.parseFloat((await look(a, 'other-0', 1)).translate)
    expect(Math.sign(gone)).toBe((other?.x ?? 0) > (box?.x ?? 0) ? 1 : -1)
    expect((await look(a, 'before', 0)).clip).toMatch(/^inset\(0(px)?/)
    const folded = await look(a, 'before', 1)
    near(Number(/([\d.]+)px\)$/.exec(folded.clip)?.[1]), folded.height)
    const end = await look(a, 'chosen', 1)
    near(end.width, (await a.locator('[data-grows]').boundingBox())?.width ?? 0)

    await a.evaluate(() => { for (const x of document.getAnimations()) x.finish() })
    await over(a)
    expect(await a.evaluate(() => document.querySelectorAll('[style*="view-transition"]').length)).toBe(0)
    expect(await seen(a)).toEqual([DECIDING, 'Boat ticket'])
    await played(a)
    await a.reload()
    await expect(a.locator('h1')).toHaveText('Boat ticket')
    expect(await played(a), 'not on reload').toEqual([])
    await close()
  })

  test('a tap in the middle does its job, and a touch on what moves ends it', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, t, close } = await deciding(browser, 60)
    await button(a, 'Keep my 150.00').click()
    await expect(a.locator('h1')).toHaveText('Boat ticket')
    // The same on Theo's phone, who only watched.
    await expect(t.locator('h1')).toHaveText('Boat ticket', { timeout: 45_000 })
    await expect.poll(() => captured(t)).toEqual(['before', 'chosen', 'other-0'])
    await expect.poll(() => captured(a)).toContain('chosen')
    await tapNow(a, button(a, 'Edit'))
    await expect(a.locator('[data-keypad]')).toBeVisible()
    await over(a)
    await tapNow(t, t.locator('h1'))
    await over(t)
    await expect(t.locator('h1')).toBeVisible()
    await close()
  })

  test('decided on the other phone, it plays the same way', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, t, close } = await deciding(browser, 60)
    const box = await card(t, 'Aleks').boundingBox()
    await watch(t)
    await button(a, 'Keep my 150.00').click()
    await expect(t.locator('h1')).toHaveText('Boat ticket', { timeout: 45_000 })
    await expect.poll(() => captured(t)).toEqual(['before', 'chosen', 'other-0'])
    await expect.poll(() => seen(t)).toEqual([DECIDING, 'Boat ticket'])
    near((await look(t, 'chosen', 0)).width, box?.width ?? 0)
    await close()
  })

  test('what the scroller hides stays hidden: nothing is drawn over the actions', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, close } = await deciding(browser, 60)
    await short(a)
    const under = (selector: string) =>
      a.locator(selector).evaluate((el) => Math.max(0, el.getBoundingClientRect().bottom - (el.closest('[data-scroller]')?.getBoundingClientRect().bottom ?? 0)))
    const bottom = (clip: string) => Number(/^inset\(\S+ \S+ ([\d.]+)px/.exec(clip)?.[1])
    const version = await card(a, 'You').getAttribute('data-version')
    const card0 = await under(`[data-version="${version}"]`)
    expect(card0).toBeGreaterThan(10)
    await button(a, 'Keep my 150.00').click()
    await expect(a.locator('h1')).toHaveText('Boat ticket')
    await expect.poll(() => captured(a)).toContain('chosen')
    near(bottom((await look(a, 'chosen', 0)).clip), card0)
    const screen = await under('[data-grows]')
    expect(screen).toBeGreaterThan(10)
    near(bottom((await look(a, 'chosen', 1)).clip), screen)
    await close()
  })

  test('left in the instant before the screen changes: they stay where they went, and nothing plays', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, close } = await deciding(browser, 60)
    await a.evaluate(() => {
      const start = document.startViewTransition.bind(document)
      document.startViewTransition = ((change: () => void) =>
        start(async () => {
          const gone = new Promise((done) => addEventListener('popstate', () => setTimeout(done, 50), { once: true }))
          history.back()
          await gone
          change()
        })) as typeof document.startViewTransition
    })
    await button(a, 'Keep my 150.00').click()
    await expect(a.locator('h1')).toHaveText('Lisbon, March')
    await a.waitForTimeout(300)
    await expect(a.locator('h1')).toHaveText('Lisbon, March')
    expect(a.url()).not.toContain('/e/')
    expect(await captured(a)).toEqual([])
    await close()
  })

  for (const flagged of [false, true]) {
    test(`going back in the middle ends it${flagged ? ', when the phone has drawn its own swipe' : ''}`, async ({ browser }) => {
      test.setTimeout(180_000)
      const { a, close } = await deciding(browser, 60)
      await button(a, 'Keep my 150.00').click()
      await expect(a.locator('h1')).toHaveText('Boat ticket')
      await expect.poll(() => captured(a)).toContain('chosen')
      await played(a)
      if (flagged) await a.evaluate(() => void dispatchEvent(new PopStateEvent('popstate', { hasUAVisualTransition: true })))
      else {
        await a.goBack()
        await expect(a.locator('h1')).toHaveText('Lisbon, March')
      }
      await expect.poll(() => captured(a)).not.toContain('chosen')
      expect((await played(a)).filter((p) => /chosen|other|before/.test(p.now))).toEqual([])
      await close()
    })
  }

  test('reduced motion: the expense’s screen fades in, 120ms, and no frame is blank', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, close } = await deciding(browser, 1)
    await a.emulateMedia({ reducedMotion: 'reduce' })
    await watch(a)
    const motions = await motionDuring(a, () => button(a, 'Keep my 150.00').click())
    await expect(a.locator('h1')).toHaveText('Boat ticket')
    expect(offReduced(motions)).toEqual([])
    expect(motions.filter((m) => m.on === 'div')).toEqual([{ on: 'div', moves: 'opacity', ms: 120 }])
    expect((await played(a)).map((p) => p.kind)).toEqual(['row'])
    expect(await seen(a)).toEqual([DECIDING, 'Boat ticket'])
    await close()
  })

  async function three(browser: Browser) {
    const p = await twoPhones(browser)
    await p.a.evaluate(() => window.chit?.member('Maya O.'))
    const invite = await p.a.evaluate(() => window.chit?.invite('Maya O.'))
    if (invite === undefined) throw new Error('no invite')
    await expect(footer(p.a)).toHaveText('Up to date', { timeout: 45_000 })
    const context = await browser.newContext()
    const m = await context.newPage()
    const mNet = await link(context)
    await ready(m)
    expect(await m.evaluate((url) => window.chit?.join(url), invite)).toBe('joined')
    await spend(p.a, 12000, 'Boat ticket')
    for (const page of [p.t, m]) await expect(page.locator('main')).toContainText('Boat ticket', { timeout: 45_000 })
    for (const net of [p.aNet, p.tNet, mNet]) await net.cut()
    await change(p.a, 'Boat ticket', 15000)
    await change(p.t, 'Boat ticket', 18000)
    await change(m, 'Boat ticket', 9000)
    for (const net of [p.aNet, p.tNet, mNet]) net.restore()
    await slowed(p.a, 60)
    await p.a.reload()
    await button(p.a, 'Choose a version').click({ timeout: 45_000 })
    await expect(p.a.locator('[data-version]')).toHaveCount(3, { timeout: 45_000 })
    return { a: p.a, close: async () => Promise.all([context.close(), p.close()]) }
  }

  test('with three versions every other card leaves, each by its own side', async ({ browser }) => {
    test.setTimeout(240_000)
    const p = await three(browser)
    const columns = await p.a.locator('[data-version]').evaluateAll((els) => els.flatMap((el, i) => (el.textContent?.startsWith('YYou') ? [] : [i % 2 === 0 ? -1 : 1])))
    await button(p.a, 'Keep my 150.00').click()
    await expect(p.a.locator('h1')).toHaveText('Boat ticket')
    await expect.poll(() => captured(p.a)).toEqual(['before', 'chosen', 'other-0', 'other-1'])
    for (const [i, side] of columns.entries()) expect(Math.sign(Number.parseFloat((await look(p.a, `other-${i}`, 1)).translate))).toBe(side)
    await p.close()
  })

  test('a card chosen while it is scrolled out of sight comes up from under the actions, never over them', async ({ browser }) => {
    test.setTimeout(240_000)
    const { a, close } = await three(browser)
    await short(a)
    const last = a.locator('[data-version]').last()
    const scroller = () => a.locator('[data-scroller]').evaluate((el) => el.getBoundingClientRect().bottom)
    expect((await last.boundingBox())?.y).toBeGreaterThan(await scroller())
    await a.getByRole('button', { name: /^Keep/ }).last().click()
    await expect(a.locator('h1')).toHaveText('Boat ticket')
    const floor = await scroller()
    for (const at of [0, 0.05, 0.1, 0.2, 0.4, 0.7, 1]) {
      const { height, clip } = await look(a, 'chosen', at)
      const top = await a.evaluate(() => new DOMMatrixReadOnly(getComputedStyle(document.documentElement, '::view-transition-group(chosen)').transform).m42)
      expect(top + height - Number(/^inset\(\S+ \S+ ([\d.]+)px/.exec(clip)?.[1]), `its edge at ${at}`).toBeLessThanOrEqual(floor + 1)
    }
    await close()
  })
})

// The line through a removed amount, as it rests (DESIGN §3 Motion 13): null where there is none.
const strikeOn = (amount: Locator) =>
  amount.evaluate((el) => {
    const line = el.querySelector('[data-strike]')
    if (line === null) return null
    const [box, figure] = [line.getBoundingClientRect(), el.getBoundingClientRect()]
    if (box.width === 0) return { across: 0, hidden: line.getAttribute('aria-hidden'), text: el.textContent }
    return { across: Math.round((box.width / figure.width) * 100), height: box.height, colour: getComputedStyle(line).backgroundColor, ink: getComputedStyle(el).color, middle: Math.abs(box.top - (figure.top + figure.height / 2)) <= 1, hidden: line.getAttribute('aria-hidden'), text: el.textContent }
  })
const INK_SECONDARY = 'rgb(79, 92, 84)'

test.describe('a removed amount rests struck through', () => {
  test('on the expense’s own screen and in History, the amount only, saying nothing more', async ({ page }) => {
    await slowed(page, 1)
    await two(page, 3600)
    await spend(page, 1000, 'Coffee')
    await still(page)
    await page.getByRole('link', { name: /Dinner/ }).click()
    const figure = page.locator('main [data-figure]')
    await expect(figure).toHaveText('36.00')
    const live = await strikeOn(figure)
    expect(live === null || live.across === 0, 'live: no line').toBe(true)
    await button(page, 'Remove').click()
    await expect(button(page, 'Put it back')).toBeVisible()
    await finish(page)
    expect(await strikeOn(figure)).toEqual({ across: 100, height: 1, colour: INK_SECONDARY, ink: INK_SECONDARY, middle: true, hidden: 'true', text: '36.00' })
    expect(await page.locator('main h1 [data-strike]').count(), 'the name is not struck').toBe(0)

    await page.getByRole('link', { name: 'Porto' }).first().click()
    await page.getByRole('link', { name: 'See all' }).click()
    await expect(page.locator('h1')).toHaveText('History')
    const row = (name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) })
    const amountOf = (name: string) => row(name).locator('[data-amount]')
    expect(await strikeOn(amountOf('Dinner'))).toEqual({ across: 100, height: 1, colour: INK_SECONDARY, ink: INK_SECONDARY, middle: true, hidden: 'true', text: '36.00' })
    expect(await row('Dinner').locator('[data-name] [data-strike]').count()).toBe(0)
    expect(await strikeOn(amountOf('Coffee'))).toBeNull()

    await row('Dinner').click()
    await button(page, 'Put it back').click()
    await expect(button(page, 'Remove')).toBeVisible()
    await finish(page)
    const back = await strikeOn(figure)
    expect(back === null || back.across === 0, 'put back: no line').toBe(true)
  })

  test('a row from before a settlement keeps the colour and has no line; one removed after has both', async ({ browser }) => {
    test.setTimeout(150_000)
    const { a, close } = await claimed(browser)
    await button(a, 'Yes, it arrived').click()
    await expect(total(a)).toHaveText('€0.00', { timeout: 15_000 })
    await spend(a, 900, 'Tram')
    await expect(a.getByRole('link', { name: /^Tram/ })).toBeVisible()
    await a.evaluate(() => window.chit?.remove('Tram'))
    await a.getByRole('link', { name: 'See all' }).click()
    await expect(line(a)).toBeVisible()
    const amountOf = (name: string) => a.getByRole('link', { name: new RegExp(`^${name}`) }).locator('[data-amount]')
    await expect(amountOf('Taxi')).toHaveCSS('color', INK_SECONDARY)
    expect(await strikeOn(amountOf('Taxi')), 'it still happened').toBeNull()
    expect(await strikeOn(amountOf('Tram'))).toEqual({ across: 100, height: 1, colour: INK_SECONDARY, ink: INK_SECONDARY, middle: true, hidden: 'true', text: '9.00' })
    await close()
  })
})

test.describe('Remove draws a line, Put it back draws it out', () => {
  const figure = (page: Page) => page.locator('main [data-figure]')
  // The line now, held where it is: its left edge and how far across, against the figure's.
  const lineAt = (page: Page, at: number) =>
    figure(page).evaluate((el, at) => {
      const line = el.querySelector('[data-strike]')
      for (const a of line?.getAnimations() ?? []) {
        a.pause()
        a.currentTime = Number(a.effect?.getTiming().duration) * at
      }
      if (line === null) return null
      const [box, whole] = [line.getBoundingClientRect(), el.getBoundingClientRect()]
      return { left: Math.round(box.left - whole.left), across: Math.round((box.width / whole.width) * 100), ink: getComputedStyle(el).color }
    }, at)
  const timing = (page: Page, times: number) =>
    figure(page).evaluate((el, times) => el.querySelector('[data-strike]')?.getAnimations().map((a) => [Math.round(Number(a.effect?.getTiming().duration) / times), a.effect?.getTiming().easing]) ?? [], times)
  async function opened(page: Page, times: number) {
    await slowed(page, times)
    await two(page, 3600)
    await spend(page, 1000, 'Coffee')
    await finish(page)
    await page.getByRole('link', { name: /Dinner/ }).click()
    await expect(button(page, 'Remove')).toBeVisible()
    await finish(page)
    await played(page)
  }

  test('the line draws left to right, 300ms, and back out the way it came; the colour changes at once', async ({ page }) => {
    await opened(page, 40)
    await button(page, 'Remove').click()
    await expect(button(page, 'Put it back')).toBeVisible()
    expect(await timing(page, 40)).toEqual([[300, 'ease-out']])
    expect(await lineAt(page, 0)).toEqual({ left: 0, across: 0, ink: INK_SECONDARY })
    expect(await lineAt(page, 0.5)).toEqual(expect.objectContaining({ left: 0 }))
    expect((await lineAt(page, 0.5))?.across).toBeGreaterThan(50)
    await finish(page)
    expect(await lineAt(page, 1)).toEqual({ left: 0, across: 100, ink: INK_SECONDARY })
    // With the quiet card and Put it back fading in, and what is under the card sliding (Motion 16).
    expect((await played(page)).map((p) => p.kind).sort()).toEqual(['fade', 'fade', 'shift', 'shift', 'strike'])

    await button(page, 'Put it back').click()
    await expect(button(page, 'Remove')).toBeVisible()
    await expect(figure(page)).toHaveCSS('color', 'rgb(29, 41, 32)')
    expect(await timing(page, 40)).toEqual([[300, 'ease-out']])
    expect(await lineAt(page, 0)).toEqual({ left: 0, across: 100, ink: 'rgb(29, 41, 32)' })
    const half = await lineAt(page, 0.5)
    expect(half?.left).toBe(0)
    expect(half?.across).toBeLessThan(50)
    await finish(page)
    await expect(figure(page).locator('[data-strike]')).toHaveCount(0)
    expect((await played(page)).map((p) => p.kind).sort()).toEqual(['fade', 'shift', 'shift', 'strike'])
    await expect.poll(() => page.evaluate(() => document.querySelector('main')?.getAnimations({ subtree: true }).length)).toBe(0)
  })

  test('drawn out, the line never comes back before it goes, frame by frame', async ({ page }) => {
    await opened(page, 1)
    await button(page, 'Remove').click()
    await expect(button(page, 'Put it back')).toBeVisible()
    await finish(page)
    await page.evaluate(() => {
      const w = window as unknown as { __across: number[] }
      w.__across = []
      const tick = () => {
        const el = document.querySelector('main [data-figure]')
        const line = el?.querySelector('[data-strike]')
        if (!el || !line) return
        w.__across.push(line.getBoundingClientRect().width / el.getBoundingClientRect().width)
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await button(page, 'Put it back').click()
    await expect(figure(page).locator('[data-strike]')).toHaveCount(0)
    const across = await page.evaluate(() => (window as unknown as { __across: number[] }).__across)
    expect(across.length).toBeGreaterThan(3)
    for (let i = 1; i < across.length; i++) expect(across[i], across.map((a) => a.toFixed(2)).join(' ')).toBeLessThanOrEqual((across[i - 1] ?? 0) + 0.01)
  })

  test('a tap in the middle does its job: Put it back while the line draws takes it back from where it was', async ({ page }) => {
    await opened(page, 100)
    await button(page, 'Remove').click()
    const back = button(page, 'Put it back')
    await expect(back).toBeVisible()
    await page.waitForTimeout(3_000)
    const drawn = await figure(page).evaluate((el) => {
      const line = el.querySelector('[data-strike]')
      return line ? line.getBoundingClientRect().width / el.getBoundingClientRect().width : -1
    })
    expect(drawn).toBeGreaterThan(0)
    expect(drawn).toBeLessThan(1)
    await tapNow(page, back)
    await expect(button(page, 'Remove')).toBeVisible()
    const from = await figure(page).evaluate((el) => {
      const line = el.querySelector('[data-strike]')
      const out = line?.getAnimations()[0]
      out?.pause()
      if (out) out.currentTime = 0
      return line ? line.getBoundingClientRect().width / el.getBoundingClientRect().width : -1
    })
    expect(Math.abs(from - drawn), 'no jump').toBeLessThan(0.2)
    await finish(page)
    await expect(figure(page).locator('[data-strike]')).toHaveCount(0)
    // And back again, at once, while it draws out.
    await tapNow(page, button(page, 'Remove'))
    await expect(back).toBeVisible()
    await finish(page)
    expect((await lineAt(page, 1))?.across).toBe(100)
  })

  test('nothing runs on opening a removed expense, on reload or on going back to it', async ({ page }) => {
    await opened(page, 1)
    await button(page, 'Remove').click()
    await expect(button(page, 'Put it back')).toBeVisible()
    await finish(page)
    await played(page)
    await page.getByRole('link', { name: 'Porto' }).first().click()
    await page.getByRole('link', { name: 'See all' }).click()
    await page.getByRole('link', { name: /^Dinner/ }).click()
    await expect(button(page, 'Put it back')).toBeVisible()
    await finish(page)
    expect((await played(page)).filter((p) => p.kind === 'strike' || p.kind === 'fade' || p.kind === 'shift'), 'opened').toEqual([])
    await page.reload()
    await expect(button(page, 'Put it back')).toBeVisible()
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('History')
    await page.goForward()
    await expect(button(page, 'Put it back')).toBeVisible()
    await finish(page)
    expect((await played(page)).filter((p) => p.kind === 'strike' || p.kind === 'fade' || p.kind === 'shift'), 'reload, back').toEqual([])
    expect((await lineAt(page, 1))?.across).toBe(100)
  })

  // DESIGN §3 Motion 16: the quiet card fades in, and what is under it makes room by sliding.
  const details = (page: Page) => page.locator('main [data-shift="details"]')
  const note = (page: Page) => page.locator('main p', { hasText: 'It no longer counts for anyone' })
  // Where the details list is drawn, its motions held at `at` of the way through.
  const drawnAt = (page: Page, at: number) =>
    details(page).evaluate((el, at) => {
      for (const a of el.getAnimations()) {
        a.pause()
        a.currentTime = Number(a.effect?.getTiming().duration) * at
      }
      return el.getBoundingClientRect().top
    }, at)
  const fadeAt0 = (target: Locator) =>
    target.evaluate((el) => {
      const [a] = el.getAnimations()
      if (a === undefined) return null
      a.pause()
      a.currentTime = 0
      const style = getComputedStyle(el)
      const timing = a.effect?.getTiming()
      return { opacity: style.opacity, filter: style.filter, ms: Number(timing?.duration), easing: timing?.easing }
    })

  test('removed, the quiet card fades in out of a blur and what is under it slides down from where it was; put back, up again', async ({ page }) => {
    await opened(page, 40)
    const top = ((await details(page).boundingBox())?.y ?? 0)
    await button(page, 'Remove').click()
    await expect(button(page, 'Put it back')).toBeVisible()
    expect(await fadeAt0(note(page))).toEqual({ opacity: '0', filter: 'blur(4px)', ms: 400 * 40, easing: 'ease-out' })
    expect(await drawnAt(page, 0), 'starts where it was').toBeCloseTo(top, 0)
    const timing = await details(page).evaluate((el) => el.getAnimations().map((a) => [Number(a.effect?.getTiming().duration), a.effect?.getTiming().easing]))
    expect(timing).toEqual([[260 * 40, expect.stringMatching(/^cubic-bezier/)]])
    const room = ((await note(page).boundingBox())?.height ?? 0) + 20
    expect(await drawnAt(page, 1)).toBeCloseTo(top + room, 0)
    await finish(page)

    await button(page, 'Put it back').click()
    await expect(button(page, 'Remove')).toBeVisible()
    await expect(note(page)).toHaveCount(0)
    expect(await drawnAt(page, 0), 'the card goes at once; the list starts where it was').toBeCloseTo(top + room, 0)
    expect(await drawnAt(page, 1)).toBeCloseTo(top, 0)
    await finish(page)
    await expect.poll(() => page.evaluate(() => document.querySelector('main')?.getAnimations({ subtree: true }).length)).toBe(0)
  })

  test('a tap while the list slides does its job, and it turns back from where it is', async ({ page }) => {
    await opened(page, 100)
    const top = ((await details(page).boundingBox())?.y ?? 0)
    await button(page, 'Remove').click()
    const back = button(page, 'Put it back')
    await expect(back).toBeVisible()
    await page.waitForTimeout(3_000)
    const mid = ((await details(page).boundingBox())?.y ?? 0)
    expect(mid).toBeGreaterThan(top)
    await tapNow(page, back)
    await expect(button(page, 'Remove')).toBeVisible()
    expect(Math.abs((await drawnAt(page, 0)) - mid), 'no jump').toBeLessThan(12)
    await finish(page)
    expect(((await details(page).boundingBox())?.y ?? 0)).toBeCloseTo(top, 0)
  })

  test('reduced motion: the line, there or gone, at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await opened(page, 1)
    expect(offReduced(await motionDuring(page, () => button(page, 'Remove').click()))).toEqual([])
    expect(await lineAt(page, 0)).toEqual({ left: 0, across: 100, ink: INK_SECONDARY })
    expect(offReduced(await motionDuring(page, () => button(page, 'Put it back').click()))).toEqual([])
    await expect(figure(page).locator('[data-strike]')).toHaveCount(0)
    expect((await played(page)).filter((p) => p.kind === 'strike')).toEqual([])
  })
})
