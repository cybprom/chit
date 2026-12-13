// The settlement plan (09-settle-1-action-view, 09-settle-nothing-to-simplify,
// 09-settle-audit-2-every-position) on live data, against DESIGN §5.
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { darkCards, expectFocusRings, expectScreenAssertions, moveElements, movePixels } from './assertions.ts'
import { FLAT_4B, LISBON, SKI_HOUSE, seed } from './seed.ts'

const footer = '[data-sync-footer]'
const section = (page: Page, label: string) => page.locator('section', { has: page.getByRole('heading', { name: label, exact: true }) })

async function plan(page: Page, group: Parameters<typeof seed>[1]) {
  const id = await seed(page, group)
  await page.goto(`/g/${id}/settle`)
  await expect(page.locator('h1')).toHaveText('Settle up')
  return id
}

test.describe('the action view (09-settle-1-action-view)', () => {
  test('my payment, the count block and the others; only the button is terracotta and it repeats my payment (01–05, 08)', async ({ page }) => {
    await plan(page, SKI_HOUSE)
    await expect(page.getByText(/^\d+ payments settle the whole group, instead of \d+$/)).toBeVisible()
    const move = section(page, 'Your move')
    await expect(move).toContainText('Pay Nkem A.€22.20')
    await expect(move).toContainText('Why Nkem, when you never shared an expense?')
    await expect(move).toContainText('You owe 22.20 overall and Nkem is owed exactly 22.20, so one payment settles you both.')
    await expect(move).toContainText('It replaces your five balances with Priya, Theo, Inés, Maya and Jonas.')
    const others = section(page, 'The other four')
    await expect(others).toContainText('Not yours to do')
    await expect(others.locator('li')).toHaveCount(4)
    for (const text of await others.locator('li').allTextContents()) expect(text).toMatch(/^[A-Z]{2}\S+ pays \S+\d+\.\d{2}$/)
    expect((await moveElements(page)).map((p) => [p.tag, p.fill, p.text])).toEqual([['BUTTON', 'terracotta', 'I’ve sent Nkem 22.20']])
    await expect(page.getByText('Tally doesn’t move money. Nkem confirms when it arrives.')).toBeVisible()
    await expect(page.locator(footer)).toBeVisible()
    await expectScreenAssertions(page)
    expect(await darkCards(page)).toEqual([])
  })

  test('nothing to simplify: the count block says so in the same slot, and there is no audit link', async ({ page }) => {
    await plan(page, FLAT_4B)
    await expect(page.locator('main section').first()).toHaveText('Settle upNothing to simplify: one payment was always going to settle you.')
    await expect(page.getByRole('link', { name: 'See every position' })).toHaveCount(0)
    await expect(section(page, 'Your move')).toContainText('Pay Maya O.€12.40')
    await expect(section(page, 'Your move')).not.toContainText('Why')
    await expect(section(page, 'The other one').locator('li')).toHaveText(['JMJonas pays Maya8.00'])
    expect((await moveElements(page)).map((p) => p.text)).toEqual(['I’ve sent Maya 12.40'])
    await expectScreenAssertions(page)
  })

  test('the plan asks nothing of me: no move, zero terracotta', async ({ page }) => {
    await plan(page, LISBON)
    await expect(section(page, 'Your move')).toHaveCount(0)
    await expect(page.getByRole('button')).toHaveCount(0)
    expect(await movePixels(page)).toBe(0)
    await expect(section(page, 'Payments')).toContainText('pays you')
  })

  test('keyboard focus: back, the audit link, the money move (assertion 12)', async ({ page }) => {
    await plan(page, SKI_HOUSE)
    expect(await expectFocusRings(page, 3)).toEqual(['Ski house, Jan', 'See every position', 'I’ve sent Nkem 22.20'])
  })
})

test.describe('every position (09-settle-audit-2-every-position)', () => {
  test('who owes and who is owed overall, the totals, and the check; nothing to do, so no terracotta', async ({ page }) => {
    const id = await plan(page, SKI_HOUSE)
    await page.getByRole('link', { name: 'See every position' }).click()
    await expect(page).toHaveURL(new RegExp(`/g/${id}/settle/positions$`))
    await expect(page.locator('h1')).toHaveText('Every position')
    const owe = section(page, 'Owe overall')
    await expect(owe).toContainText('104.40')
    await expect(owe.locator('li')).toHaveText(['YYouYou owe overall22.20', 'IInés R.Owes overall35.00', 'JJonas K.Owes overall32.20', 'MMaya O.Owes overall15.00'])
    const owed = section(page, 'Owed overall')
    await expect(owed).toContainText('104.40')
    await expect(owed.locator('li')).toHaveText(['PPriya S.Is owed overall64.20', 'NNkem A.Is owed overall22.20', 'TTheo B.Is owed overall18.00'])
    await expect(page.getByText('Owed and owing both come to 104.40')).toBeVisible()
    // Square people in member order, which is by id.
    expect((await page.locator('main li', { hasText: 'Square' }).allTextContents()).sort()).toEqual(['HHanna L.Square0.00', 'SSam W.Square0.00'])
    expect(await movePixels(page)).toBe(0)
    await expectScreenAssertions(page)
    await page.getByRole('link', { name: 'Settle up' }).click()
    await expect(page.locator('h1')).toHaveText('Settle up')
  })
})
