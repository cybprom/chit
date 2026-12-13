// A sheet with a text field and the phone's keyboard (DESIGN §3 Surface, SHEET FIELD): it
// opens at a fixed tall height and keeps it while a search filters, and never sits under
// the keyboard. Two ways a keyboard takes room: Android Chrome resizes the page
// (interactive-widget=resizes-content), iOS Safari only shrinks the visual viewport.
import { type BrowserContext, expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { EMPTY, seed } from './seed.ts'

test.use({ serviceWorkers: 'block' })

const KEYBOARD = 336

const feed = (context: BrowserContext) =>
  context.route('**/rates/EUR', (route) => route.fulfill({ json: { date: new Date().toISOString().slice(0, 10), base: 'EUR', rates: { CHF: '0.938967' } }, headers: { 'access-control-allow-origin': '*' } }))

// iOS: the page keeps its height and the visual viewport shrinks above the keyboard.
const fakeVisualViewport = (page: Page) =>
  page.addInitScript(() => {
    const target = new EventTarget()
    const state = { keyboard: 0 }
    const viewport = Object.defineProperties(target, {
      height: { get: () => window.innerHeight - state.keyboard },
      width: { get: () => window.innerWidth },
      offsetTop: { value: 0 },
      offsetLeft: { value: 0 },
      pageTop: { value: 0 },
      pageLeft: { value: 0 },
      scale: { value: 1 },
    })
    Object.defineProperty(window, 'visualViewport', { get: () => viewport, configurable: true })
    Object.assign(window, {
      keyboard: (px: number) => {
        state.keyboard = px
        target.dispatchEvent(new Event('resize'))
      },
    })
  })

// Done sliding: two reads 50 ms apart agree.
const settled = async (page: Page, sheet: Locator) => {
  await expect
    .poll(async () => {
      const a = (await sheet.boundingBox())?.y
      await page.waitForTimeout(50)
      return a === (await sheet.boundingBox())?.y
    })
    .toBe(true)
}

const openCurrency = async (page: Page): Promise<Locator> => {
  await page.getByRole('button', { name: /^Add/ }).first().click()
  await page.getByRole('button', { name: 'Currency, EUR' }).click()
  const sheet = page.getByRole('dialog', { name: 'Currency' })
  await expect(sheet).toBeVisible()
  await settled(page, sheet)
  return sheet
}

const box = async (locator: Locator) => {
  const b = await locator.boundingBox()
  if (b === null) throw new Error('not rendered')
  return b
}

// Inside the area above the keyboard, whole.
const above = async (locator: Locator, visible: number) => {
  const b = await box(locator)
  expect(b.y).toBeGreaterThanOrEqual(0)
  expect(b.y + b.height).toBeLessThanOrEqual(visible + 0.5)
}

test('the currency sheet keeps its height while the search filters, and the list scrolls under the search', async ({ page }) => {
  await seed(page, EMPTY)
  const sheet = await openCurrency(page)
  const height = (await box(sheet)).height
  const search = sheet.getByRole('searchbox')
  await search.fill('Swiss')
  await expect(sheet.getByRole('button', { name: /^CHF/ })).toBeVisible()
  expect((await box(sheet)).height).toBe(height)
  await search.fill('zzzz')
  await expect(sheet.getByRole('button')).toHaveCount(1)
  expect((await box(sheet)).height).toBe(height)
  await search.fill('')
  // The rows scroll; the search stays where it was.
  const at = (await box(search)).y
  await sheet.locator('li').last().scrollIntoViewIfNeeded()
  expect((await box(search)).y).toBe(at)
})

test('where the keyboard resizes the page, the sheet fits above it with the search and first result in view', async ({ page }) => {
  await seed(page, EMPTY)
  const sheet = await openCurrency(page)
  const size = page.viewportSize()
  if (size === null) throw new Error('no viewport')
  const visible = size.height - KEYBOARD
  await page.setViewportSize({ width: size.width, height: visible })
  await sheet.getByRole('searchbox').fill('Swiss')
  // Once the viewport's resize has reached the page.
  await expect(async () => {
    await above(sheet, visible)
    await above(sheet.getByRole('searchbox'), visible)
    await above(sheet.getByRole('button', { name: /^CHF/ }), visible)
  }).toPass()
})

test('where only the visual viewport shrinks, the sheet follows it above the keyboard', async ({ page }) => {
  await fakeVisualViewport(page)
  await seed(page, EMPTY)
  const sheet = await openCurrency(page)
  const visible = await page.evaluate((px) => {
    ;(window as unknown as { keyboard: (px: number) => void }).keyboard(px)
    return window.innerHeight - px
  }, KEYBOARD)
  await sheet.getByRole('searchbox').fill('Swiss')
  await expect.poll(async () => Math.round((await box(sheet)).y + (await box(sheet)).height)).toBeLessThanOrEqual(visible)
  await above(sheet.getByRole('searchbox'), visible)
  await above(sheet.getByRole('button', { name: /^CHF/ }), visible)
  // The keyboard goes; the sheet comes back down to the bottom of the screen.
  const full = await page.evaluate(() => {
    ;(window as unknown as { keyboard: (px: number) => void }).keyboard(0)
    return window.innerHeight
  })
  await expect.poll(async () => Math.round((await box(sheet)).y + (await box(sheet)).height)).toBe(full)
})

test('a sheet with a typed field, the Rate sheet, also stays above the keyboard', async ({ page, context }) => {
  await feed(context)
  await fakeVisualViewport(page)
  await seed(page, EMPTY)
  const currency = await openCurrency(page)
  await currency.getByRole('searchbox').fill('Swiss')
  await currency.getByRole('button', { name: /^CHF/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.locator('main li button', { hasText: /^Rate/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Rate' })
  await expect(sheet).toBeVisible()
  const visible = await page.evaluate((px) => {
    ;(window as unknown as { keyboard: (px: number) => void }).keyboard(px)
    return window.innerHeight - px
  }, KEYBOARD)
  await expect.poll(async () => Math.round((await box(sheet)).y + (await box(sheet)).height)).toBeLessThanOrEqual(visible)
  await above(sheet.getByRole('textbox').first(), visible)
})
