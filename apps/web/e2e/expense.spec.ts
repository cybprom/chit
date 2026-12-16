// Expense detail, edit, remove and the group history (07-expense-*, 05-history-*), driven by
// taps on what is visible (touch.ts). Seeded through the console hook, as balance.spec is.
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { darkCards, expectScreenAssertions, INK, moveElements } from './assertions.ts'
import { link, seed } from './seed.ts'
import { tap } from './touch.ts'

const footer = '[data-sync-footer]'
const NINE = ['Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Jonas K.', 'Sam W.', 'Nkem A.', 'Hanna L.']
// 07-expense-*: Fondue night, 42.50, paid by me, split nine ways; dated Sat 7 Mar by the hook.
const SKI = { name: 'Ski house, Jan', you: 'Aleks R.', others: NINE, spends: [{ amountMinor: 4250, paidBy: 'Aleks R.', description: 'Fondue night' }] }

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const recentRow = (page: Page, title: string) => page.locator('section', { has: page.getByRole('heading', { name: 'Recent' }) }).getByRole('link', { name: new RegExp(title) })
const details = (page: Page) => page.locator('main > div > div > ul').first().locator('li')
const lines = (page: Page) => page.locator('[data-history] li p')
const ink = async (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).color)

// A confirmation dialog would fail the test (assertion 21).
const noDialogs = (page: Page) => page.on('dialog', (dialog) => {
  throw new Error(`a dialog appeared: ${dialog.message()}`)
})

async function openDetail(page: Page) {
  await seed(page, SKI)
  await tap(page, recentRow(page, 'Fondue night'))
  await expect(page).toHaveURL(/\/g\/[0-9a-f]+\/e\/[0-9a-f]+$/)
  await expect(page.locator('h1')).toHaveText('Fondue night')
}

async function typeAmount(page: Page, typed: string) {
  for (let i = 0; i < 8; i += 1) await tap(page, button(page, 'Delete'))
  for (const key of typed) await tap(page, button(page, key === '.' ? 'Decimal point' : key))
}

test.describe('expense detail (07-expense-*)', () => {
  test('a Recent row opens the detail: the expense, its details, what happened, Edit and Remove (07-expense-1, -2)', async ({ page }) => {
    await openDetail(page)
    await expect(page.locator('main section').first()).toContainText('€42.50')
    // Which two get the extra cent rotates with the write; I may be one (assertion 22).
    await expect(details(page)).toHaveText(['WhenSat 7 Mar', 'Paid byYYou', 'SplitEqually, all nine', /^Your share4\.7[23]$/, /^Extra cents\S+ and \S+, a cent each$/])
    await expect(lines(page)).toHaveText(['You added this.'])
    await expect(button(page, 'Edit')).toBeVisible()
    await expect(button(page, 'Remove')).toBeVisible()
    // Nothing here is a money move or contested: no terracotta, no dark card (assertions 01–07).
    expect(await moveElements(page)).toEqual([])
    expect(await darkCards(page)).toEqual([])
    await expect(page.locator(footer)).toHaveText('Up to date')
    await expectScreenAssertions(page)
  })

  test('Edit is the add form on what is there; Save writes a new version and says what changed (07-expense-3, -4)', async ({ page }) => {
    await openDetail(page)
    await tap(page, button(page, 'Edit'))
    await expect(page).toHaveURL(/\/edit$/)
    await expect(page.getByRole('heading', { name: 'Edit expense' })).toBeVisible()
    await expect(page.locator('[data-amount]')).toHaveText('Amount€42.50')
    await expect(page.getByLabel('What was it for?')).toHaveValue('Fondue night')
    await expect(page.locator('[data-was]')).toHaveCount(0)
    await expect(button(page, 'Save 42.50')).toBeVisible()
    await typeAmount(page, '46')
    await expect(page.locator('[data-was]')).toHaveText('Was 42.50')
    await expect(page.locator('[data-per-head]')).toHaveText(/^5\.11 each\. The extra 0\.01 will be added to \S+ share\.$/)
    expect(await moveElements(page)).toEqual([])
    await expectScreenAssertions(page)
    await tap(page, button(page, 'Save 46.00'))

    await expect(page).toHaveURL(/\/e\/[0-9a-f]+$/)
    await expect(page.locator('main section').first()).toContainText('€46.00')
    await expect(details(page).nth(3)).toHaveText(/^Your share5\.1[12]$/)
    await expect(lines(page)).toHaveText(['You added this.', /^You changed the amount from 42\.50 to 46\.00\. The extra cent moved to \S+\.$/])
    // The amounts inside the sentence are figures (DESIGN §6 ruling 1).
    await expect(lines(page).nth(1).locator('.type-figure-inline')).toHaveText(['42.50', '46.00'])
  })

  test('Cancel and an unchanged Save leave the expense as it was, writing nothing', async ({ page }) => {
    await openDetail(page)
    await tap(page, button(page, 'Edit'))
    await typeAmount(page, '99')
    await tap(page, button(page, 'Cancel'))
    await expect(page.locator('h1')).toHaveText('Fondue night')
    await tap(page, button(page, 'Edit'))
    await tap(page, button(page, 'Save 42.50'))
    await expect(page).toHaveURL(/\/e\/[0-9a-f]+$/)
    await expect(lines(page)).toHaveText(['You added this.'])
  })

  test('Remove happens at once and Put it back undoes it, exactly as before (07-expense-5, -6, assertion 21)', async ({ page }) => {
    noDialogs(page)
    await openDetail(page)
    const extra = await details(page).nth(4).textContent()
    await tap(page, button(page, 'Remove'))

    await expect(page.getByText('Removed by you. It no longer counts for anyone.')).toBeVisible()
    await expect(button(page, 'Put it back')).toBeFocused()
    await expect(button(page, 'Edit')).toHaveCount(0)
    await expect(button(page, 'Remove')).toHaveCount(0)
    await expect(details(page)).toHaveText(['WhenSat 7 Mar', 'Paid byYYou', 'SplitEqually, all nine', 'Your share0.00', 'Extra centNone'])
    await expect(lines(page).last()).toHaveText('You removed it. It no longer counts.')
    // Removed is a colour, never an opacity, and never the dark card (§3 Motion, assertion 07).
    expect(await ink(page, 'h1')).not.toBe(INK)
    expect(await darkCards(page)).toEqual([])
    await expectScreenAssertions(page)

    await tap(page, button(page, 'Put it back'))
    await expect(button(page, 'Edit')).toBeFocused()
    await expect(lines(page)).toHaveText(['You added this.', 'You removed it.', 'You put it back. It counts again, exactly as before.'])
    await expect(details(page).nth(4)).toHaveText(extra ?? '')
    expect(await ink(page, 'h1')).toBe(INK)
  })
})

