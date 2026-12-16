// Storage risk, sync state 06 (10-sync-5, -6; 14-install-storage-risk-*; ADR-0014 and its
// amendment): when it shows, what it says, and a saved copy brought back on another phone of
// the same member. Persistence and the clock are faked by an init script: the browser's
// answer is what the test says, and Date.now runs `offset` ms away from real time, so
// records can be written days ago while the driver, socket and server stay real.
import { readFile } from 'node:fs/promises'
import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { expectFocusRings, expectKeyboardReachesAll, expectScreenAssertions } from './assertions.ts'
import { link, ready, seed } from './seed.ts'
import { tap, typeInto } from './touch.ts'

const ME = 'Aleks R.'
const HOUR = 3_600_000
const footer = '[data-sync-footer]'
const card = (page: Page) => page.locator('section[data-storage-risk]')
const pill = (page: Page) => page.locator('button[data-storage-risk]')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

declare global {
  interface Window {
    prompted?: number
  }
}

type Fakes = { persisted?: boolean; standalone?: boolean }

async function phone(context: BrowserContext, fakes: Fakes = {}) {
  await context.addInitScript(({ persisted, standalone }) => {
    const real = Date.now.bind(Date)
    const offset = () => Number(localStorage.getItem('offset') ?? '0')
    Date.now = () => real() + offset()
    // On the prototype: WebKit does not always keep a property set on navigator.storage.
    Object.defineProperty(StorageManager.prototype, 'persisted', { configurable: true, value: async () => persisted })
    Object.defineProperty(StorageManager.prototype, 'persist', {
      configurable: true,
      value: async () => {
        localStorage.setItem('asked', String(Number(localStorage.getItem('asked') ?? '0') + 1))
        return persisted
      },
    })
    if (standalone) {
      const media = window.matchMedia.bind(window)
      window.matchMedia = (query: string) => (query === '(display-mode: standalone)' ? ({ ...media(query), matches: true, media: query, addEventListener: () => undefined } as MediaQueryList) : media(query))
    }
  }, { persisted: fakes.persisted ?? false, standalone: fakes.standalone ?? false })
  const net = await link(context)
  return { page: await context.newPage(), net }
}

// A group's balance, with the console hook loaded (it is imported lazily).
async function open(page: Page, id: string) {
  await page.goto(`/g/${id}`)
  await page.waitForFunction(() => window.tally !== undefined)
}

const setOffset = (page: Page, ms: number) => page.evaluate((ms) => localStorage.setItem('offset', String(ms)), ms)

// Seeded online, then the link cut and `count` expenses written `ago` ms in the past; then
// the clock put right and the page reloaded, still with no link.
async function heldFor(page: Page, net: Awaited<ReturnType<typeof link>>, ago: number, count = 3) {
  const id = await seed(page, { name: 'Ski house, Jan', you: ME, others: ['Theo B.'], spends: [] })
  await expect(page.locator(footer)).toHaveText('Up to date')
  await net.cut()
  await expect(page.locator(footer)).not.toHaveText('Up to date')
  await setOffset(page, -ago)
  for (let i = 0; i < count; i++) await page.evaluate((n) => window.tally?.spend({ amountMinor: 1000 + n, paidBy: 'Aleks R.', description: `Held ${n}` }), i)
  await setOffset(page, 0)
  await open(page, id)
  await expect(page.locator('h1')).toHaveText('Ski house, Jan')
  return id
}

async function offer(page: Page) {
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => {
        window.prompted = (window.prompted ?? 0) + 1
      },
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    })
    window.dispatchEvent(event)
  })
}

