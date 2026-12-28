// The two demo videos, recorded from the real app and relay: motions 1–4 in order (DESIGN §3
// Motion), and three phones merging what they did offline (ADR-0016); and two stills. Writes docs/demo/.
// Run: DEMO=1 pnpm --filter chit-web exec playwright test demo --project=chromium
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { Reel } from './reel.ts'
import { link, ready, seed } from './seed.ts'
import { tap } from './touch.ts'

const OUT = join(import.meta.dirname, '../../../docs/demo')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const total = (page: Page) => page.locator('main section').first().locator('[role]')
const footer = (page: Page) => page.locator('[data-sync-footer]')
const slow = { timeout: 45_000 }

test.skip(!process.env.DEMO, 'records only when asked: DEMO=1')
const once = () => test.skip(test.info().project.name !== 'chromium', 'one recording')

async function invite(from: Page, to: Page, who: string): Promise<void> {
  await expect(footer(from)).toHaveText('Up to date', slow)
  const url = await from.evaluate((who) => window.chit?.invite(who), who)
  if (url === undefined) throw new Error('no invite')
  await expect(footer(from)).toHaveText('Up to date', slow)
  await ready(to)
  expect(await to.evaluate((url) => window.chit?.join(url), url)).toBe('joined')
}

const open = async (page: Page, group: string, name: string) => {
  await page.goto(`/g/${group}`)
  await expect(page.locator('h1')).toHaveText(name)
  await expect(footer(page)).toHaveText('Up to date', slow)
}

// Ten debts among six. Theo's dinner, split six ways, makes eleven, settled by four payments;
// Aleks's is to pay Theo 23.00.
const LISBON = {
  name: 'Lisbon, March',
  you: 'Aleks R.',
  others: ['Theo B.', 'Maya O.', 'Inés R.', 'Jonas K.', 'Sam W.'],
  spends: [
    { amountMinor: 3200, paidBy: 'Maya O.', among: ['Maya O.', 'Sam W.'], description: 'Groceries' },
    { amountMinor: 1200, paidBy: 'Maya O.', among: ['Maya O.', 'Inés R.'], description: 'Fuel' },
    { amountMinor: 4000, paidBy: 'Jonas K.', among: ['Jonas K.', 'Aleks R.'], description: 'Museum tickets' },
    { amountMinor: 2200, paidBy: 'Inés R.', among: ['Inés R.', 'Sam W.'], description: 'Ferry' },
    { amountMinor: 1000, paidBy: 'Sam W.', among: ['Sam W.', 'Theo B.'], description: 'Bakery' },
    { amountMinor: 1400, paidBy: 'Aleks R.', among: ['Aleks R.', 'Sam W.'], description: 'Tram passes' },
    { amountMinor: 4400, paidBy: 'Maya O.', among: ['Maya O.', 'Theo B.'], description: 'Wine' },
    { amountMinor: 3000, paidBy: 'Theo B.', among: ['Theo B.', 'Inés R.'], description: 'Pharmacy' },
    { amountMinor: 3000, paidBy: 'Theo B.', among: ['Theo B.', 'Jonas K.'], description: 'Fado night' },
    { amountMinor: 2000, paidBy: 'Jonas K.', among: ['Jonas K.', 'Inés R.'], description: 'Lunch' },
  ],
}

