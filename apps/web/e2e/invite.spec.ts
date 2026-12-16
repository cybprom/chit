// Inviting and joining (04-invite-*, 04-edit-name-*, 04-join-*), through the real server.
import { type BrowserContext, expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { darkCards, expectKeyboardReachesAll, expectScreenAssertions, movePixels } from './assertions.ts'
import { link, ready, seed } from './seed.ts'
import { SYNC_SOCKETS } from './ports.ts'

const footer = '[data-sync-footer]'
const DAY = 86_400_000
const GROUP = { name: 'Lisbon, March', you: 'Aleks R.', others: ['Theo B.', 'Maya O.'], spends: [{ amountMinor: 3600, paidBy: 'Aleks R.', among: ['Aleks R.', 'Theo B.'], description: 'Taxi' }] }

// The share sheet and clipboard, stubbed so a test can read what was sent. Without
// `share`, the browser has no share sheet and the app copies instead (DESIGN §10.5).
async function stubShare(context: BrowserContext, share: boolean) {
  await context.addInitScript((share) => {
    const sent: string[] = []
    ;(window as unknown as { sent: string[] }).sent = sent
    Object.defineProperty(navigator, 'share', { value: share ? async (data: { text: string }) => void sent.push(data.text) : undefined, configurable: true })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void sent.push(`copied: ${text}`) }, configurable: true })
  }, share)
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { sent: string[] }).sent)

const people = (page: Page) => page.locator('main li')
const toPeople = async (page: Page) => {
  await page.getByRole('link', { name: /^You and / }).click()
  await expect(page.locator('h1')).toHaveText('People')
}

async function inviteFor(page: Page, who: string): Promise<string> {
  const url = await page.evaluate((who) => window.tally?.invite(who), who)
  if (url === undefined) throw new Error('no invite')
  return url
}

const hidden = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })

