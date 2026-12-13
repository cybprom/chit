// Three people pay as the settlement plan says, on three phones; then nobody owes anybody on
// any screen (ADR-0005 amendment 2026-12-11, DESIGN §10.34).
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { link, ready, seed } from './seed.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const hero = (page: Page) => page.locator('main section').first()
const SQUARE = 'Everyone is square€0.00Nothing owed either way.'

test('after everyone follows the plan, every phone reads square, with no row of anyone owing anyone', async ({ browser }) => {
  test.setTimeout(180_000)
  const contexts = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()])
  const [a, t, p] = await Promise.all(contexts.map((c) => c.newPage()))
  if (a === undefined || t === undefined || p === undefined) throw new Error('no pages')
  for (const c of contexts) await link(c)

  // Aleks's group: Theo paid 90.00 for all three, Aleks 30.00 for Aleks and Priya. Directly,
  // Aleks owes Theo 30.00, Priya owes Theo 30.00 and Aleks 15.00. The plan: Aleks pays Theo
  // 15.00, Priya pays Theo 45.00.
  await seed(a, { name: 'Lisbon, March', you: 'Aleks R.', others: ['Theo B.', 'Priya S.'], spends: [] })
  await expect(a.locator('[data-sync-footer]')).toHaveText('Up to date')
  for (const [page, who] of [
    [t, 'Theo B.'],
    [p, 'Priya S.'],
  ] as const) {
    const invite = await a.evaluate((name) => window.tally?.invite(name), who)
    if (invite === undefined) throw new Error('no invite')
    await expect(a.locator('[data-sync-footer]')).toHaveText('Up to date')
    await ready(page)
    expect(await page.evaluate((url) => window.tally?.join(url), invite)).toBe('joined')
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
  }
  await a.evaluate(async () => {
    await window.tally?.spend({ amountMinor: 9000, paidBy: 'Theo B.', description: 'Boat ticket' })
    await window.tally?.spend({ amountMinor: 3000, paidBy: 'Aleks R.', among: ['Aleks R.', 'Priya S.'], description: 'Taxi' })
  })

  // Each pays Theo what the plan says, from the plan.
  for (const [page, amount] of [
    [a, '15.00'],
    [p, '45.00'],
  ] as const) {
    await expect(page.locator('main li', { hasText: 'You pay Theo' })).toContainText(amount, { timeout: 45_000 })
    await button(page, `Pay Theo ${amount}`).click()
    await button(page, `I’ve sent Theo ${amount}`).click()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
  }

  // Theo says each arrived; each confirm waits out its short undo.
  for (const who of ['Aleks', 'Priya']) {
    const asked = t.getByRole('region', { name: new RegExp(`^${who} says they sent you`) })
    await asked.getByRole('button', { name: 'Yes, it arrived' }).click({ timeout: 45_000 })
    await expect(asked).toHaveCount(0, { timeout: 15_000 })
  }

  for (const page of [a, t, p]) {
    await expect(hero(page)).toHaveText(SQUARE, { timeout: 45_000 })
    await expect(page.locator('main')).not.toContainText(/You pay|Pays you|pays you|You owe|Owes you|owes you/)
    await expect(page.getByRole('button', { name: /^(Pay|Settle) / })).toHaveCount(0)
  }
  await Promise.all(contexts.map((c) => c.close()))
})
