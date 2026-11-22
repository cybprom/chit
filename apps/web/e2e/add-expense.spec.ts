import { expect, type Page, test } from '@playwright/test'
import { ACTION, actionElements, link, ready, seed } from './seed.ts'

const footer = '[data-sync-footer]'
const amount = '[data-amount]'
const DINERS = { name: 'Lisbon, March', you: 'Aleks R.', others: ['Maya O.', 'Theo B.'], spends: [] }
const FOUR = { name: 'Lisbon, March', you: 'Aleks R.', others: ['Maya O.', 'Inés R.', 'Theo B.'], spends: [] }

async function addScreen(page: Page, group: typeof DINERS = DINERS) {
  await seed(page, group)
  await page.getByRole('button', { name: 'ADD THE FIRST ONE' }).click()
  await expect(page).toHaveURL(/\/g\/[0-9a-f]+\/add$/)
  await expect(page.getByText('ADD TO LISBON, MARCH')).toBeVisible()
}

const tap = async (page: Page, keys: string) => {
  for (const key of keys) await page.getByRole('button', { name: key === '.' ? 'Decimal point' : key, exact: true }).click()
}

const recent = (page: Page) => page.locator('main section li')

test.describe('add expense, equal split (screen 01)', () => {
  test('opens with the keypad up and the amount taking input, the rail as its cursor', async ({ page }) => {
    await addScreen(page)
    await expect(page.locator(amount)).toBeFocused()
    await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()
    await expect(page.locator(amount)).toContainText('0.00')
    // Pre-answered: paid by me, everyone in, equally.
    await expect(page.getByRole('button', { name: /PAID BY/ })).toContainText('You')
    await expect(page.getByText('Equally')).toBeVisible()
    for (const name of ['You', 'Maya', 'Theo']) await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
    // Nothing typed: the command says what is missing, and the only yellow is the cursor (06).
    await expect(page.getByRole('button', { name: 'TYPE AN AMOUNT' })).toHaveAttribute('aria-disabled', 'true')
    expect((await actionElements(page)).map((p) => p.owner)).toEqual([''])
    await expect(page.locator('[data-rail]')).toHaveCount(1)
  })

  test('type and save is two taps; the per-head line follows each key; the button repeats the amount', async ({ page }) => {
    await addScreen(page)
    await tap(page, '4')
    await expect(page.getByText('1.34 each, three of you')).toBeVisible()
    await tap(page, '2.5')
    await expect(page.locator(amount)).toContainText('42.5')
    await expect(page.getByText('14.17 each, three of you')).toBeVisible()
    // The one number checked at the table is on screen with the keypad up, not scrolled away.
    await expect(page.getByText('14.17 each, three of you')).toBeInViewport({ ratio: 1 })

    const add = page.getByRole('button', { name: 'ADD 42.50' })
    await expect(add).toHaveCSS('background-color', ACTION)
    // The cursor and the control that performs the same action; nothing else (02, 04, 06).
    const owners = (await actionElements(page)).map((p) => `${p.owner}:${p.ownerText}`)
    expect(owners.sort()).toEqual([':', 'BUTTON:ADD 42.50'])

    await add.click()
    await expect(page).toHaveURL(/\/g\/[0-9a-f]+$/)
    await expect(recent(page)).toHaveText(['you42.50'])
  })

  test('saving offline looks the same: no warning, no disabled state, the same quiet footer (assertion 19)', async ({ page, context }) => {
    const sync = await link(context)
    await addScreen(page)
    await sync.cut()
    await context.setOffline(true)

    await page.getByLabel('What was it for?').fill('Dinner at Ramiro')
    await page.locator(amount).click()
    await tap(page, '88')
    const add = page.getByRole('button', { name: 'ADD 88.00' })
    await expect(add).toHaveCSS('background-color', ACTION)
    await expect(add).not.toHaveAttribute('aria-disabled')
    // The footer is the only place sync is spoken of.
    await expect(page.locator('main')).not.toContainText(/offline|sync|signal|network/i)
    // State 01: the quiet line it says online, one word different (screen 01's note).
    await expect(page.locator(footer)).toHaveText('SAVED ON THIS PHONE · NOTHING WAITING')
    await add.click()

    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect(recent(page)).toHaveText(['Dinner at Ramiro · you88.00'])
  })

  test('with four people the chips take first names and the per-head line stays on screen', async ({ page }) => {
    await addScreen(page, FOUR)
    await tap(page, '42.5')
    await expect(page.locator('main li')).toHaveText(['You', /^(Inés|Maya|Theo)$/, /^(Inés|Maya|Theo)$/, /^(Inés|Maya|Theo)$/])
    await expect(page.getByText('10.63 each, four of you')).toBeInViewport({ ratio: 1 })
  })

  test('two people sharing a first name keep their full names on the chips', async ({ page }) => {
    await addScreen(page, { ...DINERS, others: ['Maya O.', 'Maya K.'] })
    await expect(page.getByRole('button', { name: 'Maya O.', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Maya K.', exact: true })).toBeVisible()
  })

  test('chips leave people out, and the line and the command follow', async ({ page }) => {
    await addScreen(page)
    await tap(page, '30')
    const theo = page.getByRole('button', { name: 'Theo', exact: true })
    await theo.click()
    await expect(theo).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByText('15.00 each, two of you')).toBeVisible()
    await page.getByRole('button', { name: 'You', exact: true }).click()
    await expect(page.getByText('30.00, just Maya O.')).toBeVisible()
    await page.getByRole('button', { name: 'Maya', exact: true }).click()
    await expect(page.getByRole('button', { name: 'PICK WHO SHARED' })).toHaveAttribute('aria-disabled', 'true')
    await theo.click()
    await page.getByRole('button', { name: 'ADD 30.00' }).click()
    // Theo owes me the whole of it.
    await expect(page.getByText('OWES YOU · 1 ENTRY')).toBeVisible()
    await expect(page.locator('main > ul > li')).toHaveText([/Theo B\..*30\.00/])
  })

  test('WHEN offers words before a calendar, on the one sheet', async ({ page }) => {
    await addScreen(page)
    await expect(page.getByRole('button', { name: /WHEN/ })).toContainText('Today')
    await page.getByRole('button', { name: /WHEN/ }).click()
    const sheet = page.getByRole('dialog', { name: 'WHEN' })
    await expect(sheet).toBeVisible()
    await expect(sheet.locator('li').nth(0)).toHaveText('Today')
    await expect(sheet.locator('li').nth(1)).toHaveText('Yesterday')
    await expect(sheet.locator('li').nth(2)).toHaveText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+ [A-Z][a-z]+$/)
    await expect(sheet.locator('li')).toHaveCount(366)
    await expect(sheet.getByRole('button', { name: 'Today' })).toBeFocused()
    await sheet.getByRole('button', { name: 'Yesterday' }).click()
    await expect(sheet).toHaveCount(0)
    await expect(page.getByRole('button', { name: /WHEN/ })).toContainText('Yesterday')
    await expect(page.getByRole('button', { name: /WHEN/ })).toBeFocused()
    // Back on the keypad: the amount still takes input.
    await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()

    await page.getByRole('button', { name: /WHEN/ }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /WHEN/ })).toBeFocused()

    // The date written is the one picked, as this device's calendar has it.
    await tap(page, '9')
    await page.getByRole('button', { name: 'ADD 9.00' }).click()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    const written = await page.evaluate(async () => {
      const at = new Date()
      at.setDate(at.getDate() - 1)
      const yesterday = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
      return { yesterday, dates: (await window.tally?.expenses())?.map((e) => e.date) }
    })
    expect(written.dates).toEqual([written.yesterday])
  })

  test('PAID BY picks the payer on the same sheet', async ({ page }) => {
    await addScreen(page)
    await page.getByRole('button', { name: /PAID BY/ }).click()
    await page.getByRole('dialog', { name: 'PAID BY' }).getByRole('button', { name: 'Theo B.' }).click()
    await expect(page.getByRole('button', { name: /PAID BY/ })).toContainText('Theo B.')
    await tap(page, '36')
    await page.getByRole('button', { name: 'ADD 36.00' }).click()
    await expect(page.getByRole('button', { name: 'PAY THEO 12.00' })).toBeVisible()
  })

  test('typing a description puts the keypad away; tapping the amount brings it back', async ({ page }) => {
    await addScreen(page)
    await page.getByLabel('What was it for?').click()
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0)
    await expect(page.locator('[data-rail]')).toHaveCount(0)
    await page.locator(amount).click()
    await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()
    await expect(page.locator(amount)).toBeFocused()
  })

  test('CLOSE goes back to the group without adding anything', async ({ page }) => {
    await addScreen(page)
    await tap(page, '5')
    await page.getByRole('button', { name: 'CLOSE' }).click()
    await expect(page.getByRole('button', { name: 'ADD THE FIRST ONE' })).toBeVisible()
  })
})