test('an invite made offline is shared as a link; Theo joins under his own name; every phone hears of it; a second phone joins as the same Theo', async ({ browser }) => {
  test.setTimeout(180_000)
  const aleks = await browser.newContext()
  await stubShare(aleks, true)
  const a = await aleks.newPage()
  const aNet = await link(aleks)
  const id = await seed(a, GROUP)
  await expect(a.locator(footer)).toHaveText('Up to date')

  // Offline: People, Invite, the link and the share sheet (04-invite-2 … -6).
  await aNet.cut()
  await expect(a.locator(footer)).toHaveText('Saved on this phone')
  await toPeople(a)
  await expect(people(a)).toHaveText(['YYouThis phone · others see you as Aleks R.', 'TTheo B.No phone yetInvite', 'MMaya O.No phone yetInvite'])
  expect(await movePixels(a)).toBe(0)
  await expectScreenAssertions(a)
  await a.getByRole('button', { name: 'Invite Theo' }).click()
  const sheet = a.getByRole('dialog', { name: 'Invite Theo' })
  await expect(sheet).toContainText('This link is for Theo only. It works for 7 days.')
  const url = (await sheet.locator('[data-invite-link]').textContent()) ?? ''
  expect(url).toMatch(/\/j#[A-Za-z0-9_-]+$/)
  await sheet.getByRole('button', { name: 'Share link' }).click()
  expect(await sent(a)).toEqual([`Join Lisbon, March on Tally. You’re in as Theo B., and your expense is waiting: ${url}`])
  await sheet.getByRole('button', { name: 'Copy' }).click()
  await expect(sheet.getByRole('button', { name: 'Copied' })).toBeVisible()
  await expectScreenAssertions(a)
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(people(a).nth(1)).toHaveText('TTheo B.Invited todayResend')

  // Signal again: the invite reaches the server.
  aNet.restore()
  await a.goto(`/g/${id}`)
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: 45_000 })

  // Theo's phone: the preview as of the invite, another name, joined (04-join-1 … -4).
  const theo = await browser.newContext()
  const t = await theo.newPage()
  await t.goto(url)
  await expect(t.locator('h1')).toHaveText('You’re joining Lisbon, March as Theo B.')
  await expect(t.getByText('Aleks made this link for Theo. When Aleks invited you, 1 expense was waiting. Everyone in the group will see you as Theo B.')).toBeVisible()
  expect(await movePixels(t)).toBe(0)
  await expectScreenAssertions(t)
  await t.getByRole('button', { name: 'Use a different name' }).click()
  await t.getByRole('textbox', { name: 'How should people see you?' }).fill('Theo Brandt')
  await t.getByRole('button', { name: 'Use this name' }).click()
  await expect(t.locator('h1')).toHaveText('You’re joining Lisbon, March as Theo Brandt')
  await t.getByRole('button', { name: 'Join as Theo Brandt' }).click()
  await expect(t.locator('h1')).toHaveText('Lisbon, March', { timeout: 30_000 })
  await expect(t.getByText('You joined as Theo Brandt. 1 expense was already here.')).toBeVisible()

  // Aleks's phone: the name is Theo's own now, and the history says a phone joined (04-join-7).
  await toPeople(a)
  await expect(people(a).nth(1)).toHaveText(/^TTheo BrandtJoined/, { timeout: 30_000 })
  await a.goto(`/g/${id}/history`)
  const joined = a.locator('[data-joined]')
  await expect(joined).toHaveText(['TA new phone joined as Theo Brandtwas Theo B. · joined from your invite while you were awayNot Theo?'])
  expect(await movePixels(a)).toBe(0)
  await expectScreenAssertions(a)
  await joined.getByRole('button', { name: 'Not Theo?' }).click()
  const not = a.getByRole('dialog', { name: 'Not Theo?' })
  await expect(not).toContainText('If this wasn’t Theo, only Theo can remove that phone.')
  await expect(not.getByRole('button', { name: /Remove/ })).toHaveCount(0)
  await not.getByRole('button', { name: 'Invite Theo again' }).click()
  await expect(a.getByRole('dialog', { name: 'Invite Theo' }).locator('[data-invite-link]')).toHaveText(/\/j#/)
  await a.getByRole('button', { name: 'Done' }).click()

  // Theo's own phone tells it as this phone.
  await t.goto(`/g/${id}/history`)
  await expect(t.locator('[data-joined]')).toHaveText(['YThis phone joined as Theo Brandtwas Theo B. · from Aleks’s invite'])

  // The same link on a second phone: the same Theo, no new member (ADR-0019).
  const second = await browser.newContext()
  const s = await second.newPage()
  await s.goto(url)
  // A fresh phone shows the link's label, made before Theo renamed himself; keeping it
  // writes nothing back over the name Theo chose (ADR-0021).
  await s.getByRole('button', { name: 'Join as Theo B.' }).click()
  await expect(s.locator('h1')).toHaveText('Lisbon, March', { timeout: 30_000 })
  await a.goto(`/g/${id}/history`)
  await expect(a.locator('[data-joined]')).toHaveCount(2, { timeout: 30_000 })
  await a.goto(`/g/${id}/people`)
  await expect(people(a)).toHaveCount(3)
  await expect(people(a).nth(1)).toHaveText('TTheo BrandtJoinedRemind')

  // Remind: Theo owes Aleks 18.00; the share sheet gets the amount and the group (DESIGN §10.37).
  await a.getByRole('button', { name: 'Remind Theo' }).click()
  expect((await sent(a)).at(-1)).toBe('Hi Theo, a reminder from Lisbon, March on Tally: you owe me €18.00.')
  expect(await movePixels(a)).toBe(0)
  // Once Theo has a phone, only Theo renames Theo (DESIGN §10.6).
  await people(a).nth(1).getByRole('button').first().click()
  const card = a.getByRole('dialog', { name: 'Theo Brandt' })
  await expect(card).toContainText('Added by you · joined')
  await expect(card.getByRole('button', { name: /Edit/ })).toHaveCount(0)
  await card.getByRole('button', { name: 'Remind Theo' }).click()
  expect((await sent(a)).at(-1)).toBe('Hi Theo, a reminder from Lisbon, March on Tally: you owe me €18.00.')
  await Promise.all([aleks.close(), theo.close(), second.close()])
})

