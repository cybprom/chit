// The total rolls and the settlement line draws (DESIGN §3 Motion 1 and 4, ADR-0025): where a
// change is first seen, once, and never in the way of a tap.
import { type Browser, expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { motionDuring, offReduced, played, slowed } from './motion.ts'
import { LISBON, link, seed, twoPhones } from './seed.ts'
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
    expect(await played(page), 'the expense’s own screen has no total to roll').toEqual([])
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
    expect(await played(page)).toEqual([])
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
    expect(await played(page)).toEqual([{ kind: 'words', was: '', now: 'Overall, you owe' }])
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
    expect(await played(page)).toEqual([{ kind: 'words', was: '', now: 'Overall, you’re owed' }])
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
    expect(await played(page)).toEqual([])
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
    expect(await played(a), 'nothing before the undo has run out').toEqual([])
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
    expect(await kinds(a)).toEqual(['draw'])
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
    expect(await played(a)).toEqual([])
    await close()
  })
})
