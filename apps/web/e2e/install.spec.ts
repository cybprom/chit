// The install guide on Android (14-install-android-*, 14-install-not-now-*, DESIGN §10.45).
// The browser's prompt and the installed app are faked: a `beforeinstallprompt` event the test
// dispatches, and `display-mode: standalone` answered by an init script.
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { expectFocusRings, expectScreenAssertions, moveElements } from './assertions.ts'
import { seed } from './seed.ts'
import { played, slowed } from './motion.ts'
import { tap, typeInto } from './touch.ts'

const ME = 'Aleks R.'
const TITLE = 'Add Chit to your Home Screen'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const card = (page: Page) => page.getByRole('region', { name: TITLE })

declare global {
  interface Window {
    prompted?: number
  }
}

// What Chrome does when the page is installable; `outcome` is what the person taps in its prompt.
async function offer(page: Page, outcome: 'accepted' | 'dismissed' = 'accepted') {
  await page.evaluate((outcome) => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => {
        window.prompted = (window.prompted ?? 0) + 1
      },
      userChoice: Promise.resolve({ outcome }),
    })
    window.dispatchEvent(event)
  }, outcome)
}

// What this phone kept, read from storage, so a reload never races the write.
const kept = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string | undefined>((resolve, reject) => {
        const open = indexedDB.open('chit')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const get = open.result.transaction('meta').objectStore('meta').get('device:install')
          get.onsuccess = () => resolve(get.result as string | undefined)
          get.onerror = () => reject(get.error)
        }
      }),
  )

async function firstExpense(page: Page) {
  await page.goto('/')
  await typeInto(page, page.getByLabel('What should people call you?'), ME)
  await tap(page, button(page, `Continue as ${ME}`))
  await tap(page, button(page, 'Start a group'))
  await typeInto(page, page.getByLabel('Group name'), 'Porto')
  await typeInto(page, page.getByRole('textbox', { name: 'People', exact: true }), 'Inés R.')
  await tap(page, button(page, 'Add'))
  await tap(page, button(page, 'Create Porto'))
  await tap(page, button(page, 'Add the first expense'))
  await tap(page, button(page, '9'))
  await tap(page, button(page, 'Add 9.00'))
  await expect(page.locator('h1')).toHaveText('Porto')
}

// Through the header, not a page load: a load would drop the browser's held prompt.
async function ownSheet(page: Page) {
  await tap(page, page.locator('header a[href$="/people"]'))
  await page.locator('main li').filter({ hasText: /^.You/ }).getByRole('button').first().click()
  const mine = page.getByRole('dialog', { name: 'You' })
  await expect(mine).toHaveCSS('translate', 'none')
  return mine
}

test.describe('Android', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'the browser prompt is Chrome’s')

  test('after the first expense, a quiet card offers the browser’s prompt; installing removes it for good', async ({ page }) => {
    await firstExpense(page)
    // Without the browser's prompt there is nothing to offer.
    await expect(card(page)).toHaveCount(0)
    await offer(page)
    await expect(card(page)).toBeVisible()
    await expect(card(page)).toContainText('So this phone keeps your entries safe. It opens like any other app.')
    await expect(card(page).getByRole('button')).toHaveText(['Install Chit', 'Not now'])
    // Quiet: nothing in it is terracotta or the dark card (DESIGN §10.45, assertions 02, 07).
    expect((await moveElements(page)).some((p) => p.text.includes(TITLE))).toBe(false)
    await expect(page.locator('[data-attend]')).toHaveCount(0)
    await expectScreenAssertions(page)
    // Tab from the top, as a fresh page does, not from the add form's last tap.
    await page.reload()
    await offer(page)
    await expect(card(page)).toBeVisible()
    expect(await expectFocusRings(page, 7)).toEqual(['Groups', 'IYou and one friend', 'See all', 'YYou paid9.00', 'Install Chit', 'Not now', 'Add'])
    for (const b of await card(page).getByRole('button').all()) expect((await b.boundingBox())?.height).toBeGreaterThanOrEqual(44)

    await tap(page, button(page, 'Install Chit'))
    await expect(card(page)).toHaveCount(0)
    expect(await page.evaluate(() => window.prompted)).toBe(1)
    await expect.poll(() => kept(page)).toContain('"installed":true')
    // Installed is kept on this phone: the tab never offers it again.
    await page.reload()
    await offer(page)
    await expect(page.locator('h1')).toHaveText('Porto')
    await expect(card(page)).toHaveCount(0)
    await expect((await ownSheet(page)).getByRole('button', { name: /Add to Home Screen/ })).toHaveCount(0)
  })

  // An arriving card fades in where it stands (DESIGN §3 Motion 16). Hidden while empty, its place
  // was the window's corner, and it slid in from there.
  test('the card arrives in place: it fades in, nothing slides', async ({ page }) => {
    await slowed(page, 1)
    await firstExpense(page)
    await page.evaluate(() => {
      for (const a of document.getAnimations()) if (!(a instanceof CSSTransition) && a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) a.finish()
    })
    await played(page)
    await offer(page)
    await expect(card(page)).toBeVisible()
    const first = await card(page).boundingBox()
    const plays = await played(page)
    expect(plays.filter((p) => p.kind === 'shift' && p.now.includes(TITLE))).toEqual([])
    expect(plays.filter((p) => p.kind === 'fade' && p.now.includes(TITLE))).toHaveLength(1)
    await page.evaluate(() => {
      for (const a of document.getAnimations()) if (!(a instanceof CSSTransition) && a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) a.finish()
    })
    expect(await card(page).boundingBox()).toEqual(first)
  })

  test('Not now hides the card on this phone; your own sheet keeps a row that opens the prompt', async ({ page }) => {
    await firstExpense(page)
    await offer(page, 'dismissed')
    await tap(page, button(page, 'Not now'))
    await expect(card(page)).toHaveCount(0)
    await expect.poll(() => kept(page)).toContain('"dismissed":true')
    await page.reload()
    await offer(page, 'dismissed')
    await expect(page.locator('h1')).toHaveText('Porto')
    await expect(card(page)).toHaveCount(0)

    const mine = await ownSheet(page)
    const row = mine.getByRole('button', { name: /Add to Home Screen/ })
    await expect(row).toContainText('So this phone keeps your entries safe')
    await tap(page, row)
    expect(await page.evaluate(() => window.prompted)).toBe(1)
    // Dismissed in Chrome's prompt: the prompt is spent, so nothing offers it until Chrome does again.
    await expect(row).toHaveCount(0)
  })

  test('no card before this phone saves an expense, though the row is there', async ({ page }) => {
    await seed(page, { name: 'Porto', you: ME, others: ['Inés R.'], spends: [{ amountMinor: 900, paidBy: 'Inés R.' }] })
    await offer(page)
    await expect(card(page)).toHaveCount(0)
    await expect((await ownSheet(page)).getByRole('button', { name: /Add to Home Screen/ })).toBeVisible()
  })

  test('inside the installed app nothing about installing shows', async ({ page }) => {
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window)
      window.matchMedia = (query: string) => (query === '(display-mode: standalone)' ? ({ ...real(query), matches: true, media: query, addEventListener: () => undefined } as MediaQueryList) : real(query))
    })
    await firstExpense(page)
    await offer(page)
    await expect(card(page)).toHaveCount(0)
    await expect((await ownSheet(page)).getByRole('button', { name: /Add to Home Screen/ })).toHaveCount(0)
  })
})

