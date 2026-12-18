// Reopening a settlement on both phones (09-reopen-*), against DESIGN §4 and §5.
import { type Browser, expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { darkCards, expectKeyboardReachesAll, expectScreenAssertions, movePixels } from './assertions.ts'
import { twoPhones } from './seed.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const card = (page: Page, name: string | RegExp) => page.getByRole('region', { name })
const hero = (page: Page) => page.locator('main section').first()
const SQUARE = 'Everyone is square€0.00Nothing owed either way.'

// A person reloads long after the card shows; a test reloads at once. Wait until this phone has
// stored the reopen as told and nothing left to tell, i.e. the write has reached IndexedDB.
const toldStored = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const open = indexedDB.open('chit')
            open.onsuccess = () => {
              const all = open.result.transaction('meta').objectStore('meta').getAllKeys()
              all.onsuccess = () => {
                const key = all.result.map(String).find((k) => k.startsWith('reopened:'))
                if (key === undefined) return resolve(false)
                const get = open.result.transaction('meta').objectStore('meta').get(key)
                get.onsuccess = () => {
                  const note = typeof get.result === 'string' ? (JSON.parse(get.result) as { told: unknown[]; pending: unknown[] }) : null
                  resolve(note !== null && note.told.length > 0 && note.pending.length === 0)
                }
              }
            }
          }),
      ),
    )
    .toBe(true)

// Theo owed Aleks 18.00, sent it, and Aleks said it arrived: settled on both phones.
async function settled(browser: Browser) {
  const phones = await twoPhones(browser)
  const { a, t } = phones
  await a.evaluate(() => window.chit?.spend({ amountMinor: 3600, paidBy: 'Aleks R.', description: 'Taxi to Alfama' }))
  await button(t, 'Pay Aleks 18.00').click({ timeout: 45_000 })
  await button(t, 'I’ve sent Aleks 18.00').click()
  await button(a, 'Yes, it arrived').click({ timeout: 45_000 })
  await expect(hero(a)).toHaveText(SQUARE, { timeout: 15_000 })
  await expect(hero(t)).toHaveText(SQUARE, { timeout: 45_000 })
  return phones
}

const history = async (page: Page) => {
  await page.getByRole('link', { name: 'See all' }).click()
  await expect(page.locator('h1')).toHaveText('History')
}

// Theo asks from the settlement line, with or without a note.
async function ask(t: Page, note: string) {
  await history(t)
  await button(t, 'You and Aleks settled').click()
  const sheet = t.getByRole('dialog', { name: 'You and Aleks settled' })
  await expect(sheet).toContainText('You sent Aleks 18.00 and Aleks said it arrived.')
  await sheet.getByRole('button', { name: 'Ask Aleks to reopen it' }).click()
  const form = t.getByRole('dialog', { name: 'Ask Aleks to reopen?' })
  await expect(form).toContainText('If Aleks agrees, the 18.00 counts as unpaid again and your balances come back. If not, it stays settled.')
  await expect(form).toContainText('Optional. Aleks sees this.')
  if (note !== '') await form.getByRole('textbox', { name: 'Note' }).fill(note)
  await form.getByRole('button', { name: 'Ask Aleks' }).click()
  await expect(form).toHaveCount(0)
}