test('main: the balance rolls, the plan simplifies, a version is chosen, a payment is settled', async ({ browser }) => {
  once()
  test.setTimeout(15 * 60_000)
  mkdirSync(OUT, { recursive: true })
  const reel = new Reel(browser)
  const [aleks, theo] = [await reel.phone(), await reel.phone()]
  if (aleks === undefined || theo === undefined) throw new Error('no phones')
  const [a, t] = [aleks.page, theo.page]

  const lisbon = await seed(a, LISBON)
  await invite(a, t, 'Theo B.')
  const porto = await a.evaluate(async () => {
    const chit = window.chit
    if (chit === undefined) throw new Error('no dev hook')
    const id = await chit.create('Porto', 'EUR', 'Aleks R.')
    await chit.member('Theo B.')
    await chit.spend({ amountMinor: 12000, paidBy: 'Aleks R.', description: 'Boat ticket' })
    return id
  })
  await expect(a.locator('h1')).toHaveText('Porto')
  await invite(a, t, 'Theo B.')
  await open(a, lisbon, 'Lisbon, March')
  await open(t, lisbon, 'Lisbon, March')
  await expect(total(a)).toHaveText('€13.00')

  await reel.beat('One change, every phone', async () => {
    await tap(t, button(t, 'Add'))
    await expect(t.locator('[data-keypad]')).toHaveCSS('translate', 'none')
    await t.getByLabel('What was it for?').pressSequentially('Dinner', { delay: 70 })
    await tap(t, t.locator('[data-amount]'))
    for (const key of '60') {
      await t.waitForTimeout(250)
      await tap(t, button(t, key))
    }
    await t.waitForTimeout(400)
    await tap(t, button(t, 'Add 60.00'))
    await expect(total(t)).toHaveText('€53.00')
    await expect(total(a)).toHaveText('€23.00', slow)
  }, { length: 10_000 })

  await reel.beat(
    'Eleven debts, four payments',
    async () => {
      await tap(a, button(a, 'Pay Theo 23.00'))
      await expect(a.locator('h1 + p')).toHaveText('4 payments settle the whole group, instead of 11')
    },
    { length: 8_000 },
  )

  // Off camera: both change the boat ticket with no signal.
  await open(a, porto, 'Porto')
  await open(t, porto, 'Porto')
  for (const phone of [aleks, theo]) {
    await phone.net.cut()
    await phone.context.setOffline(true)
  }
  await a.evaluate(() => window.chit?.change('Boat ticket', 15000))
  await t.evaluate(() => window.chit?.change('Boat ticket', 18000))
  for (const phone of [aleks, theo]) {
    phone.net.restore()
    await phone.context.setOffline(false)
  }
  for (const page of [a, t]) {
    await expect(button(page, 'Choose a version')).toBeVisible(slow)
    await expect(footer(page)).toHaveText('Up to date', slow)
  }

  await reel.beat(
    'Two become one, and a person decided',
    async () => {
      await tap(a, button(a, 'Choose a version'))
      await expect(button(a, 'Keep my 150.00')).toBeVisible()
      await a.waitForTimeout(1200)
      await tap(a, button(a, 'Keep my 150.00'))
      await expect(a.locator('h1')).toHaveText('Boat ticket')
      await expect(button(t, 'Choose a version')).toHaveCount(0, slow)
      await expect(total(t)).toHaveText('€75.00')
    },
    { length: 11_000 },
  )

  // Off camera: Theo says he sent it.
  await open(a, porto, 'Porto')
  await tap(t, button(t, 'Pay Aleks 75.00'))
  await tap(t, button(t, 'I’ve sent Aleks 75.00'))
  await expect(t.locator('h1')).toHaveText('Porto')
  await expect(button(a, 'Yes, it arrived')).toBeVisible(slow)
  await a.waitForTimeout(1500)

  await reel.beat(
    'Settled, and both agree',
    async () => {
      await tap(a, button(a, 'Yes, it arrived'))
      await a.waitForTimeout(600)
      await tap(a, a.getByRole('link', { name: 'See all' }))
      await expect(a.locator('section[aria-label="You and Theo settled"]')).toBeVisible()
      await expect(total(t)).toHaveText('€0.00', slow)
    },
    { length: 11_000 },
  )

  const size = await reel.render(join(OUT, 'chit-demo'), 1)
  expect(size).toBeLessThan(5 * 1024 * 1024)
})

test('merge: three phones offline, three changes, one answer', async ({ browser }) => {
  once()
  test.setTimeout(15 * 60_000)
  mkdirSync(OUT, { recursive: true })
  const reel = new Reel(browser)
  const phones = [await reel.phone(), await reel.phone(), await reel.phone()]
  const [left, middle, right] = phones.map((p) => p.page)
  if (left === undefined || middle === undefined || right === undefined) throw new Error('no phones')

  const group = await seed(left, { name: 'Lisbon, March', you: 'Aleks R.', others: ['Theo B.', 'Maya O.'], spends: [{ amountMinor: 12000, paidBy: 'Aleks R.', description: 'Boat ticket' }] })
  await invite(left, middle, 'Theo B.')
  await invite(left, right, 'Maya O.')
  for (const page of [left, middle, right]) await open(page, group, 'Lisbon, March')

  await reel.beat('They agree', async () => undefined, { lead: 0, length: 2_000 })
  await reel.beat('All three go offline', async () => {
    for (const phone of phones) {
      await phone.net.cut()
      await phone.context.setOffline(true)
    }
  }, { lead: 300, length: 2_000 })
  await reel.beat(
    'Three different balances',
    async () => {
      await left.evaluate(() => window.chit?.change('Boat ticket', 15000))
      await middle.waitForTimeout(500)
      await middle.evaluate(() => window.chit?.remove('Boat ticket'))
      await right.waitForTimeout(500)
      await right.evaluate(() => window.chit?.spend({ amountMinor: 3000, paidBy: 'Maya O.', description: 'Taxi' }))
    },
    { lead: 300, length: 5_000 },
  )

  await reel.beat(
    'All three reconnect',
    async () => {
      for (const phone of phones) {
        phone.net.restore()
        await phone.context.setOffline(false)
      }
      for (const page of [left, middle, right]) await expect(footer(page)).toHaveText('Up to date', slow)
    },
    { lead: 300, length: 2_000, hold: 300 },
  )
  await reel.beat(
    'All three agree on who owes whom. The conflict was seen, not swallowed.',
    async () => {
      for (const page of [left, middle, right]) await expect(button(page, 'Choose a version')).toBeVisible(slow)
    },
    { lead: 0, length: 4_000, hold: 2_500 },
  )
  // Each sees it from their own side, so the words differ; what is owed is one set of numbers.
  const views = await Promise.all([left, middle, right].map((page) => page.evaluate(async () => (await window.chit?.expenses())?.map((e) => `${e.description} ${e.amountMinor}`).sort())))
  expect(views[1]).toEqual(views[0])
  expect(views[2]).toEqual(views[0])

  const size = await reel.render(join(OUT, 'chit-merge'), 4)
  expect(size).toBeLessThan(5 * 1024 * 1024)
})

