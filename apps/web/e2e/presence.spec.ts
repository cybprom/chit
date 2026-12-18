import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { HEARTBEAT_MS, PING_MS, PONG_MS, PRESENCE_TTL_MS } from 'chit-ledger'
import { twoPhones } from './seed.ts'
import { tap } from './touch.ts'

// Sync state 05 (DESIGN §3 Sync footer, §10.21) and the heartbeat that catches a dead link
// (ADR-0013), between two browser profiles through wrangler dev.
const footer = '[data-sync-footer]'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
// Room for the browsers and wrangler dev to move a frame; not part of any bound.
const SLACK = 3000
// The footer's text: Theo's initial (aria-hidden), then the words.
const ADDING = 'TTheo B. is adding something'

const openAdd = async (page: Page) => {
  await tap(page, button(page, 'Add the first expense'))
  await expect(page).toHaveURL(/\/add$/)
}

test('someone adding shows on the other phone within a heartbeat, with face and three dots, and goes when they cancel', async ({ browser }) => {
  test.setTimeout(120_000)
  const { a, t, close } = await twoPhones(browser)
  await expect(a.locator(footer)).toHaveText('Up to date')
  await openAdd(t)
  await expect(a.locator(footer)).toHaveText(ADDING, { timeout: HEARTBEAT_MS })
  // The face is Theo's initial; the dots are three, in a slow wave, never dimmed (§3 Motion 9, §10.21).
  await expect(a.locator(`${footer} [aria-hidden="true"]`).first()).toHaveText('T')
  await expect(a.locator(`${footer} > span[aria-hidden="true"] > span`)).toHaveCount(3)
  expect(await a.locator(`${footer} .presence-dot`).evaluateAll((dots) => dots.map((d) => d.getAnimations().length))).toEqual([1, 1, 1])
  // Theo's own footer never says Theo is adding.
  await expect(t.locator(footer)).not.toContainText('adding')
  await tap(t, button(t, 'Cancel'))
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: SLACK })
  await close()
})

test('a phone that vanishes mid-add without closing its socket clears within one TTL', async ({ browser }) => {
  test.setTimeout(120_000)
  const { a, t, tNet, close } = await twoPhones(browser)
  await openAdd(t)
  await expect(a.locator(footer)).toHaveText(ADDING, { timeout: HEARTBEAT_MS })
  const from = Date.now()
  tNet.silence(true)
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: PRESENCE_TTL_MS + SLACK })
  // Cleared by the TTL, not by a close: the last heartbeat was at most one interval ago.
  expect(Date.now() - from).toBeGreaterThan(PRESENCE_TTL_MS - HEARTBEAT_MS - SLACK)
  await close()
})

test('an idle link that dies while still looking open stops saying up to date, then recovers', async ({ browser }) => {
  test.setTimeout(150_000)
  const { a, t, aNet, close } = await twoPhones(browser)
  await expect(a.locator(footer)).toHaveText('Up to date')
  await expect(t.locator(footer)).toHaveText('Up to date')
  // Nothing owed either way, or the server's own stall would close the socket and the
  // test would pass without the ping (GOTCHAS).
  await a.waitForTimeout(SLACK)
  aNet.silence(true)
  await expect(a.locator(footer)).not.toHaveText('Up to date', { timeout: PING_MS + PONG_MS + SLACK })
  await expect(a.locator(footer)).toHaveText('Saved on this phone')
  aNet.silence(false)
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: 60_000 })
  await close()
})