test.describe('when state 06 shows', () => {
  test('after a day in a browser tab with no persistence: the card replaces the footer and blocks nothing', async ({ browser }) => {
    const context = await browser.newContext()
    const { page, net } = await phone(context)
    await heldFor(page, net, 25 * HOUR)
    await expect(card(page)).toContainText('These three exist only on this phone')
    await expect(card(page)).toContainText('They’ve been offline for a day. If this phone is lost or reset before it reconnects, nobody else will have them.')
    await expect(page.locator(footer)).toHaveCount(0)
    await expectScreenAssertions(page)
    expect((await expectFocusRings(page, 9)).slice(-2)).toEqual(['Save a copy', 'Not now'])
    await expectKeyboardReachesAll(page)
    // Blocks nothing: adding still works, and the count follows.
    await tap(page, button(page, 'Add'))
    await tap(page, button(page, '9'))
    await tap(page, button(page, 'Add 9.00'))
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    await expect(card(page)).toContainText('These four exist only on this phone')
    // Not now folds it to the pill for the visit; the pill opens it again.
    await tap(page, button(page, 'Not now'))
    await expect(card(page)).toHaveCount(0)
    await expect(pill(page)).toHaveText('4 exist only on this phone')
    await tap(page, pill(page))
    await expect(card(page)).toBeVisible()
    // Back in touch, it goes: what was held reaches the server.
    net.restore()
    await expect(page.locator(footer)).toHaveText('Up to date', { timeout: 20_000 })
    await expect(card(page)).toHaveCount(0)
    await context.close()
  })

  test('not before a day, never with persistence granted, and only after three days installed', async ({ browser }) => {
    const cases: readonly [Fakes, number, boolean][] = [
      [{}, 23 * HOUR, false],
      [{ persisted: true }, 50 * HOUR, false],
      [{ standalone: true }, 50 * HOUR, false],
      [{ standalone: true }, 73 * HOUR, true],
    ]
    for (const [fakes, ago, shows] of cases) {
      const context = await browser.newContext()
      const { page, net } = await phone(context, fakes)
      await heldFor(page, net, ago)
      await expect(page.locator(footer).or(card(page))).toBeVisible()
      await expect(card(page), JSON.stringify({ fakes, ago })).toHaveCount(shows ? 1 : 0)
      if (!shows) await expect(page.locator(footer)).toHaveText('3 held offline')
      await context.close()
    }
  })

  test('asks for persistence once, at the first write, and records the answer', async ({ browser }) => {
    const context = await browser.newContext()
    const { page } = await phone(context)
    await ready(page)
    expect(await page.evaluate(() => localStorage.getItem('asked'))).toBeNull()
    await seed(page, { name: 'Porto', you: ME, others: ['Inés R.'], spends: [{ amountMinor: 900, paidBy: 'Aleks R.' }] })
    await expect.poll(() => page.evaluate(() => localStorage.getItem('asked'))).toBe('1')
    await page.evaluate(() => window.tally?.spend({ amountMinor: 500, paidBy: 'Aleks R.' }))
    await page.reload()
    await page.evaluate(() => window.tally?.spend({ amountMinor: 700, paidBy: 'Aleks R.' }))
    expect(await page.evaluate(() => localStorage.getItem('asked'))).toBe('1')
    const stored = await page.evaluate(
      () =>
        new Promise<unknown>((resolve, reject) => {
          const open = indexedDB.open('chit')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const get = open.result.transaction('meta').objectStore('meta').get('device:persist')
            get.onsuccess = () => resolve(get.result)
            get.onerror = () => reject(get.error)
          }
        }),
    )
    expect(JSON.parse(String(stored))).toEqual({ granted: false, supported: true })
    await context.close()
  })

  test('the group list says the count, and Save a copy writes the group to a file', async ({ browser }) => {
    const context = await browser.newContext()
    const { page, net } = await phone(context)
    const id = await heldFor(page, net, 25 * HOUR)
    const download = page.waitForEvent('download')
    await tap(page, button(page, 'Save a copy'))
    const saved = JSON.parse(await readFile((await (await download).path()) ?? '', 'utf8')) as { tally: number; group: string; records: unknown[] }
    expect(saved.tally).toBe(1)
    expect(saved.group).toBe(id)
    // Seeded through the console, so the first-run question is still open.
    await page.goto('/')
    await typeInto(page, page.getByLabel('What should people call you?'), ME)
    await tap(page, button(page, `Continue as ${ME}`))
    await expect(page.locator(footer)).toHaveText('3 exist only on this phone')
    await context.close()
  })
})

test.describe('the line about installing (DESIGN §10.45)', () => {
  test('Android: with the browser offering its prompt, the line points to it, and the install card waits', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'the Android project')
    const context = await browser.newContext()
    const { page, net } = await phone(context)
    await heldFor(page, net, 25 * HOUR)
    await expect(card(page)).toBeVisible()
    await expect(card(page)).not.toContainText('Home Screen')
    await offer(page)
    await expect(card(page)).toContainText('Adding Tally to your Home Screen helps this phone keep them.')
    await expect(page.getByRole('region', { name: 'Add Tally to your Home Screen' })).toHaveCount(0)
    await tap(page, card(page).getByRole('button', { name: 'Show me how' }))
    expect(await page.evaluate(() => window.prompted)).toBe(1)
    await context.close()
  })

  test('iPhone: only signal helps, so the line says so, with nothing to tap', async ({ browser, browserName }) => {
    test.skip(browserName !== 'webkit', 'the iPhone project')
    const context = await browser.newContext()
    const { page, net } = await phone(context)
    await heldFor(page, net, 25 * HOUR)
    await expect(card(page)).toContainText('Get signal to send them.')
    await expect(card(page).getByRole('button')).toHaveText(['Save a copy', 'Not now'])
    await context.close()
  })
})

