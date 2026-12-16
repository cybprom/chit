// One tab or window writes at a time (ADR-0023, DESIGN §10.46). Tabs of one browser profile
// are pages of one context.
import { type BrowserContext, expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { seed } from './seed.ts'

const footer = '[data-sync-footer]'
const GROUP = { name: 'Porto, April', you: 'Aleks R.', others: ['Theo B.'], spends: [{ amountMinor: 4000, paidBy: 'Aleks R.', description: 'Tram' }] }
const TITLE = 'Tally is open somewhere else'
const BODY = 'Tally runs in one tab or window at a time on this phone, so nothing you add gets mixed up.'

const elsewhere = async (page: Page) => {
  await expect(page.locator('h1')).toHaveText(TITLE)
  await expect(page.locator('main p')).toHaveText(BODY)
  await expect(page.getByRole('button')).toHaveText(['Use Tally here'])
  await expect(page.locator(footer)).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/error/i)
}

const useHere = (page: Page) => page.getByRole('button', { name: 'Use Tally here' }).click()

// Aleks's group, open and synced in the first tab; a second tab opened on it.
async function twoTabs(page: Page, context: BrowserContext): Promise<{ group: string; second: Page }> {
  const group = await seed(page, GROUP)
  await expect(page.locator(footer)).toHaveText('Up to date')
  const second = await context.newPage()
  await second.goto(`/g/${group}`)
  await elsewhere(second)
  return { group, second }
}

const spend = (page: Page, description: string) =>
  page.evaluate((description) => window.tally?.spend({ amountMinor: 1200, paidBy: 'Aleks R.', description }), description)

test('only the tab holding the lock opens the ledger; the other shows the quiet screen and writes nothing', async ({ page, context }) => {
  const { second } = await twoTabs(page, context)

  // The second tab never opens storage, so a write there waits and lands nowhere.
  const waiting = await second.evaluate(
    () =>
      new Promise<string>((resolve) => {
        window.tally?.spend({ amountMinor: 999, paidBy: 'Aleks R.', description: 'Ghost' }).then(
          () => resolve('wrote'),
          () => resolve('refused'),
        )
        setTimeout(() => resolve('waiting'), 1500)
      }),
  )
  expect(waiting).toBe('waiting')
  expect(await second.evaluate(() => window.tally?.tab.state())).toBe('elsewhere')

  await spend(page, 'Ferry')
  await expect(page.getByText('Ferry')).toBeVisible()
  await expect(page.getByText('Ghost')).toHaveCount(0)
  await expect(page.locator(footer)).toHaveText('Up to date')
})

test('"Use Tally here" waits for a write in flight, then hands over with nothing lost or clashing', async ({ page, context }) => {
  const { second } = await twoTabs(page, context)

  // A write in flight in the first tab, held at storage.
  await page.evaluate(() => {
    window.tally?.tab.holdWrites()
    ;(window as { held?: Promise<string> | undefined }).held = window.tally?.spend({ amountMinor: 1200, paidBy: 'Aleks R.', description: 'Ferry' })
  })
  await useHere(second)

  // Past the 3 second answer: the holder answered, so nothing is stolen while it writes.
  await page.waitForTimeout(4000)
  await elsewhere(second)
  await expect(page.locator('h1')).toHaveText(GROUP.name)

  await page.evaluate(() => window.tally?.tab.releaseWrites())
  expect(await page.evaluate(() => (window as { held?: Promise<string> | undefined }).held)).toMatch(/.+/)
  await elsewhere(page)

  await expect(second.locator('h1')).toHaveText(GROUP.name)
  await expect(second.getByText('Ferry')).toBeVisible()
  await expect(second.locator(footer)).toHaveText('Up to date')
  await spend(second, 'Pastéis')
  await expect(second.getByText('Pastéis')).toBeVisible()
  // The server took both, under consecutive dots of one replica: no mismatch.
  await expect(second.locator(footer)).toHaveText('Up to date')
  await second.reload()
  await expect(second.locator(footer)).toHaveText('Up to date')
  await expect(second.getByText('Pastéis')).toBeVisible()

  // And back: the first tab starts again from a reload, and takes the lock politely.
  await useHere(page)
  await expect(page.locator('h1')).toHaveText(GROUP.name)
  await elsewhere(second)
  await expect(page.getByText('Pastéis')).toBeVisible()
  await expect(page.locator(footer)).toHaveText('Up to date')
})

test('a holder that does not answer is taken over after the timeout, and writes nothing more', async ({ page, context, browserName }) => {
  const { second } = await twoTabs(page, context)

  // Chromium stops the tab's script in the debugger: it runs nothing, as a frozen tab.
  // (CDP's "frozen" lifecycle state still delivers channel messages, so the tab answered.)
  // WebKit has no such control, so its tab stops answering while it still runs.
  const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : undefined
  if (cdp) {
    await cdp.send('Debugger.enable')
    await cdp.send('Debugger.pause')
  } else await page.evaluate(() => window.tally?.tab.deafen())

  const asked = Date.now()
  await useHere(second)
  await expect(second.locator('h1')).toHaveText(GROUP.name, { timeout: 10_000 })
  expect(Date.now() - asked).toBeGreaterThanOrEqual(3000)
  await expect(second.locator(footer)).toHaveText('Up to date')

  if (cdp) await cdp.send('Debugger.resume')
  await elsewhere(page)
  const late = await page.evaluate(() =>
    window.tally?.spend({ amountMinor: 700, paidBy: 'Aleks R.', description: 'Late' }).then(
      () => 'wrote',
      (e: unknown) => String(e),
    ),
  )
  expect(late).toMatch(/writer lock/)

  await spend(second, 'Ferry')
  await expect(second.getByText('Ferry')).toBeVisible()
  await expect(second.locator(footer)).toHaveText('Up to date')
  await second.reload()
  await expect(second.getByText('Ferry')).toBeVisible()
  await expect(second.getByText('Late')).toHaveCount(0)
})

test('reloading the active tab keeps it active, and the waiting tab keeps waiting', async ({ page, context }) => {
  const { group, second } = await twoTabs(page, context)
  for (let i = 0; i < 3; i += 1) {
    await page.reload()
    await expect(page.locator('h1')).toHaveText(GROUP.name)
    await expect(page.locator(footer)).toHaveText('Up to date')
    await elsewhere(second)
  }
  // A new tab, opened while the first is active, waits too.
  const third = await context.newPage()
  await third.goto(`/g/${group}`)
  await elsewhere(third)
})