test('with no signal the join waits with no spinner, retry or error, shows on the group list, and finishes by itself', async ({ browser }) => {
  test.setTimeout(150_000)
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  await seed(a, GROUP)
  await expect(a.locator(footer)).toHaveText('Up to date')
  const url = await inviteFor(a, 'Theo B.')
  await expect(a.locator(footer)).toHaveText('Up to date')

  const theo = await browser.newContext()
  const tNet = await link(theo)
  await tNet.cut()
  const t = await theo.newPage()
  await t.goto(url)
  await t.getByRole('button', { name: 'Join as Theo B.' }).click()
  await expect(t.getByText(/^There’s no signal right now\./)).toBeVisible()
  await expect(t.locator('h1')).toHaveText('You’re joining Lisbon, March as Theo B.')
  await expect(t.locator(footer)).toHaveText('Waiting for signal to join')
  await expect(t.getByRole('button')).toHaveText(['Done'])
  await expect(t.getByRole('progressbar')).toHaveCount(0)
  expect(await movePixels(t)).toBe(0)
  await expectScreenAssertions(t)
  await expectKeyboardReachesAll(t)

  // Done: the group list keeps a plain row for it, which leads back (DESIGN §10.39).
  await t.getByRole('button', { name: 'Done' }).click()
  const row = t.getByRole('link', { name: /Lisbon, March/ })
  await expect(row).toContainText('Waiting for signal to join')
  expect(await movePixels(t)).toBe(0)
  await row.click()
  await expect(t.locator(footer)).toHaveText('Waiting for signal to join')

  tNet.restore()
  await expect(t.locator('h1')).toHaveText('Lisbon, March', { timeout: 60_000 })
  await Promise.all([aleks.close(), theo.close()])
})

test('an expired link says so, and asks the inviter for a new one through the share sheet (04-join-6)', async ({ browser }) => {
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  await seed(a, GROUP)
  const url = await inviteFor(a, 'Theo B.')

  // The server's own answer to a link past its 7 days (ADR-0019), without waiting a week.
  const theo = await browser.newContext()
  await stubShare(theo, false)
  await theo.routeWebSocket(SYNC_SOCKETS, (ws) => {
    ws.send(JSON.stringify({ t: 'challenge', nonce: 'AQEBAQEBAQEBAQEBAQEBAQ' }))
    ws.onMessage(() => ws.close({ code: 4000, reason: 'expired' }))
  })
  const t = await theo.newPage()
  await t.goto(url)
  await t.getByRole('button', { name: 'Join as Theo B.' }).click()
  await expect(t.locator('h1')).toHaveText('This invite has expired')
  await expect(t.getByText('Invite links work for 7 days. Ask Aleks for a new one; it takes one tap on their side, and everything added for Theo is still there.')).toBeVisible()
  expect(await movePixels(t)).toBe(0)
  await expectScreenAssertions(t)
  await expectKeyboardReachesAll(t)
  await t.getByRole('button', { name: 'Ask Aleks for a new link' }).click()
  await expect(t.getByRole('button', { name: 'Message copied' })).toBeVisible()
  expect(await sent(t)).toEqual(['copied: Hi Aleks, my Tally invite to Lisbon, March has expired. Could you send me a new link?'])
  await t.getByRole('link', { name: 'Start my own group instead' }).click()
  await expect(t).toHaveURL(/\/new$/)
  await Promise.all([aleks.close(), theo.close()])
})

test('a link the server does not know keeps waiting; from 1 day it asks the inviter to open Tally, from 7 also for a new link (DESIGN §10.38)', async ({ browser }) => {
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  const id = await seed(a, GROUP)
  await expect(a.locator(footer)).toHaveText('Up to date')
  for (const [days, ask] of [
    [2, 'This link starts working once Aleks’s phone has had signal. Ask Aleks to open Tally.'],
    [8, 'This link starts working once Aleks’s phone has had signal. Ask Aleks to open Tally, or ask Aleks for a new link.'],
  ] as const) {
    // A token the server never learned, in a link made `days` ago.
    const token = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')
    const hint = { group: 'Lisbon, March', by: 'Aleks', as: 'Theo B.', colour: 2, people: 3, expenses: 1, at: Date.now() - days * DAY, faces: [['A', 1]] as [string, number][] }
    const url = await a.evaluate(({ id, token, hint }) => window.tally?.link(id, token, hint), { id, token, hint })
    const context = await browser.newContext()
    const t = await context.newPage()
    await t.goto(url ?? '')
    await t.getByRole('button', { name: 'Join as Theo B.' }).click()
    await expect(t.getByText('Your phone will finish joining by itself, and everything added for Theo will appear.')).toBeVisible({ timeout: 30_000 })
    await expect(t.getByText(ask)).toBeVisible()
    await expect(t.getByRole('button')).toHaveText(['Done'])
    await context.close()
  }
  await aleks.close()
})

