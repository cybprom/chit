// One tab or window writes at a time (ADR-0023, DESIGN §10.46). Tabs of one browser profile
// are pages of one context.
import { type BrowserContext, expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { seed } from './seed.ts'

const footer = '[data-sync-footer]'
const GROUP = { name: 'Porto, April', you: 'Aleks R.', others: ['Theo B.'], spends: [{ amountMinor: 4000, paidBy: 'Aleks R.', description: 'Tram' }] }
const TITLE = 'Chit is open somewhere else'
const BODY = 'Chit runs in one tab or window at a time on this phone, so nothing you add gets mixed up.'

const elsewhere = async (page: Page) => {
  await expect(page.locator('h1')).toHaveText(TITLE)
  await expect(page.locator('main p')).toHaveText(BODY)
  await expect(page.getByRole('button')).toHaveText(['Use Chit here'])
  await expect(page.locator(footer)).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/error/i)
}

const useHere = (page: Page) => page.getByRole('button', { name: 'Use Chit here' }).click()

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
  page.evaluate((description) => window.chit?.spend({ amountMinor: 1200, paidBy: 'Aleks R.', description }), description)

test('only the tab holding the lock opens the ledger; the other shows the quiet screen and writes nothing', async ({ page, context }) => {
  const { second } = await twoTabs(page, context)

  // The second tab never opens storage, so a write there waits and lands nowhere.
  const waiting = await second.evaluate(
    () =>
      new Promise<string>((resolve) => {
        window.chit?.spend({ amountMinor: 999, paidBy: 'Aleks R.', description: 'Ghost' }).then(
          () => resolve('wrote'),
          () => resolve('refused'),
        )
        setTimeout(() => resolve('waiting'), 1500)
      }),
  )
  expect(waiting).toBe('waiting')
  expect(await second.evaluate(() => window.chit?.tab.state())).toBe('elsewhere')

  await spend(page, 'Ferry')
  await expect(page.getByText('Ferry')).toBeVisible()
  await expect(page.getByText('Ghost')).toHaveCount(0)
  await expect(page.locator(footer)).toHaveText('Up to date')
})

test('"Use Chit here" waits for a write in flight, then hands over with nothing lost or clashing', async ({ page, context }) => {
  const { second } = await twoTabs(page, context)

  // A write in flight in the first tab, held at storage.
  await page.evaluate(() => {
    window.chit?.tab.holdWrites()
    ;(window as { held?: Promise<string> | undefined }).held = window.chit?.spend({ amountMinor: 1200, paidBy: 'Aleks R.', description: 'Ferry' })
  })
  await useHere(second)

  // Past the 3 second answer: the holder answered, so nothing is stolen while it writes.
  await page.waitForTimeout(4000)
  await elsewhere(second)
  await expect(page.locator('h1')).toHaveText(GROUP.name)

  await page.evaluate(() => window.chit?.tab.releaseWrites())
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
  } else await page.evaluate(() => window.chit?.tab.deafen())

  const asked = Date.now()
  await useHere(second)
  await expect(second.locator('h1')).toHaveText(GROUP.name, { timeout: 10_000 })
  expect(Date.now() - asked).toBeGreaterThanOrEqual(3000)
  await expect(second.locator(footer)).toHaveText('Up to date')

  if (cdp) await cdp.send('Debugger.resume')
  await elsewhere(page)
  const late = await page.evaluate(() =>
    window.chit?.spend({ amountMinor: 700, paidBy: 'Aleks R.', description: 'Late' }).then(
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

// Stops the tab as a frozen one: Chromium in the debugger, WebKit deaf while it still runs.
async function freeze(page: Page, context: BrowserContext, browserName: string): Promise<() => Promise<void>> {
  if (browserName !== 'chromium') {
    await page.evaluate(() => window.chit?.tab.deafen())
    return async () => undefined
  }
  const cdp = await context.newCDPSession(page)
  await cdp.send('Debugger.enable')
  await cdp.send('Debugger.pause')
  return async () => {
    await cdp.send('Debugger.resume')
  }
}

// Set once the quiet screen's title is ever on the page.
const watchElsewhere = (context: BrowserContext) =>
  context.addInitScript((title) => {
    new MutationObserver(() => {
      if (document.querySelector('h1')?.textContent === title) (window as { sawElsewhere?: boolean }).sawElsewhere = true
    }).observe(document, { subtree: true, childList: true, characterData: true })
  }, TITLE)

test('a tab opened while the last one closes in the middle of a long task opens Chit once the lock is let go, never the quiet screen', async ({ page, context }) => {
  const group = await seed(page, GROUP)
  await expect(page.locator(footer)).toHaveText('Up to date')
  await watchElsewhere(context)

  // Busy for 2 s as it closes, it lets go of the lock only after: longer than the grace in
  // both engines (Chromium's close itself waits 500 ms of it).
  await page.evaluate(() => {
    setTimeout(() => {
      const end = performance.now() + 2000
      while (performance.now() < end) {}
    }, 20)
  })
  await page.waitForTimeout(40)
  await page.close()
  const next = await context.newPage()
  await next.goto(`/g/${group}`)

  await expect(next.locator('h1')).toHaveText(GROUP.name, { timeout: 10_000 })
  await expect(next.locator(footer)).toHaveText('Up to date')
  expect(await next.evaluate(() => (window as { sawElsewhere?: boolean }).sawElsewhere)).toBeUndefined()
})

test('a holder that never answers or lets go: the quiet screen after the 3 second answer, never a blank page; it opens by itself once the holder goes', async ({ page, context, browserName }) => {
  const group = await seed(page, GROUP)
  await expect(page.locator(footer)).toHaveText('Up to date')
  await freeze(page, context, browserName)

  const opened = Date.now()
  const second = await context.newPage()
  await second.goto(`/g/${group}`)
  await expect(second.locator('h1')).toHaveText(TITLE, { timeout: 10_000 })
  expect(Date.now() - opened).toBeGreaterThanOrEqual(3000)
  await elsewhere(second)

  await page.close()
  await expect(second.locator('h1')).toHaveText(GROUP.name, { timeout: 10_000 })
  await expect(second.locator(footer)).toHaveText('Up to date')
})

test('"Use Chit here" still takes over from a holder that never answered, and leaves nothing queued behind', async ({ page, context, browserName }) => {
  const group = await seed(page, GROUP)
  await expect(page.locator(footer)).toHaveText('Up to date')
  const thaw = await freeze(page, context, browserName)

  const second = await context.newPage()
  await second.goto(`/g/${group}`)
  await expect(second.locator('h1')).toHaveText(TITLE, { timeout: 10_000 })
  const asked = Date.now()
  await useHere(second)
  await expect(second.locator('h1')).toHaveText(GROUP.name, { timeout: 10_000 })
  expect(Date.now() - asked).toBeGreaterThanOrEqual(3000)
  await expect(second.locator(footer)).toHaveText('Up to date')
  await thaw()
  await elsewhere(page)

  // Back to the first, which then reloads: a request the second left queued would take the
  // lock in between.
  await useHere(page)
  await expect(page.locator('h1')).toHaveText(GROUP.name)
  await elsewhere(second)
  await page.reload()
  await expect(page.locator('h1')).toHaveText(GROUP.name)
  await expect(page.locator(footer)).toHaveText('Up to date')
  await elsewhere(second)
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
