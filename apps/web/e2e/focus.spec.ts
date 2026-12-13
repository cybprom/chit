// Focus the app moves after a touch shows no ring; keyboard focus always does (DESIGN §3 Focus,
// assertion 12). Safari rings an element focused by script after a tap, so a sheet's Cancel on
// open, its opener on close and Put it back after Remove each showed one (owner's iPhone).
import { expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { seed } from './seed.ts'
import { tabToNext, tap, touchDrag } from './touch.ts'

const ME = 'Aleks R.'
const outline = (target: Locator) => target.evaluate((el) => getComputedStyle(el).outlineStyle)
const focused = (page: Page) => page.locator(':focus')
const opener = (page: Page) => page.locator('main li').filter({ hasText: /^.You/ }).getByRole('button').first()
const sheet = (page: Page) => page.getByRole('dialog', { name: 'You' })

async function people(page: Page) {
  const id = await seed(page, { name: 'Porto', you: ME, others: ['Inés R.'], spends: [{ amountMinor: 900, paidBy: 'Inés R.', description: 'Bread' }] })
  await page.goto(`/g/${id}/people`)
  await expect(opener(page)).toBeVisible()
  return id
}

test('a sheet opened and closed by touch moves focus with no ring; the next key brings it back', async ({ page }) => {
  await people(page)
  await tap(page, opener(page))
  await expect(sheet(page)).toHaveCSS('translate', 'none')
  const first = focused(page)
  await expect(first).toHaveCount(1)
  expect(await outline(first)).toBe('none')
  await tabToNext(page)
  expect(await outline(focused(page))).toBe('solid')
  await tap(page, sheet(page).getByRole('button', { name: 'Done', exact: true }))
  await expect(sheet(page)).toHaveCount(0)
  await expect(opener(page)).toBeFocused()
  expect(await outline(opener(page))).toBe('none')
})

test('closed by dragging, the opener takes focus with no ring', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'touch drags run through CDP')
  await people(page)
  await tap(page, opener(page))
  await expect(sheet(page)).toHaveCSS('translate', 'none')
  await touchDrag(page, sheet(page).locator('[data-sheet-handle]'), 400, { steps: 20, ms: 400 })
  await expect(sheet(page)).toHaveCount(0)
  await expect(opener(page)).toBeFocused()
  expect(await outline(opener(page))).toBe('none')
})

test('by keyboard, the sheet opens on a ringed control and Escape rings the opener', async ({ page }) => {
  await people(page)
  await opener(page).focus()
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCSS('translate', 'none')
  expect(await outline(focused(page))).toBe('solid')
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(opener(page)).toBeFocused()
  expect(await outline(opener(page))).toBe('solid')
})

test('Put it back, focused after a tapped Remove, shows no ring', async ({ page }) => {
  const id = await seed(page, { name: 'Porto', you: ME, others: ['Inés R.'], spends: [{ amountMinor: 900, paidBy: 'Aleks R.', description: 'Bread' }] })
  await page.goto(`/g/${id}`)
  await tap(page, page.getByRole('link', { name: /Bread/ }).first())
  await tap(page, page.getByRole('button', { name: 'Remove', exact: true }))
  const back = page.getByRole('button', { name: 'Put it back', exact: true })
  await expect(back).toBeFocused()
  expect(await outline(back)).toBe('none')
})