test('"I have an invite link" takes a pasted link to the join screen', async ({ browser }) => {
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  await seed(a, GROUP)
  const url = await inviteFor(a, 'Maya O.')

  const maya = await browser.newContext()
  const m = await maya.newPage()
  await m.goto('/')
  await m.getByRole('textbox', { name: 'What should people call you?' }).fill('Maya')
  await m.getByRole('button', { name: 'Continue as Maya' }).click()
  await m.getByRole('link', { name: 'I have an invite link' }).click()
  await expect(m.locator('h1')).toHaveText('Open an invite link')
  const field = m.getByRole('textbox', { name: 'Open an invite link' })
  await expect(m.getByRole('button', { name: 'Paste a link to continue' })).toHaveAttribute('aria-disabled', 'true')
  await field.fill('https://example.com/nope')
  await expect(m.getByText('That isn’t a Tally invite link.')).toBeVisible()
  await expect(m.getByRole('button', { name: 'Paste a Tally invite link' })).toHaveAttribute('aria-disabled', 'true')
  await expectScreenAssertions(m)
  await field.fill(` ${url} `)
  await m.getByRole('button', { name: 'Open the invite' }).click()
  // The joiner's own first-run name, not the inviter's label (ADR-0007).
  await expect(m.locator('h1')).toHaveText('You’re joining Lisbon, March as Maya')
  await Promise.all([aleks.close(), maya.close()])
})

test('adding someone waits 8 seconds with Undo in place, and is written at once if the page is hidden (DESIGN §10.36); someone with no phone can be renamed (§10.6)', async ({ page }) => {
  test.setTimeout(60_000)
  await seed(page, GROUP)
  await toPeople(page)
  const field = page.getByRole('textbox', { name: 'People' })

  await field.fill('Hanna L.')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText(/^Adding Hanna L\. ·Undo · \ds$/)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(field).toBeVisible()
  await page.waitForTimeout(500)
  await expect(people(page)).toHaveCount(3)

  await field.fill('Hanna L.')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await hidden(page)
  await expect(people(page)).toHaveCount(4)
  await expect(people(page).nth(3)).toHaveText('HHanna L.No phone yetInvite')

  await page.getByRole('textbox', { name: 'People' }).fill('Sam W.')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(people(page)).toHaveCount(4)
  await expect(people(page)).toHaveCount(5, { timeout: 12_000 })
  expect(await movePixels(page)).toBe(0)

  // 04-edit-name-*: Theo has no phone yet, so anyone may rename him.
  await people(page).nth(1).getByRole('button').first().click()
  const card = page.getByRole('dialog', { name: 'Theo B.' })
  await expect(card).toContainText('Added by you · no phone yet')
  await expect(card).toContainText('Everything added for Theo is kept. When Theo opens their invite link, their phone picks all of it up.')
  await expectScreenAssertions(page)
  await card.getByRole('button', { name: 'Edit Theo’s name' }).click()
  const naming = page.getByRole('dialog', { name: 'Theo’s name' })
  await expect(naming).toContainText('This is how Theo appears to everyone in Lisbon, March. Theo can change it again when they join.')
  await naming.getByRole('textbox', { name: 'Name' }).fill('Theo Brandt')
  await naming.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByRole('dialog', { name: 'Theo Brandt' })).toBeVisible()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(people(page).nth(1)).toHaveText('TTheo BrandtNo phone yetInvite')
})

test('a link for a group this phone is already in opens the group', async ({ page }) => {
  const id = await seed(page, GROUP)
  const url = await inviteFor(page, 'Theo B.')
  await ready(page)
  await page.goto(url)
  await expect(page).toHaveURL(new RegExp(`/g/${id}$`))
  await expect(page.locator('h1')).toHaveText('Lisbon, March')
})

