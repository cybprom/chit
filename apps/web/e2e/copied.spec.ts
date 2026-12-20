// "Copied" in place of "Copy" (DESIGN §3 Motion 15, ADR-0025): the old word goes at once, the new
// fades in out of a 4px blur over 400ms; the chip keeps the width of the longer word; "Copy" comes
// back the same way after 2s.
import { type BrowserContext, expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { motionDuring, offReduced } from './motion.ts'
import { SYNC_SOCKETS } from './ports.ts'
import { LISBON, ready, seed } from './seed.ts'
import { boxOf, tap, tapNow } from './touch.ts'

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Invite Theo' })
const chip = (page: Page) => sheet(page).locator('button', { has: page.locator('[data-word]') })

async function openInvite(page: Page): Promise<void> {
  // Every browser copies, whatever its clipboard permissions.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => undefined }, configurable: true })
  })
  await seed(page, LISBON)
  await page.getByRole('link', { name: /^You and / }).click()
  await expect(page.locator('h1')).toHaveText('People')
  await tap(page, page.getByRole('button', { name: 'Invite Theo' }))
  await expect(sheet(page)).toHaveCSS('translate', 'none')
}

test.describe('Copied (DESIGN §3 Motion 15)', () => {
  test('the chip keeps its width, and the link beside it does not move', async ({ page }) => {
    await openInvite(page)
    const before = await boxOf(chip(page))
    const link = await boxOf(sheet(page).locator('[data-invite-link]'))
    await tap(page, chip(page))
    await expect(sheet(page).getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
    const after = await boxOf(chip(page))
    expect(after.width).toBeCloseTo(before.width, 1)
    expect(after.x).toBeCloseTo(before.x, 1)
    expect((await boxOf(sheet(page).locator('[data-invite-link]'))).width).toBeCloseTo(link.width, 1)
    // Only the word shown is in the chip's text.
    expect(await chip(page).textContent()).toBe('Copied')
  })

  test('“Copied” fades in out of a 4px blur over 400ms ease-out; “Copy” goes at once', async ({ page }) => {
    await openInvite(page)
    const motions = await motionDuring(page, async () => {
      await tap(page, chip(page))
      await expect(chip(page).locator('[data-word]')).toHaveText('Copied')
    })
    const fades = motions.filter((m) => m.on === 'span' && m.moves.includes('filter'))
    expect(fades.map((m) => ({ ...m, moves: m.moves.split(',').sort().join(',') }))).toEqual([{ on: 'span', moves: 'filter,opacity', ms: 400 }])
  })

  test('its curve is ease-out, from blur(4px), on the new word only', async ({ page }) => {
    await openInvite(page)
    await page.evaluate(() => {
      const w = window as unknown as { seen: { word: string | null; easing: string; first: string }[] }
      w.seen = []
      new MutationObserver(() => {
        for (const el of document.querySelectorAll('[data-word]'))
          for (const a of el.getAnimations()) {
            const effect = a.effect as KeyframeEffect
            w.seen.push({ word: el.getAttribute('data-word'), easing: String(effect.getTiming().easing), first: String(effect.getKeyframes()[0]?.filter) })
          }
      }).observe(document.body, { subtree: true, attributes: true, childList: true })
    })
    await tap(page, chip(page))
    await expect(sheet(page).getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
    const seen = await page.evaluate(() => (window as unknown as { seen: { word: string; easing: string; first: string }[] }).seen)
    expect(seen.length).toBeGreaterThan(0)
    expect(new Set(seen.map((s) => JSON.stringify(s)))).toEqual(new Set([JSON.stringify({ word: 'done', easing: 'ease-out', first: 'blur(4px)' })]))
  })

  test('“Copy” comes back after 2s, the same way', async ({ page }) => {
    await openInvite(page)
    await tap(page, chip(page))
    await expect(sheet(page).getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(sheet(page).getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
    const back = await motionDuring(page, () => expect(sheet(page).getByRole('button', { name: 'Copy', exact: true })).toBeVisible({ timeout: 2000 }))
    expect(back.filter((m) => m.moves.includes('filter')).map((m) => m.ms)).toEqual([400])
  })

  test('a tap goes straight through while the word fades: Copy again, then Done', async ({ page }) => {
    await openInvite(page)
    await tapNow(page, chip(page))
    await tapNow(page, chip(page))
    await expect(sheet(page).getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
    await tapNow(page, sheet(page).getByRole('button', { name: 'Done', exact: true }))
    await expect(sheet(page)).toHaveCount(0)
  })
})

test.describe('Copied under reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the word changes at once', async ({ page }) => {
    await openInvite(page)
    const motions = await motionDuring(page, () => tap(page, chip(page)))
    expect(offReduced(motions)).toEqual([])
    expect(motions.filter((m) => m.moves.includes('filter'))).toEqual([])
    await expect(sheet(page).getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
  })
})

// The same words wherever a message or a link is copied in place: People's reminders, the ended
// invite's ask.
const copies = (context: BrowserContext) =>
  context.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => undefined }, configurable: true })
  })

