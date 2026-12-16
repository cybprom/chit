// Recovery is social (ADR-0007): a phone loses everything, someone else in the group
// invites that person's other phone, and the wiped phone comes back as the same member.
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { link, ready, seed } from './seed.ts'

const footer = '[data-sync-footer]'
const GROUP = {
  name: 'Lisbon, March',
  you: 'Aleks R.',
  others: ['Theo B.', 'Maya O.'],
  spends: [{ amountMinor: 3600, paidBy: 'Aleks R.', among: ['Aleks R.', 'Theo B.'], description: 'Taxi' }],
}

const people = (page: Page) => page.locator('main li')
// The headline, each balance row and the recent expenses, as this phone shows them.
const balance = async (page: Page) => ({
  headings: await page.locator('main h2').allTextContents(),
  headline: await page.locator('main h2 + [role~="img"]').first().textContent(),
  rows: await page.locator('main li').allTextContents(),
})

const hidden = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })

// As iOS evicting a tab's storage, or the person clearing the site's data: every database
// and the key in it are gone, and the next load is a first run. From a page of the same
// origin that holds no connection, so no browser keeps the delete waiting.
async function wipe(page: Page) {
  await page.goto('/icons/tally-180.png')
  await page.evaluate(async () => {
    for (const db of await indexedDB.databases()) {
      if (db.name === undefined) continue
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(db.name as string)
        request.onsuccess = () => resolve()
        request.onerror = () => reject(request.error)
      })
    }
    localStorage.clear()
    sessionStorage.clear()
  })
}

test('a wiped phone rejoins by a fresh invite to the same member: balances intact, no duplicate member; the used link can be cancelled, and the phone writes as that member again', async ({ browser }) => {
  test.setTimeout(180_000)
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  await link(aleks)
  const id = await seed(a, GROUP)
  const theoUrl = await a.evaluate(() => window.tally?.invite('Theo B.'))
  if (theoUrl === undefined) throw new Error('no invite')
  await expect(a.locator(footer)).toHaveText('Up to date')

  // Theo joins and writes; it reaches the server before the phone is wiped.
  const theo = await browser.newContext()
  const t = await theo.newPage()
  await ready(t)
  expect(await t.evaluate((url) => window.tally?.join(url), theoUrl)).toBe('joined')
  await t.evaluate(() => window.tally?.spend({ amountMinor: 900, paidBy: 'Theo B.', among: ['Theo B.', 'Maya O.'], description: 'Ferry' }))
  await t.goto(`/g/${id}`)
  await expect(t.locator(footer)).toHaveText('Up to date', { timeout: 30_000 })
  await a.goto(`/g/${id}`)
  await expect(a.getByText('Ferry')).toBeVisible({ timeout: 30_000 })
  await expect(t.locator('main li').filter({ hasText: 'Ferry' })).toHaveCount(1)
  const before = await balance(t)
  expect(before.headings).toContain('Overall, you owe')
  expect(before.rows.length).toBeGreaterThan(2)
  const membersBefore = await a.evaluate(() => window.tally?.members())
  expect(membersBefore?.map((m) => m.name)).toEqual(['Aleks R.', 'Theo B.', 'Maya O.'])

  // Wiped: a first run, with no group and no key.
  await wipe(t)
  await t.goto('/')
  await expect(t.getByRole('textbox', { name: 'What should people call you?' })).toBeVisible()

  // Aleks invites another phone for Theo from Theo's sheet: the social recovery.
  await a.goto(`/g/${id}/people`)
  await people(a).filter({ hasText: 'Theo B.' }).getByRole('button').first().click()
  const card = a.getByRole('dialog', { name: 'Theo B.' })
  await card.getByRole('button', { name: 'Invite another phone' }).click()
  const url = (await a.getByRole('dialog', { name: 'Invite Theo' }).locator('[data-invite-link]').textContent()) ?? ''
  expect(url).toMatch(/\/j#[A-Za-z0-9_-]+$/)
  await a.getByRole('button', { name: 'Done' }).click()
  await a.goto(`/g/${id}`)
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: 30_000 })

  // The wiped phone opens it and is Theo again, with everything that had synced.
  await t.goto(url)
  await expect(t.locator('h1')).toHaveText('You’re joining Lisbon, March as Theo B.')
  await t.getByRole('button', { name: 'Join as Theo B.' }).click()
  await expect(t.locator('h1')).toHaveText('Lisbon, March', { timeout: 30_000 })
  await expect(t.getByText('Ferry')).toBeVisible({ timeout: 30_000 })
  await expect(t.locator(footer)).toHaveText('Up to date', { timeout: 30_000 })
  await expect.poll(() => balance(t)).toEqual(before)

  // One Theo, on both phones: the new key was bound to the old member.
  for (const page of [a, t]) expect(await page.evaluate(() => window.tally?.members())).toEqual(membersBefore)
  await a.goto(`/g/${id}/people`)
  await expect(people(a)).toHaveCount(3)
  await expect(people(a).filter({ hasText: 'Theo B.' })).toHaveCount(1)
  // Two keys joined as Theo: the wiped one and the new one.
  await a.goto(`/g/${id}/history`)
  await expect(a.locator('[data-joined]').filter({ hasText: 'A new phone joined as Theo B.' })).toHaveCount(2)

  // The recovery link is used but could still attach another phone for days: Aleks
  // cancels it (ADR-0022, amendment 2026-12-13). Theo's new phone is not touched.
  await a.goto(`/g/${id}/people`)
  await people(a).filter({ hasText: 'Theo B.' }).getByRole('button').first().click()
  const sheet = a.getByRole('dialog', { name: 'Theo B.' })
  await sheet.getByRole('button', { name: 'Cancel this link' }).click()
  await expect(sheet.getByRole('status')).toContainText('Cancelling the link ·')
  await hidden(a)
  await expect(sheet.getByRole('button', { name: 'Cancel this link' })).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Done', exact: true }).click()
  await a.goto(`/g/${id}`)
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: 30_000 })
  const stranger = await browser.newContext()
  const s = await stranger.newPage()
  await ready(s)
  expect(await s.evaluate((url) => window.tally?.join(url), url)).toBe('cancelled')
  await stranger.close()

  // What the new phone writes is Theo's, and reaches Aleks.
  await t.evaluate(() => window.tally?.spend({ amountMinor: 1200, paidBy: 'Theo B.', among: ['Aleks R.', 'Theo B.'], description: 'Pastéis' }))
  await a.goto(`/g/${id}`)
  await expect(a.getByText('Pastéis')).toBeVisible({ timeout: 30_000 })
  const spends = await a.evaluate(() => window.tally?.expenses())
  const theoId = membersBefore?.find((m) => m.name === 'Theo B.')?.id
  expect(spends?.find((e) => e.description === 'Pastéis')?.payers).toEqual([theoId])
  await Promise.all([aleks.close(), theo.close()])
})