// A server that forgot this phone's binding (state 07): what it holds can't go, and the
// footer says so honestly; a new invite for the same member sends it all from this phone.
test('a phone the server refuses for good shows what can’t reach anyone; joining again with a new invite sends it', async ({ browser }) => {
  test.setTimeout(150_000)
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  const id = await seed(a, GROUP)
  await expect(a.locator(footer)).toHaveText('Up to date')
  const first = await inviteFor(a, 'Theo B.')
  await expect(a.locator(footer)).toHaveText('Up to date')

  const theo = await browser.newContext()
  await stubShare(theo, true)
  // While `refuse`, the server answers this phone's auth as one that lost its binding would;
  // a redeem still goes through, and the server knows the phone again after it.
  let refuse = false
  await theo.routeWebSocket(SYNC_SOCKETS, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((message) => {
      const frame = typeof message === 'string' ? (JSON.parse(message) as { t?: string }) : {}
      if (refuse && frame.t === 'auth') return void ws.close({ code: 4000, reason: 'unauthorized' })
      if (frame.t === 'redeem') refuse = false
      server.send(message)
    })
  })
  const t = await theo.newPage()
  await ready(t)
  expect(await t.evaluate((url) => window.tally?.join(url), first)).toBe('joined')
  await expect(t.locator('h1')).toHaveText('Lisbon, March', { timeout: 30_000 })
  await expect(t.locator(footer)).toHaveText('Up to date')

  // The server now refuses Theo's phone; Theo adds an expense.
  refuse = true
  await t.reload()
  await expect(t.locator(footer)).toHaveText('This phone can’t sync with the group', { timeout: 30_000 })
  await t.evaluate(() => window.tally?.spend({ amountMinor: 1200, paidBy: 'Theo B.', description: 'Tram' }))
  const card = t.locator('[data-refused]')
  await expect(card).toContainText('1 can’t reach the others', { timeout: 30_000 })
  await expect(card).toContainText('The server doesn’t know this phone in Lisbon, March any more. What you added is safe on this phone. Ask someone for a new invite link: once you join again, it sends.')
  await expect(t.getByText('held offline')).toHaveCount(0)
  // Can be lost, so the dark card (attend rule), and only it; Theo's own move is still his.
  expect(await darkCards(t)).toEqual(['attend'])
  await expectScreenAssertions(t)
  await expectKeyboardReachesAll(t)
  await card.getByRole('button', { name: 'Ask for a new link' }).click()
  expect((await sent(t)).at(-1)).toBe('Hi, Tally can’t sync my phone in Lisbon, March any more. Could you send me a new invite link?')
  const download = t.waitForEvent('download')
  await card.getByRole('button', { name: 'Save a copy' }).click()
  expect((await download).suggestedFilename()).toMatch(/^tally-lisbon-march-\d{4}-\d{2}-\d{2}\.json$/)
  await card.getByRole('button', { name: 'Not now' }).click()
  await expect(t.locator('[data-refused]')).toHaveText('1 can’t reach the others')

  // A new invite from Aleks; the same phone joins again and what it held reaches Aleks.
  const second = await inviteFor(a, 'Theo B.')
  await expect(a.locator(footer)).toHaveText('Up to date')
  await t.goto(second)
  await t.getByRole('button', { name: /^Join as / }).click()
  await expect(t.locator('h1')).toHaveText('Lisbon, March', { timeout: 30_000 })
  await expect(t.locator(footer)).toHaveText('Up to date', { timeout: 30_000 })
  await a.goto(`/g/${id}/history`)
  await expect(a.getByText('Tram')).toBeVisible({ timeout: 30_000 })
  await Promise.all([aleks.close(), theo.close()])
})

test('Undo shows its window as a fill that drains over 8 seconds and counts the seconds; under reduced motion only the count (DESIGN §10.36)', async ({ page }) => {
  await seed(page, GROUP)
  await toPeople(page)
  await page.getByRole('textbox', { name: 'People' }).fill('Hanna L.')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const fill = page.locator('[data-undo-fill]')
  await expect(fill).toHaveCSS('animation-duration', '8s')
  await expect(fill).toHaveCSS('animation-timing-function', 'linear')
  await expect(page.getByRole('button', { name: 'Undo · 7s' })).toBeVisible({ timeout: 2_500 })
  await page.getByRole('button', { name: 'Undo' }).click()

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('textbox', { name: 'People' }).fill('Hanna L.')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Undo · 8s' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo · 7s' })).toBeVisible({ timeout: 2_500 })
  await expect(page.locator('[data-undo-fill]')).toHaveCount(0)
})