// Aleks's phone writes offline and saves a copy; Aleks's other phone brings it back.
async function twoOfMine(browser: Browser) {
  const one = await phone(await browser.newContext())
  const id = await seed(one.page, { name: 'Ski house, Jan', you: ME, others: ['Theo B.'], spends: [] })
  await expect(one.page.locator(footer)).toHaveText('Up to date')
  const invite = await one.page.evaluate((me) => window.tally?.invite(me), ME)
  if (invite === undefined) throw new Error('no invite')
  await expect(one.page.locator(footer)).toHaveText('Up to date')
  const two = await phone(await browser.newContext())
  await ready(two.page)
  expect(await two.page.evaluate((url) => window.tally?.join(url), invite)).toBe('joined')
  await open(two.page, id)
  await expect(two.page.locator(footer)).toHaveText('Up to date')
  await one.net.cut()
  for (const [n, description] of ['Ski pass', 'Fondue'].entries()) await one.page.evaluate(({ n, description }) => window.tally?.spend({ amountMinor: 4000 + n, paidBy: 'Aleks R.', description }), { n, description })
  await expect(one.page.locator(footer)).toHaveText('2 held offline')
  return { one, two, id }
}

async function saveCopy(page: Page): Promise<string> {
  const download = page.waitForEvent('download')
  await page.evaluate(() => window.tally?.saveCopy())
  return (await (await download).path()) ?? ''
}

async function bringBack(page: Page, file: string) {
  await tap(page, page.locator('header a[href$="/people"]'))
  await page.locator('main li').filter({ hasText: /^.You/ }).getByRole('button').first().click()
  const mine = page.getByRole('dialog', { name: 'You' })
  await expect(mine.getByRole('button', { name: /^Add a saved copy/ })).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(file)
  return mine.locator('[data-import-outcome]')
}

test.describe('a saved copy brought back', () => {
  test.setTimeout(90_000)

  test('on another phone of the same member: added, sent, and acknowledged for the phone that wrote it', async ({ browser }) => {
    const { one, two, id } = await twoOfMine(browser)
    const file = await saveCopy(one.page)
    const outcome = await bringBack(two.page, file)
    await expect(outcome).toHaveText('Added 2 from your copy. They send like anything else.')
    await open(two.page, id)
    expect((await two.page.evaluate(() => window.tally?.expenses()))?.map((e) => e.description).sort()).toEqual(['Fondue', 'Ski pass'])
    // The server took them from the other phone (I13): the first, back in touch, has nothing held.
    one.net.restore()
    await expect(one.page.locator(footer)).toHaveText('Up to date', { timeout: 20_000 })
    await expectScreenAssertions(two.page)
    await expectKeyboardReachesAll(two.page)
  })

  test('offline, it waits until the phone is up to date, across a reload', async ({ browser }) => {
    const { one, two, id } = await twoOfMine(browser)
    const file = await saveCopy(one.page)
    await two.net.cut()
    const outcome = await bringBack(two.page, file)
    await expect(outcome).toHaveText('It adds once this phone is up to date with the group.')
    await open(two.page, id)
    expect(await two.page.evaluate(() => window.tally?.expenses())).toEqual([])
    two.net.restore()
    await expect(two.page.locator(footer)).toHaveText('Up to date', { timeout: 20_000 })
    await expect.poll(async () => (await two.page.evaluate(() => window.tally?.expenses()))?.length).toBe(2)
  })

  test("another member's copy adds nothing of theirs, and never gets this phone refused", async ({ browser }) => {
    const { one, id } = await twoOfMine(browser)
    const theo = await phone(await browser.newContext())
    const invite = await one.page.evaluate(() => window.tally?.invite('Theo B.'))
    if (invite === undefined) throw new Error('no invite')
    one.net.restore()
    await expect(one.page.locator(footer)).toHaveText('Up to date', { timeout: 20_000 })
    await ready(theo.page)
    expect(await theo.page.evaluate((url) => window.tally?.join(url), invite)).toBe('joined')
    await open(theo.page, id)
    await expect(theo.page.locator(footer)).toHaveText('Up to date')
    await theo.net.cut()
    await theo.page.evaluate(() => window.tally?.spend({ amountMinor: 2500, paidBy: 'Theo B.', description: 'Theo’s, held' }))
    const file = await saveCopy(theo.page)
    const outcome = await bringBack(one.page, file)
    await expect(outcome).toHaveText('Nothing new in that copy: this phone has all of it.')
    await open(one.page, id)
    await expect(one.page.locator(footer)).toHaveText('Up to date')
    expect((await one.page.evaluate(() => window.tally?.expenses()))?.map((e) => e.description)).not.toContain('Theo’s, held')
  })
})