test.describe('group history (05-history-*)', () => {
  test('See all opens every expense under the date it was given, newest first; a row opens its detail', async ({ page }) => {
    await seed(page, { ...SKI, spends: [] })
    await page.evaluate(async () => {
      const tally = window.tally
      if (tally === undefined) throw new Error('no dev hook')
      await tally.spend({ amountMinor: 2560, paidBy: 'Inés R.', description: 'Tram passes', date: '2026-03-05' })
      await tally.spend({ amountMinor: 12000, paidBy: 'Maya O.', among: ['Aleks R.', 'Maya O.', 'Theo B.'], description: 'Boat ticket', date: '2026-03-07' })
      await tally.spend({ amountMinor: 4250, paidBy: 'Aleks R.', description: 'Fondue night', date: '2026-03-07' })
      await tally.remove('Tram passes')
    })
    await tap(page, page.getByRole('link', { name: 'See all' }))
    await expect(page).toHaveURL(/\/history$/)
    await expect(page.locator('h1')).toHaveText('History')
    await expect(page.locator('main h2')).toHaveText(['Sat 7 Mar', 'Thu 5 Mar'])
    await expect(page.locator('main li')).toHaveText([
      'YFondue nightYou paid · split nine ways42.50',
      'MBoat ticketMaya paid · split three ways120.00',
      'ITram passesInés paid · you removed it25.60',
    ])
    // Date digits heading a list are figures (assertion 25); never the dark card (assertion 07).
    await expect(page.locator('main h2 .type-figure-plain')).toHaveText(['7', '5'])
    expect(await darkCards(page)).toEqual([])
    expect(await moveElements(page)).toEqual([])
    await expectScreenAssertions(page)

    // I wrote it, though Maya paid: the event names its author.
    await tap(page, page.getByRole('link', { name: /Boat ticket/ }))
    await expect(page.locator('h1')).toHaveText('Boat ticket')
    await expect(page.locator('[data-history] li')).toHaveText(['YYou added this.'])
  })

  test('what is not sent yet is said on the row and under the event, causally, and goes once sent (assertions 15, 16)', async ({ page, context }) => {
    test.setTimeout(90_000)
    const network = await link(context)
    await seed(page, SKI)
    await expect(page.locator(footer)).toHaveText('Up to date')
    await network.cut()
    await expect(page.locator(footer)).toHaveText('Saved on this phone')
    await page.evaluate(() => window.tally?.spend({ amountMinor: 1100, paidBy: 'Aleks R.', description: 'Taxi', date: '2026-03-07' }))
    await tap(page, page.getByRole('link', { name: 'See all' }))
    const taxi = page.locator('main li', { hasText: 'Taxi' })
    await expect(taxi).toHaveText('YTaxiYou paid · not sent yet11.00')
    await tap(page, page.getByRole('link', { name: /Taxi/ }))
    await expect(lines(page)).toHaveText(['You added this.', 'Not sent yet. It reaches everyone when your phone finds signal.'])
    await expectScreenAssertions(page)
    network.restore()
    await expect(page.locator(footer)).toHaveText('Up to date', { timeout: 45_000 })
    await expect(lines(page)).toHaveText(['You added this.'])
  })
})