// ADR-0022: only Theo removes a phone that joined as Theo; the removed phone stops syncing,
// says so (state 07, no fix), and the link it came through no longer works.
test('Theo removes a phone that joined as him with the short undo; it is refused for good and says it was removed', async ({ browser }) => {
  test.setTimeout(180_000)
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  const id = await seed(a, GROUP)
  const url = await inviteFor(a, 'Theo B.')
  await expect(a.locator(footer)).toHaveText('Up to date')

  const theo = await browser.newContext()
  const t = await theo.newPage()
  await ready(t)
  expect(await t.evaluate((url) => window.tally?.join(url), url)).toBe('joined')
  await expect(t.locator(footer)).toHaveText('Up to date', { timeout: 30_000 })
  // The same link, sent to the wrong chat.
  const stranger = await browser.newContext()
  const s = await stranger.newPage()
  await ready(s)
  expect(await s.evaluate((url) => window.tally?.join(url), url)).toBe('joined')
  await expect(s.locator(footer)).toHaveText('Up to date', { timeout: 30_000 })

  // On Theo's phone, the other phone is his to remove; nothing is written for 8 seconds.
  await t.goto(`/g/${id}/history`)
  const joined = t.locator('[data-joined]').filter({ hasText: 'A new phone joined as you' })
  await joined.getByRole('button', { name: 'Not you?' }).click()
  const not = t.getByRole('dialog', { name: 'Not you?' })
  await expect(not).toContainText('If this wasn’t you, remove that phone. It stops syncing with Lisbon, March at once; what it added before stays.')
  await expectScreenAssertions(t)
  await expectKeyboardReachesAll(t)
  await not.getByRole('button', { name: 'Remove that phone' }).click()
  await expect(not.getByRole('status')).toContainText('Removing that phone ·')
  expect(await movePixels(t)).toBe(0)
  await not.getByRole('button', { name: /^Undo/ }).click()
  await not.getByRole('button', { name: 'Remove that phone' }).click()
  await hidden(t)
  await expect(not).toContainText('That phone was removed from Lisbon, March.')

  // The removed phone: refused for good, honestly (state 07), with no fix to offer.
  await expect(s.locator(footer)).toHaveText('This phone was removed from the group', { timeout: 30_000 })
  await s.evaluate(() => window.tally?.spend({ amountMinor: 900, paidBy: 'Theo B.', description: 'Ferry' }))
  const card = s.locator('[data-refused]')
  await expect(card).toContainText('1 can’t reach the others', { timeout: 30_000 })
  await expect(card).toContainText('This phone was removed from Lisbon, March. What you added after that stays on this phone and won’t reach the group.')
  await expect(card.getByRole('button')).toHaveText(['Save a copy', 'Not now'])
  expect(await darkCards(s)).toEqual(['attend'])
  await s.reload()
  await expect(s.locator('[data-refused]')).toContainText('1 can’t reach the others', { timeout: 30_000 })

  // Every phone hears of it; the link it came through is revoked with it.
  await a.goto(`/g/${id}/history`)
  await expect(a.locator('[data-joined]').filter({ hasText: 'Theo removed it' })).toHaveCount(1, { timeout: 30_000 })
  await expect(a.getByText('Ferry')).toHaveCount(0)
  const late = await browser.newContext()
  const l = await late.newPage()
  await ready(l)
  expect(await l.evaluate((url) => window.tally?.join(url), url)).toBe('cancelled')

  // Theo's own sheet lists only this phone now.
  await t.goto(`/g/${id}/people`)
  await people(t).filter({ hasText: /^YYou/ }).getByRole('button').first().click()
  const mine = t.getByRole('dialog', { name: 'You' })
  await expect(mine.locator('li')).toHaveText(['This phone'])
  await expect(mine.getByRole('button', { name: 'Invite another phone' })).toBeVisible()
  await Promise.all([aleks.close(), theo.close(), stranger.close(), late.close()])
})