// Every animation a word gets from here on: which word, how long, from what.
async function recordFades(page: Page, control: Locator): Promise<() => Promise<{ word: string; ms: number; first: string }[]>> {
  await page.evaluate(() => document.querySelector('[data-watched]')?.removeAttribute('data-watched'))
  await control.evaluate((el) => el.setAttribute('data-watched', ''))
  await page.evaluate(() => {
    const w = window as unknown as { fades: { word: string; ms: number; first: string }[] | undefined }
    // One observer a page; a second call starts the list again.
    const fresh = w.fades === undefined
    w.fades = []
    if (!fresh) return
    const seen = new Set<Animation>()
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-watched] [data-word]'))
        for (const a of el.getAnimations()) {
          if (seen.has(a)) continue
          seen.add(a)
          const effect = a.effect as KeyframeEffect
          w.fades?.push({ word: el.getAttribute('data-word') ?? '', ms: Number(effect.getTiming().duration), first: String(effect.getKeyframes()[0]?.filter) })
        }
    }).observe(document.body, { subtree: true, attributes: true, childList: true, characterData: true })
  })
  return () => page.evaluate(() => (window as unknown as { fades: { word: string; ms: number; first: string }[] }).fades)
}

// innerText, not textContent: the hidden word is in the text but not shown.
// biome-ignore lint/performance/useDomNodeTextContent: the shown text is the point
const shownWord = (control: Locator) => control.evaluate((el) => (el as HTMLElement).innerText.trim())

// Width held, the new word faded in, and back after 2s the same way. `control` must not be found by
// its name, which is the word that changes.
async function expectCopied(page: Page, control: Locator, done: string, rest: string): Promise<void> {
  const before = await boxOf(control)
  const fades = await recordFades(page, control)
  await tap(page, control)
  await expect.poll(() => shownWord(control)).toBe(done)
  const after = await boxOf(control)
  expect(after.width).toBeCloseTo(before.width, 1)
  expect(after.x).toBeCloseTo(before.x, 1)
  // Read every 100ms: the default steps reach 1s apart, and under load the read after the 2s
  // timer could fall past the bound though the word had come back.
  await expect.poll(() => shownWord(control), { timeout: 3000, intervals: [100] }).toBe(rest)
  expect(await fades()).toEqual([
    { word: 'done', ms: 400, first: 'blur(4px)' },
    { word: 'rest', ms: 400, first: 'blur(4px)' },
  ])
}

test('People: Remind, on the row and on the person’s sheet, says it was copied in place and comes back', async ({ browser }) => {
  test.setTimeout(120_000)
  const aleks = await browser.newContext()
  await copies(aleks)
  const a = await aleks.newPage()
  await seed(a, { name: 'Lisbon, March', you: 'Aleks R.', others: ['Theo B.'], spends: [{ amountMinor: 3600, paidBy: 'Aleks R.', among: ['Aleks R.', 'Theo B.'] }] })
  const invite = await a.evaluate(() => window.chit?.invite('Theo B.'))
  if (invite === undefined) throw new Error('no invite')
  await expect(a.locator('[data-sync-footer]')).toHaveText('Up to date', { timeout: 45_000 })
  const theo = await browser.newContext()
  const t = await theo.newPage()
  await ready(t)
  expect(await t.evaluate((url) => window.chit?.join(url), invite)).toBe('joined')
  await a.getByRole('link', { name: /^You and / }).click()
  const row = a.locator('main li').nth(1)
  await expect(row).toContainText('Remind', { timeout: 45_000 })
  // The row's chip keeps its name, for whom it reminds; its word changes.
  await expectCopied(a, row.getByRole('button', { name: 'Remind Theo' }), 'Copied', 'Remind')
  await tap(a, row.getByRole('button').first())
  const card = a.getByRole('dialog', { name: 'Theo B.' })
  await expect(card).toHaveCSS('translate', 'none')
  await expectCopied(a, card.locator('button', { has: a.locator('[data-word]') }), 'Reminder copied', 'Remind Theo')
  await Promise.all([aleks.close(), theo.close()])
})

test('an ended invite: “Message copied” in place of the ask, then the ask again', async ({ browser }) => {
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  await seed(a, LISBON)
  const url = await a.evaluate(() => window.chit?.invite('Theo B.'))
  if (url === undefined) throw new Error('no invite')
  const theo = await browser.newContext()
  await copies(theo)
  await theo.routeWebSocket(SYNC_SOCKETS, (ws) => {
    ws.send(JSON.stringify({ t: 'challenge', nonce: 'AQEBAQEBAQEBAQEBAQEBAQ' }))
    ws.onMessage(() => ws.close({ code: 4000, reason: 'expired' }))
  })
  const t = await theo.newPage()
  await t.goto(url)
  await t.getByRole('button', { name: 'Join as Theo B.' }).click()
  await expect(t.locator('h1')).toHaveText('This invite has expired')
  await expect(t.getByRole('button', { name: 'Ask Aleks for a new link' })).toBeVisible()
  await expectCopied(t, t.locator('button', { has: t.locator('[data-word]') }), 'Message copied', 'Ask Aleks for a new link')
  await Promise.all([aleks.close(), theo.close()])
})
