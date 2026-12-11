// Another currency on the add form (06-add-expense-other-currency, -sheet-currency; DESIGN
// §10.14; ADR-0006). The rate feed is stubbed at the browser: the Worker's own tests cover it.
import { type BrowserContext, expect, type Page, test } from '@playwright/test'
import { expectScreenAssertions } from './assertions.ts'
import { EMPTY, seed } from './seed.ts'

// Routes do not see requests a service worker makes once it controls the page.
test.use({ serviceWorkers: 'block' })

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const rateLine = (page: Page) => page.locator('[data-rate]')
// The on-screen keypad, as a phone types, once the sheet that was open has gone.
const typeAmount = async (page: Page, text: string) => {
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const key of text) await page.getByRole('button', { name: key === '.' ? 'Decimal point' : key, exact: true }).click()
}

const iso = (days: number): string => {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// 1 EUR = 0.938967 CHF, so the suggestion reads 1 CHF = 1.065 EUR: CHF 45.02 is €47.95.
const feed = (context: BrowserContext, days: number) =>
  context.route('**/rates/EUR', (route) => route.fulfill({ json: { date: iso(days), base: 'EUR', rates: { CHF: '0.938967', NGN: '1492.33' } }, headers: { 'access-control-allow-origin': '*' } }))
const noFeed = (context: BrowserContext) => context.route('**/rates/*', (route) => route.abort('internetdisconnected'))

async function chf(page: Page) {
  await page.getByRole('button', { name: /^Add/ }).first().click()
  await expect(page.locator('h1, h2').filter({ hasText: 'New expense' })).toBeVisible()
  await page.getByRole('button', { name: 'Currency, EUR' }).click()
  const sheet = page.getByRole('dialog', { name: 'Currency' })
  await sheet.getByRole('searchbox').fill('Swiss')
  await sheet.getByRole('button', { name: /^CHF/ }).click()
  await expect(page.getByRole('button', { name: 'Currency, CHF' })).toBeVisible()
  await typeAmount(page, '45.02')
}

test('today’s rate fills in as a suggestion; the button names the currency; the expense shows the amount typed and its rate under the group figure', async ({ page, context }) => {
  await feed(context, 0)
  await seed(page, EMPTY)
  await chf(page)
  await expect(rateLine(page)).toHaveText('About €47.95 at today’s rate, fixed when you add it')
  await expect(button(page, 'Add CHF 45.02')).toBeEnabled()
  await expectScreenAssertions(page)
  await page.getByLabel('What was it for?').fill('Lift lockers')
  await button(page, 'Add CHF 45.02').click()
  await expect(page.locator('h1')).toHaveText('Ski house, Jan')

  const recent = page.locator('main li', { hasText: 'Lift lockers' })
  await expect(recent).toContainText('You paid · CHF 45.02')
  await expect(recent).toContainText('47.95')
  await recent.getByRole('link').click()
  await expect(page.locator('main')).toContainText('CHF 45.02 at 1 CHF = 1.065 EUR')
  await expect(page.locator('main section').first()).toContainText('47.95')

  // Its own rate on Edit, as the line says, and the edit keeps it.
  await button(page, 'Edit').click()
  await expect(page.getByRole('button', { name: 'Currency, CHF' })).toBeVisible()
  await expect(rateLine(page)).toHaveText('About €47.95 at the rate it was added at, fixed when you add it')
})

test('offline, the cached rate of any age is used and its age said', async ({ page, context }) => {
  await feed(context, 3)
  await seed(page, EMPTY)
  await chf(page)
  await expect(rateLine(page)).toHaveText('About €47.95 at the rate from 3 days ago, fixed when you add it')
  // The table is kept on the phone: with the feed gone, a fresh form still has it.
  await context.unroute('**/rates/EUR')
  await noFeed(context)
  await page.reload()
  await page.getByRole('button', { name: 'Currency, EUR' }).click()
  await page.getByRole('dialog', { name: 'Currency' }).getByRole('searchbox').fill('CHF')
  await page.getByRole('dialog', { name: 'Currency' }).getByRole('button', { name: /^CHF/ }).click()
  await expect(page.getByRole('button', { name: 'Currency, CHF' })).toBeVisible()
  await typeAmount(page, '45.02')
  await expect(rateLine(page)).toHaveText('About €47.95 at the rate from 3 days ago, fixed when you add it')
  await expect(button(page, 'Add CHF 45.02')).toBeEnabled()
})

test('with no rate on the phone, nothing saves until one is typed; the typed rate is the person’s own', async ({ page, context }) => {
  await noFeed(context)
  await seed(page, EMPTY)
  await chf(page)
  await expect(rateLine(page)).toHaveText('No CHF rate on this phone yet. Type one to add it.')
  await expect(button(page, 'Type a rate')).toBeDisabled()
  await expectScreenAssertions(page)

  await rateLine(page).click()
  const sheet = page.getByRole('dialog', { name: 'Rate' })
  await expect(sheet).toContainText('No rate is saved on this phone yet. Type the one you paid at.')
  await expect(sheet.getByRole('button', { name: 'Type a rate' })).toBeDisabled()
  await sheet.getByLabel('1 CHF in EUR').fill('1.1')
  await sheet.getByRole('button', { name: 'Use this rate' }).click()
  await expect(sheet).toHaveCount(0)
  // 45.02 × 1.1 = 49.522.
  await expect(rateLine(page)).toHaveText('About €49.52 at your rate, fixed when you add it')
  await button(page, 'Add CHF 45.02').click()
  await expect(page.locator('h1')).toHaveText('Ski house, Jan')
  await expect(page.locator('main li', { hasText: 'CHF 45.02' })).toContainText('49.52')
})