test('a link nobody used can be cancelled with the short undo; opening it then says so and asks for a new one (ADR-0022)', async ({ browser }) => {
  test.setTimeout(150_000)
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  const id = await seed(a, GROUP)
  const url = await inviteFor(a, 'Maya O.')
  await expect(a.locator(footer)).toHaveText('Up to date')
  await toPeople(a)
  await expect(people(a).nth(2)).toHaveText('MMaya O.Invited todayResend')
  await people(a).nth(2).getByRole('button').first().click()
  const sheet = a.getByRole('dialog', { name: 'Maya O.' })
  await sheet.getByRole('button', { name: 'Cancel this link' }).click()
  await expect(sheet.getByRole('status')).toContainText('Cancelling the link ·')
  await expectScreenAssertions(a)
  await expectKeyboardReachesAll(a)
  await hidden(a)
  await expect(sheet.getByRole('button', { name: 'Cancel this link' })).toHaveCount(0)
  await expect(sheet).toContainText('Added by you · no phone yet')
  await sheet.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(people(a).nth(2)).toHaveText('MMaya O.No phone yetInvite')
  await a.goto(`/g/${id}`)
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: 30_000 })

  const maya = await browser.newContext()
  await stubShare(maya, true)
  const m = await maya.newPage()
  await m.goto(url)
  await m.getByRole('button', { name: /^Join as / }).click()
  await expect(m.locator('h1')).toHaveText('This invite was cancelled', { timeout: 30_000 })
  await expect(m.getByText('This link was cancelled. Ask Aleks for a new one; it takes one tap on their side, and everything added for Maya is still there.')).toBeVisible()
  await expect(m.getByText('Waiting for signal to join')).toHaveCount(0)
  expect(await movePixels(m)).toBe(0)
  await expectScreenAssertions(m)
  await expectKeyboardReachesAll(m)
  await m.getByRole('button', { name: 'Ask Aleks for a new link' }).click()
  expect((await sent(m)).at(-1)).toBe('Hi Aleks, my Tally invite to Lisbon, March was cancelled. Could you send me a new link?')
  await Promise.all([aleks.close(), maya.close()])
})

test('with no expenses, the balance shows the join lines under History, with See all, until the first expense (DESIGN §10.41)', async ({ browser }) => {
  test.setTimeout(120_000)
  const aleks = await browser.newContext()
  const a = await aleks.newPage()
  const id = await seed(a, { ...GROUP, spends: [] })
  await expect(a.getByText('No expenses yet')).toBeVisible()
  await expect(a.getByRole('heading', { name: 'History' })).toHaveCount(0)
  const url = await inviteFor(a, 'Theo B.')
  await expect(a.locator(footer)).toHaveText('Up to date')

  const theo = await browser.newContext()
  const t = await theo.newPage()
  await ready(t)
  expect(await t.evaluate((url) => window.tally?.join(url), url)).toBe('joined')

  await a.goto(`/g/${id}`)
  const joined = a.locator('[data-joined]')
  await expect(joined).toHaveText(['TA new phone joined as Theo B.joined from your invite while you were awayNot Theo?'], { timeout: 30_000 })
  await expect(a.getByRole('heading', { name: 'History' })).toBeVisible()
  await expect(a.getByText('No expenses yet')).toBeVisible()
  await expectScreenAssertions(a)
  await expectKeyboardReachesAll(a)
  expect(await movePixels(a)).toBe(0)
  await joined.getByRole('button', { name: 'Not Theo?' }).click()
  await expect(a.getByRole('dialog', { name: 'Not Theo?' })).toContainText('only Theo can remove that phone')
  await a.keyboard.press('Escape')
  await a.getByRole('link', { name: 'See all' }).click()
  await expect(a).toHaveURL(/\/history$/)

  // Theo's phone, past the one-time joined note, says it as this phone.
  await t.goto(`/g/${id}`)
  await expect(t.locator('[data-joined]')).toHaveText(['YThis phone joined as Theo B.from Aleks’s invite'], { timeout: 30_000 })

  // The first expense: Recent takes over, and the join lines are in History only.
  await a.goto(`/g/${id}`)
  // The dev server installs the test hook later; without it `spend` silently does nothing.
  await a.waitForFunction(() => window.tally !== undefined)
  await a.evaluate(() => window.tally?.spend({ amountMinor: 900, paidBy: 'Aleks R.', description: 'Ferry' }))
  await expect(a.getByRole('heading', { name: 'Recent' })).toBeVisible()
  await expect(a.locator('[data-joined]')).toHaveCount(0)
  await Promise.all([aleks.close(), theo.close()])
})
