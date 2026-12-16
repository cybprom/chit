// Moving to another phone (14-install-ios-7 … -11; ADR-0019 amendment 2026-12-12): one link
// holds an invite for your own member in every group; pasting it on a new phone joins them all
// as you, each through the existing redemption.
import { randomBytes } from 'node:crypto'
import { type Browser, expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { expectKeyboardReachesAll, expectScreenAssertions } from './assertions.ts'
import { link, seed } from './seed.ts'
import { tap } from './touch.ts'

const ME = 'Aleks R.'
const GROUPS = ['Berlin', 'Flat 4B', 'Lisbon']
const footer = '[data-sync-footer]'
const people = (page: Page) => page.locator('main li')

async function phoneWithGroups(browser: Browser) {
  const context = await browser.newContext()
  await link(context)
  const page = await context.newPage()
  const ids: string[] = []
  for (const name of GROUPS) {
    ids.push(await seed(page, { name, you: ME, others: ['Theo B.'], spends: [{ amountMinor: 1200, paidBy: 'Theo B.' }] }))
    await expect(page.locator(footer)).toHaveText('Up to date')
  }
  return { context, page, ids }
}

// Your own sheet's "Move to another phone", then the link it shows.
async function moveLink(page: Page, ids: readonly string[]): Promise<string> {
  await tap(page, page.locator('header a[href$="/people"]'))
  await people(page).filter({ hasText: /^.You/ }).getByRole('button').first().click()
  const mine = page.getByRole('dialog', { name: 'You' })
  await expect(mine).toHaveCSS('translate', 'none')
  await expect(mine.getByRole('button')).toContainText(['Edit your name', 'Move to another phone'])
  await tap(page, mine.getByRole('button', { name: /^Move to another phone/ }))
  const sheet = page.getByRole('dialog', { name: 'Move to another phone' })
  await expect(sheet).toContainText('One link for all 3 of your groups. Only for your own phones: whoever opens it joins every group as you, Aleks R.')
  // Copy and the phone's share sheet only: no app's share button (owner, 2026-12-12).
  await expect(sheet.getByRole('button', { name: /WhatsApp|Messages|Email/ })).toHaveCount(0)
  await expectScreenAssertions(page)
  // One line, cut in the middle; the whole link is what Copy sends (DESIGN §6).
  const line = sheet.locator('[data-move-link]')
  expect((await line.boundingBox())?.height).toBeLessThan(30)
  expect(await line.locator('span').first().evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  const url = (await line.getAttribute('data-move-link')) ?? ''
  if (page.context().browser()?.browserType().name() === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await tap(page, sheet.getByRole('button', { name: 'Copy', exact: true }))
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)
  }
  // The server learns each invite from its record before anyone can redeem it (ADR-0019).
  for (const id of ids) {
    await page.goto(`/g/${id}`)
    await expect(page.locator(footer)).toHaveText('Up to date')
  }
  return url
}

// A fresh phone, at first run: "I have an invite link", then paste.
async function paste(browser: Browser, url: string) {
  const context = await browser.newContext()
  await link(context)
  const page = await context.newPage()
  await page.goto('/')
  await tap(page, page.getByRole('link', { name: 'I have an invite link' }))
  // Pasted whole, as a person does: a link arrives in one piece.
  const field = page.getByLabel('Open an invite link')
  await tap(page, field)
  await field.fill(url)
  return { context, page }
}

test('a move link of three groups joins all three on a new phone, as the same member', async ({ browser }) => {
  test.setTimeout(150_000)
  const a = await phoneWithGroups(browser)
  const url = await moveLink(a.page, a.ids)
  expect(url).toMatch(/\/m#[A-Za-z0-9_-]+$/)

  const b = await paste(browser, url)
  await expect(b.page.locator('h1')).toHaveText('You’re moving 3 groups to this phone as Aleks R.')
  await expect(b.page.getByText('Berlin, Flat 4B and Lisbon. Everything that reached the others comes across.')).toBeVisible()
  await expectScreenAssertions(b.page)
  await expectKeyboardReachesAll(b.page)
  await tap(b.page, b.page.getByRole('button', { name: 'Join all 3 as Aleks R.', exact: true }))

  await expect(b.page.locator('h1')).toHaveText('Groups', { timeout: 60_000 })
  for (const name of GROUPS) await expect(b.page.locator('main a', { hasText: name })).toHaveCount(1, { timeout: 60_000 })
  // As Aleks, not as someone new: two people in each group, and this phone is Aleks's.
  for (const name of GROUPS) {
    await b.page.goto('/')
    await tap(b.page, b.page.locator('main a', { hasText: name }))
    await tap(b.page, b.page.locator('header a[href$="/people"]'))
    await expect(people(b.page)).toHaveCount(2)
    await expect(people(b.page).first()).toHaveText('YYouThis phone · others see you as Aleks R.')
  }
  await Promise.all([a.context.close(), b.context.close()])
})

test('a move link with a group the server does not know joins the rest and waits on that one', async ({ browser }) => {
  test.setTimeout(150_000)
  const a = await phoneWithGroups(browser)
  const url = await moveLink(a.page, a.ids)
  // Lisbon's token replaced by one no phone made: the server answers not-known (ADR-0019).
  const [origin, payload = ''] = url.split('#')
  const bytes = Buffer.from(payload, 'base64url')
  const lisbon = 1 + 1 + 4 + 1 + 2 * 33 + 16
  randomBytes(16).copy(bytes, lisbon)
  const b = await paste(browser, `${origin}#${bytes.toString('base64url')}`)
  await tap(b.page, b.page.getByRole('button', { name: 'Join all 3 as Aleks R.', exact: true }))

  await expect(b.page.locator('h1')).toHaveText('Groups', { timeout: 60_000 })
  for (const name of ['Berlin', 'Flat 4B']) await expect(b.page.locator('main a', { hasText: name })).toHaveCount(1, { timeout: 60_000 })
  await expect(b.page.locator('main a', { hasText: 'Lisbon' })).toHaveText(/Waiting for signal to join/, { timeout: 60_000 })
  // Its screen says it waits on Tally where the link was made, not on an inviter.
  await tap(b.page, b.page.locator('main a', { hasText: 'Lisbon' }))
  await expect(b.page.locator('h1')).toHaveText('You’re joining Lisbon as Aleks R.')
  await expect(b.page.getByText('Your phone will finish joining by itself, and everything you added will appear.')).toBeVisible()
  await Promise.all([a.context.close(), b.context.close()])
})