test.describe('create group picks its currency on the sheet (DESIGN §10.42)', () => {
  test('the group is created in the currency picked', async ({ page }) => {
    await ready(page)
    await page.goto('/new')
    await page.getByLabel('WHAT SHOULD PEOPLE CALL YOU?').fill('Aleks R.')
    await page.getByRole('button', { name: 'START' }).click()
    await page.getByLabel('Group name').fill('Kyoto')
    await page.getByRole('button', { name: 'Currency, EUR' }).click()
    const sheet = page.getByRole('dialog', { name: 'EVERYTHING IN' })
    await expect(sheet.getByRole('button', { name: /EUR/ })).toBeFocused()
    await sheet.getByRole('button', { name: /JPY/ }).click()
    await expect(page.getByRole('button', { name: 'Currency, JPY' })).toContainText('¥')
    await page.getByRole('button', { name: 'CREATE KYOTO' }).click()
    await expect(page.locator('h1')).toHaveText('Kyoto')
    // The yen has no minor unit: the glyph beside the amount, and no decimal key.
    await page.getByRole('button', { name: 'ADD THE FIRST ONE' }).click()
    await expect(page.locator(amount)).toContainText('¥')
    await expect(page.locator(amount)).toContainText(/^Amount¥0$/)
    await expect(page.getByRole('button', { name: 'Decimal point' })).toHaveCount(0)
  })
})