test('asking leaves the barrier standing with a line beneath; declined, it stays settled and says so (09-reopen-1 … -5, -6b)', async ({ browser }) => {
  test.setTimeout(150_000)
  const { a, t, close } = await settled(browser)
  await ask(t, 'I sent it to the wrong account')

  // The barrier stands: the pill now says the request waits, the taxi is still below it.
  await expect(button(t, 'Asked Aleks to reopen')).toBeVisible()
  await expect(t.locator('main')).toContainText('It stays settled until Aleks answers. You can take the request back.')
  const order = await t.locator('section[aria-label="Asked Aleks to reopen"], main li').evaluateAll((els) => els.map((el) => el.textContent ?? ''))
  expect(order[0]).toContain('Asked Aleks to reopen')
  expect(order.slice(1).join(' ')).toContain('Taxi to Alfama')
  expect(await darkCards(t)).toHaveLength(0)
  await expectScreenAssertions(t)
  await expectKeyboardReachesAll(t)

  // Aleks is asked on the balance: a quiet card, the note, two answers that name what they do.
  const asked = card(a, 'Theo asks to reopen the 18.00 they sent you')
  await expect(asked).toContainText('“I sent it to the wrong account”', { timeout: 45_000 })
  await expect(asked.getByRole('button')).toHaveText(['Reopen it', 'Leave it closed'])
  expect(await darkCards(a)).toHaveLength(0)
  expect(await movePixels(a)).toBe(0)
  await expect(hero(a)).toHaveText(SQUARE)
  await expectScreenAssertions(a)
  await expectKeyboardReachesAll(a)

  // On the group list: under Needs you, a quiet row naming the question (owner, 2026-12-10).
  await a.getByRole('link', { name: 'Groups' }).click()
  // Seeded at the console, so the list asks first run's question first.
  await a.getByRole('textbox').fill('Aleks')
  await button(a, 'Continue as Aleks').click()
  await expect(a.locator('h1')).toHaveText('Groups')
  const needs = a.locator('section', { has: a.getByRole('heading', { name: 'Needs you' }) })
  await expect(needs.locator('li')).toHaveText(["TLisbon, MarchTheo asks to reopen18.00"])
  expect(await movePixels(a)).toBe(0)
  await a.getByRole('link', { name: /^Lisbon, March/ }).click()
  await button(a, 'Leave it closed').click()
  await expect(asked).toHaveCount(0)
  await expect(hero(a)).toHaveText(SQUARE)
  await expect(t.locator('main')).toContainText('Aleks left it closed, so it stays settled. If something is still wrong, talk to Aleks.', { timeout: 45_000 })
  await expect(button(t, 'You and Aleks settled')).toBeVisible()
  await close()
})

test('accepting waits out the short undo, then voids the payment; the asker is told once (09-reopen-6a, §10.36)', async ({ browser }) => {
  test.setTimeout(150_000)
  const { a, t, close } = await settled(browser)
  await ask(t, '')
  const asked = card(a, 'Theo asks to reopen the 18.00 they sent you')
  await expect(asked).toContainText('If you reopen it, it counts as unpaid again. If not, it stays settled.', { timeout: 45_000 })

  // Undo inside the window writes nothing.
  await button(a, 'Reopen it').click()
  await expect(asked.getByRole('status')).toContainText(/^Reopening it ·Undo · \ds$/)
  await asked.getByRole('button', { name: /^Undo/ }).click()
  await expect(button(a, 'Reopen it')).toBeVisible()
  await expect(hero(a)).toHaveText(SQUARE)

  await button(a, 'Reopen it').click()
  await expect(asked).toHaveCount(0, { timeout: 15_000 })
  await expect(hero(a)).toContainText('18.00')

  // Theo, on History when it arrives: the line is gone; on the balance, told once.
  await expect(t.locator('section[aria-label="Asked Aleks to reopen"]')).toHaveCount(0, { timeout: 45_000 })
  await t.getByRole('link', { name: 'Lisbon, March' }).first().click()
  const told = card(t, 'Aleks reopened it')
  await expect(told).toContainText('The 18.00 counts as unpaid again, so your balances are back as they were.')
  await expect(button(t, 'Pay Aleks 18.00')).toBeVisible()
  await toldStored(t)
  await t.reload()
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  await expect(button(t, 'Pay Aleks 18.00')).toBeVisible()
  await expect(told).toHaveCount(0)
  await close()
})

test('the asker takes the request back: the settlement stands as before and the question leaves the other phone', async ({ browser }) => {
  test.setTimeout(150_000)
  const { a, t, close } = await settled(browser)
  await ask(t, '')
  const asked = card(a, 'Theo asks to reopen the 18.00 they sent you')
  await expect(asked).toBeVisible({ timeout: 45_000 })

  await button(t, 'Asked Aleks to reopen').click()
  const sheet = t.getByRole('dialog', { name: 'Asked Aleks to reopen' })
  await expect(sheet).toContainText('It stays settled until Aleks answers.')
  await sheet.getByRole('button', { name: 'Take the request back' }).click()
  await expect(button(t, 'You and Aleks settled')).toBeVisible()
  await expect(t.locator('main')).toContainText('You sent Aleks 18.00 and Aleks said it arrived')
  await expect(asked).toHaveCount(0, { timeout: 45_000 })
  await expect(hero(a)).toHaveText(SQUARE)
  await close()
})