test.describe('iPhone, any browser', () => {
  test.skip(({ browserName }) => browserName !== 'webkit', 'the iPhone project')
  const FIRST = 'On iPhone? Add Chit to your Home Screen first'
  const first = (page: Page) => page.getByRole('button', { name: new RegExp(`^${FIRST.replace('?', '\\?')}`) })

  test('with no groups yet, first run and the empty list offer installing first; the steps say “your browser”', async ({ page }) => {
    await page.goto('/')
    await expect(first(page)).toBeVisible()
    await expect(page.getByRole('link', { name: 'I have an invite link' })).toBeVisible()
    await tap(page, first(page))
    const sheet = page.getByRole('dialog', { name: TITLE })
    await expect(sheet).toHaveCSS('translate', 'none')
    await expect(sheet.locator('li')).toHaveText([/^1Tap the Share button/, /^2Tap “Add to Home Screen”Scroll the list/, /^3Tap “Add”Top right/])
    await expect(sheet).toContainText('Three taps in your browser.')
    await expect(sheet).not.toContainText('Safari')
    await expectScreenAssertions(page)
    await tap(page, sheet.getByRole('button', { name: 'Got it', exact: true }))
    await expect(sheet).toHaveCount(0)

    await typeInto(page, page.getByLabel('What should people call you?'), ME)
    await tap(page, button(page, `Continue as ${ME}`))
    await expect(button(page, 'Start a group')).toBeVisible()
    await expect(first(page)).toBeVisible()
  })

  test('with groups, the card opens the move guide; Not now hides it; your own sheet keeps the row', async ({ page }) => {
    await firstExpense(page)
    // Nothing from the browser is needed on iPhone.
    await expect(card(page)).toBeVisible()
    await expect(card(page).getByRole('button')).toHaveText(['Show me how', 'Not now'])
    await tap(page, button(page, 'Show me how'))
    const guide = page.getByRole('dialog', { name: 'The Home Screen app starts fresh' })
    await expect(guide).toHaveCSS('translate', 'none')
    await expect(guide.locator('li')).toHaveText([/^1Wait until it says “Up to date”/, /^2Add Chit to your Home Screen/, /^3Here, copy your move link/, /^4In the Home Screen app, paste it/])
    await expect(guide).not.toContainText('Safari')
    await expectScreenAssertions(page)
    await tap(page, guide.getByRole('button', { name: 'Start', exact: true }))
    await expect(guide).toHaveCount(0)

    await tap(page, button(page, 'Not now'))
    await expect(card(page)).toHaveCount(0)
    await expect.poll(() => kept(page)).toContain('"dismissed":true')
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Porto')
    await expect(card(page)).toHaveCount(0)
    const mine = await ownSheet(page)
    await expect(mine.getByRole('button')).toContainText(['Edit your name', 'Move to another phone', 'Add to Home Screen'])
    await tap(page, mine.getByRole('button', { name: /^Add to Home Screen/ }))
    await expect(page.getByRole('dialog', { name: 'The Home Screen app starts fresh' })).toBeVisible()
  })

  test('inside the Home Screen app nothing about installing shows, at first run or after', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }))
    await page.goto('/')
    await expect(page.getByRole('link', { name: 'I have an invite link' })).toBeVisible()
    await expect(first(page)).toHaveCount(0)
    await firstExpense(page)
    await expect(card(page)).toHaveCount(0)
    await expect((await ownSheet(page)).getByRole('button', { name: /^Add to Home Screen/ })).toHaveCount(0)
  })
})

test('on Android, first run says nothing about installing first', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the Android project')
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'I have an invite link' })).toBeVisible()
  await expect(page.getByText('On iPhone?')).toHaveCount(0)
})