// Two stills for places a video cannot go: the choice between two versions (ADR-0016), and
// History's settlement line with an older expense above it (ADR-0004).
test('stills: choosing a version, and an older expense after the settlement line', async ({ browser }) => {
  once()
  test.setTimeout(5 * 60_000)
  mkdirSync(OUT, { recursive: true })
  const phone = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
    return { context, page: await context.newPage(), net: await link(context) }
  }
  const aleks = await phone()
  const theo = await phone()
  const [a, t] = [aleks.page, theo.page]

  const porto = await seed(a, { name: 'Porto', you: 'Aleks R.', others: ['Theo B.'], spends: [{ amountMinor: 12000, paidBy: 'Aleks R.', description: 'Boat ticket' }] })
  await invite(a, t, 'Theo B.')
  for (const page of [a, t]) await open(page, porto, 'Porto')
  for (const p of [aleks, theo]) p.net.cut()
  await a.evaluate(() => window.chit?.change('Boat ticket', 15000))
  await t.evaluate(() => window.chit?.change('Boat ticket', 18000))
  for (const p of [aleks, theo]) p.net.restore()
  await expect(button(a, 'Choose a version')).toBeVisible(slow)
  await expect(footer(a)).toHaveText('Up to date', slow)
  await a.waitForTimeout(1000)
  await tap(a, button(a, 'Choose a version'))
  await expect(button(a, 'Keep my 150.00')).toBeVisible(slow)
  await a.waitForTimeout(1000)
  await a.screenshot({ path: join(OUT, 'chit-conflict.png') })

  const lisbon = await a.evaluate(async () => {
    const chit = window.chit
    if (chit === undefined) throw new Error('no dev hook')
    const id = await chit.create('Lisbon, March', 'EUR', 'Aleks R.')
    await chit.member('Theo B.')
    await chit.spend({ amountMinor: 3600, paidBy: 'Aleks R.', description: 'Taxi to Alfama', date: '2026-03-07' })
    return id
  })
  await expect(a.locator('h1')).toHaveText('Lisbon, March')
  await invite(a, t, 'Theo B.')
  await open(t, lisbon, 'Lisbon, March')
  await tap(t, button(t, 'Pay Aleks 18.00'))
  await tap(t, button(t, 'I’ve sent Aleks 18.00'))
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  await expect(button(a, 'Yes, it arrived')).toBeVisible(slow)
  await a.waitForTimeout(1500)
  // Theo, offline, adds a taxi from the day before; Aleks confirms without having seen it.
  theo.net.cut()
  await t.evaluate(() => window.chit?.spend({ amountMinor: 2000, paidBy: 'Theo B.', description: 'Taxi home', date: '2026-03-06' }))
  await tap(a, button(a, 'Yes, it arrived'))
  await expect(button(a, 'Yes, it arrived')).toHaveCount(0, { timeout: 15_000 })
  theo.net.restore()
  await tap(a, a.getByRole('link', { name: 'See all' }))
  await expect(a.locator('h1')).toHaveText('History')
  await expect(a.getByRole('link', { name: /^Taxi home/ })).toBeVisible(slow)
  await a.waitForTimeout(1000)
  await a.screenshot({ path: join(OUT, 'chit-history.png') })
  await Promise.all([aleks.context.close(), theo.context.close()])
})
