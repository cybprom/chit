// Screen 01 and the create-group currency sheet, driven only by taps on what is visible
// (touch.ts). The one console call reads the stored date, which no screen shows yet.
import { expect, type Page, test } from '@playwright/test'
import { expectScreenAssertions, SCRIM } from './assertions.ts'
import { expectFiguresFace } from './figures.ts'
import { ACTION, actionElements, link } from './seed.ts'
import { centre, expectStill, tap, touchDrag, typeInto } from './touch.ts'

const footer = '[data-sync-footer]'
const ME = 'Aleks R.'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const amount = (page: Page) => page.locator('[data-amount]')
const keypad = (page: Page) => page.locator('[data-keypad]')
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name })

// First run, create group and its people, through the screens.
async function groupOf(page: Page, name: string, others: readonly string[]) {
  await page.goto('/')
  await typeInto(page, page.getByLabel('What should people call you?'), ME)
  await tap(page, button(page, `Continue as ${ME}`))
  await tap(page, button(page, 'Start a group'))
  await typeInto(page, page.getByLabel('Group name'), name)
  for (const other of others) {
    await typeInto(page, page.getByRole('textbox', { name: 'People', exact: true }), other)
    await tap(page, button(page, 'Add'))
  }
  await tap(page, button(page, `Create ${name}`))
  await expect(page.locator('h1')).toHaveText(name)
}

async function addScreen(page: Page, others: readonly string[] = ['Maya O.', 'Theo B.']) {
  await groupOf(page, 'Lisbon, March', others)
  await tap(page, button(page, 'Add the first expense'))
  await expect(page).toHaveURL(/\/g\/[0-9a-f]+\/add$/)
  // The keypad has finished entering.
  await expect(keypad(page)).toHaveCSS('translate', 'none')
}

const keys = async (page: Page, typed: string) => {
  for (const key of typed) await tap(page, button(page, key === '.' ? 'Decimal point' : key))
}

const listUnder = (page: Page, label: string) => page.locator('section', { has: page.getByRole('heading', { name: label, exact: true }) }).locator('li')
const recent = (page: Page) => listUnder(page, 'Recent')

test.describe('add expense, equal split (screen 01)', () => {
  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('opens with the keypad up and the amount taking input, the rail as its cursor', async ({ page }) => {
    await addScreen(page)
    await expect(amount(page)).toBeFocused()
    await expect(amount(page)).toContainText('0.00')
    await expect(button(page, /PAID BY/)).toContainText('You')
    await expect(page.getByText('Equally')).toBeVisible()
    for (const name of ['You', 'Maya', 'Theo']) await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
    await expect(button(page, 'TYPE AN AMOUNT')).toHaveAttribute('aria-disabled', 'true')
    expect((await actionElements(page)).map((p) => p.owner)).toEqual([''])
    await expect(page.locator('[data-rail]')).toHaveCount(1)
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('type and save is two taps; the per-head line follows each key; the button repeats the amount', async ({ page }) => {
    await addScreen(page)
    await keys(page, '4')
    await expect(page.getByText('1.34 each, three of you')).toBeVisible()
    await keys(page, '2.5')
    await expect(amount(page)).toContainText('42.5')
    await expect(page.getByText('14.17 each, three of you')).toBeVisible()

    const add = button(page, 'ADD 42.50')
    await expect(add).toHaveCSS('background-color', ACTION)
    const owners = (await actionElements(page)).map((p) => `${p.owner}:${p.ownerText}`)
    expect(owners.sort()).toEqual([':', 'BUTTON:ADD 42.50'])

    await tap(page, add)
    await expect(page).toHaveURL(/\/g\/[0-9a-f]+$/)
    await expect(recent(page)).toHaveText(['you42.50'])
  })

  // Depends on the dark design's sizes and spacing, deleted (ADR-0020); back when this screen is rebuilt.
  test.fixme('the keypad does not move by a pixel, whatever is pressed above or on it', async ({ page }) => {
    await addScreen(page)
    const pad = keypad(page)
    for (const key of ['4', '2', 'Decimal point', '5', 'Delete']) await expectStill(page, pad, () => tap(page, button(page, key)))
    await expectStill(page, pad, () => tap(page, button(page, 'Maya')))
    await expectStill(page, pad, () => tap(page, amount(page)))
    await expectStill(page, pad, async () => {
      await tap(page, button(page, /WHEN/))
      await tap(page, sheet(page, 'WHEN').getByRole('button', { name: 'Yesterday' }))
    })
    await expectStill(page, pad, async () => {
      await tap(page, button(page, /PAID BY/))
      await tap(page, sheet(page, 'PAID BY').getByRole('button', { name: 'CLOSE' }))
    })
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('saving offline looks the same: no warning, no disabled state, only the footer’s words (assertion 19)', async ({ page, context }) => {
    const sync = await link(context)
    await addScreen(page)
    await sync.cut()
    await context.setOffline(true)

    await typeInto(page, page.getByLabel('What was it for?'), 'Dinner at Ramiro')
    await tap(page, amount(page))
    await keys(page, '88')
    const add = button(page, 'ADD 88.00')
    await expect(add).toHaveCSS('background-color', ACTION)
    await expect(add).not.toHaveAttribute('aria-disabled')
    await expect(page.locator('main')).not.toContainText(/offline|sync|signal|network/i)
    // State 01: the quiet line it says online, one word different (screen 01's note).
    await expect(page.locator(footer)).toHaveText('SAVED ON THIS PHONE · NOTHING WAITING')
    await tap(page, add)

    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect(recent(page)).toHaveText(['Dinner at Ramiro · you88.00'])
  })

  test('with four people the chips take first names', async ({ page }) => {
    await addScreen(page, ['Maya O.', 'Inés R.', 'Theo B.'])
    await expect(page.locator('main li')).toHaveText(['You', /^(Inés|Maya|Theo)$/, /^(Inés|Maya|Theo)$/, /^(Inés|Maya|Theo)$/])
  })

  // Depends on the dark design's sizes and spacing, deleted (ADR-0020); back when this screen is rebuilt.
  test.fixme('the per-head line is on screen with the keypad up, four people in', async ({ page, browserName }) => {
    // Open question for the owner: at 390×664 (iPhone 14) the content above a 228px keypad
    // cannot fit, so the line sits below the fold until someone scrolls.
    test.fail(browserName === 'webkit', 'per-head line below the fold at 664px tall')
    await addScreen(page, ['Maya O.', 'Inés R.', 'Theo B.'])
    await keys(page, '42.5')
    await expect(page.getByText('10.63 each, four of you')).toBeInViewport({ ratio: 1, timeout: 2000 })
  })

  test('two people sharing a first name keep their full names on the chips', async ({ page }) => {
    await addScreen(page, ['Maya O.', 'Maya K.'])
    await expect(button(page, 'Maya O.')).toBeVisible()
    await expect(button(page, 'Maya K.')).toBeVisible()
  })

  test('chips leave people out, and the line and the command follow', async ({ page }) => {
    await addScreen(page)
    await keys(page, '30')
    await tap(page, button(page, 'Theo'))
    await expect(button(page, 'Theo')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByText('15.00 each, two of you')).toBeVisible()
    await tap(page, button(page, 'You'))
    await expect(page.getByText('30.00, just Maya O.')).toBeVisible()
    await tap(page, button(page, 'Maya'))
    await expect(button(page, 'PICK WHO SHARED')).toHaveAttribute('aria-disabled', 'true')
    await tap(page, button(page, 'Theo'))
    await tap(page, button(page, 'ADD 30.00'))
    await expect(listUnder(page, 'Owe you')).toHaveText(['TTheo B.Owes you30.00'])
  })

  // Depends on the dark design's sizes and spacing, deleted (ADR-0020); back when this screen is rebuilt.
  test.fixme('WHEN opens its sheet and offers words before a calendar', async ({ page }) => {
    await addScreen(page)
    await expect(button(page, /WHEN/)).toContainText('Today')
    await tap(page, button(page, /WHEN/))
    const when = sheet(page, 'WHEN')
    // Still open once it has entered, and usable: the tap below lands on the row.
    await expect(when).toHaveCSS('translate', 'none')
    await expect(when.locator('li').nth(0)).toHaveText('Today')
    await expect(when.locator('li').nth(1)).toHaveText('Yesterday')
    await expect(when.locator('li').nth(2)).toHaveText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+ [A-Z][a-z]+$/)
    await expect(when.locator('li')).toHaveCount(366)
    await expect(when.getByRole('button', { name: 'Today' })).toBeFocused()
    await tap(page, when.getByRole('button', { name: 'Yesterday' }))
    await expect(when).toHaveCount(0)
    await expect(button(page, /WHEN/)).toContainText('Yesterday')
    await expect(button(page, /WHEN/)).toBeFocused()

    await tap(page, button(page, /WHEN/))
    await expect(when).toHaveCSS('translate', 'none')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(button(page, /WHEN/)).toBeFocused()

    await keys(page, '9')
    await tap(page, button(page, 'ADD 9.00'))
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    const written = await page.evaluate(async () => {
      const at = new Date()
      at.setDate(at.getDate() - 1)
      const yesterday = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
      return { yesterday, dates: (await window.tally?.expenses())?.map((e) => e.date) }
    })
    expect(written.dates).toEqual([written.yesterday])
  })

  // Depends on the dark design's sizes and spacing, deleted (ADR-0020); back when this screen is rebuilt.
  test.fixme('PAID BY opens its sheet and picks the payer', async ({ page }) => {
    await addScreen(page)
    await tap(page, button(page, /PAID BY/))
    const paid = sheet(page, 'PAID BY')
    await expect(paid).toHaveCSS('translate', 'none')
    await tap(page, paid.getByRole('button', { name: 'Theo B.' }))
    await expect(button(page, /PAID BY/)).toContainText('Theo B.')
    await keys(page, '36')
    await tap(page, button(page, 'ADD 36.00'))
    await expect(button(page, 'PAY THEO 12.00')).toBeVisible()
  })

  test('typing a description puts the keypad away; tapping the amount brings it back', async ({ page }) => {
    await addScreen(page)
    await tap(page, page.getByLabel('What was it for?'))
    await expect(keypad(page)).toHaveCount(0)
    await expect(page.locator('[data-rail]')).toHaveCount(0)
    await tap(page, amount(page))
    await expect(keypad(page)).toBeVisible()
    await expect(amount(page)).toBeFocused()
  })

  test('CLOSE goes back to the group without adding anything', async ({ page }) => {
    await addScreen(page)
    await keys(page, '5')
    await tap(page, button(page, 'CLOSE'))
    await expect(button(page, 'Add the first expense')).toBeVisible()
  })
})

test('add expense: every digit-only element is set in Roboto Flex, typing and after saving (assertion 25)', async ({ page }) => {
  await addScreen(page)
  await keys(page, '42.5')
  await expect(page.getByText('14.17 each, three of you')).toBeVisible()
  await expectFiguresFace(page)
  await page.getByRole('button', { name: 'ADD 42.50' }).click()
  await expect(recent(page)).toHaveText(['YYou paid42.50'])
  await expectFiguresFace(page)
})

test.describe('create group picks its currency on the sheet (03-create-group-currency)', () => {
  test('the sheet opens over the dimmed screen on the current currency; search finds one; the group is created in it', async ({ page }) => {
    await page.goto('/')
    await typeInto(page, page.getByLabel('What should people call you?'), ME)
    await tap(page, button(page, `Continue as ${ME}`))
    await tap(page, button(page, 'Start a group'))
    await typeInto(page, page.getByLabel('Group name'), 'Kyoto')
    await typeInto(page, page.getByRole('textbox', { name: 'People', exact: true }), 'Mika T.')
    await tap(page, button(page, 'Add'))
    await expect(button(page, 'Currency, EUR')).toContainText('Euro')
    await tap(page, button(page, 'Currency, EUR'))
    const currencies = sheet(page, 'Group currency')
    await expect(currencies).toHaveCSS('translate', 'none')
    await expect(currencies.getByRole('button', { name: /^EUR/ })).toBeFocused()
    await expect(currencies.getByRole('button', { name: /^EUR/ })).toHaveAttribute('aria-current', 'true')
    // The scrim behind, the screen at behind-sheet on it (DESIGN §3 Surface).
    await expect(page.locator('#root')).toHaveClass(/behind-sheet/)
    await expect(page.locator('html')).toHaveCSS('background-color', SCRIM)
    await expectScreenAssertions(page)

    await typeInto(page, currencies.getByRole('searchbox', { name: 'Group currency' }), 'yen')
    await expect(currencies.getByRole('button', { name: /^JPY/ })).toBeVisible()
    await expect(currencies.getByRole('button', { name: /^EUR/ })).toHaveCount(0)
    await tap(page, currencies.getByRole('button', { name: /^JPY/ }))
    await expect(currencies).toHaveCount(0)
    await expect(page.locator('#root')).not.toHaveClass(/behind-sheet/)
    await expect(button(page, 'Currency, JPY')).toBeFocused()
    await expect(button(page, 'Currency, JPY')).toContainText(/Japanese yen/i)

    await tap(page, button(page, 'Create Kyoto'))
    await expect(page.locator('h1')).toHaveText('Kyoto')
    // The yen has no minor unit: the glyph beside the amount, and no decimal key.
    await tap(page, button(page, 'Add the first expense'))
    await expect(amount(page)).toHaveText(/^Amount¥0$/)
    await expect(button(page, 'Decimal point')).toHaveCount(0)
  })

  // Opens the currency sheet on a fresh create-group form, settled in place.
  const openSheet = async (page: Page) => {
    await page.goto('/')
    await typeInto(page, page.getByLabel('What should people call you?'), ME)
    await tap(page, button(page, `Continue as ${ME}`))
    await tap(page, button(page, 'Start a group'))
    await tap(page, button(page, 'Currency, EUR'))
    const currencies = sheet(page, 'Group currency')
    await expect(currencies).toHaveCSS('translate', 'none')
    return currencies
  }
  const handle = (page: Page) => sheet(page, 'Group currency').locator('[data-sheet-handle]')
  const closesAnimated = async (page: Page, act: () => Promise<void>) => {
    // Watches the dialog for the closing state while the act runs.
    await page.evaluate(() => {
      const w = window as unknown as { __closing: boolean }
      w.__closing = false
      const dialog = document.querySelector('dialog')
      if (dialog === null) throw new Error('no sheet')
      new MutationObserver(() => {
        if (dialog.hasAttribute('data-closing')) w.__closing = true
      }).observe(dialog, { attributes: true })
    })
    await act()
    await expect(sheet(page, 'Group currency')).toHaveCount(0)
    return page.evaluate(() => (window as unknown as { __closing: boolean }).__closing)
  }

  test.describe('dragged down by a finger', () => {
    test.skip(({ browserName }) => browserName === 'webkit', 'Playwright has no touch-move input for WebKit, only taps')

    test('past a third of its height, it slides away and the currency stays', async ({ page }) => {
      await openSheet(page)
      const height = (await handle(page).locator('xpath=ancestor::dialog').boundingBox())?.height ?? 0
      expect(await closesAnimated(page, () => touchDrag(page, handle(page), height * 0.5, { steps: 30, ms: 1500 }))).toBe(true)
      await expect(button(page, 'Currency, EUR')).toBeFocused()
    })

    test('short of a third, slowly, it springs back and stays open', async ({ page }) => {
      const currencies = await openSheet(page)
      await touchDrag(page, handle(page), 80, { steps: 20, ms: 800 })
      await expect(currencies).toBeVisible()
      await expect(currencies).not.toHaveAttribute('data-dragging')
      await expect(currencies).toHaveCSS('translate', 'none')
      // Still usable after springing back.
      await tap(page, currencies.getByRole('button', { name: /^EUR/ }))
      await expect(currencies).toHaveCount(0)
    })

    test('a quick downward flick closes it, however short', async ({ page }) => {
      await openSheet(page)
      expect(await closesAnimated(page, () => touchDrag(page, handle(page), 60, { steps: 3, ms: 45 }))).toBe(true)
    })

    test('a tap on the handle is not a drag: Cancel still works', async ({ page }) => {
      await openSheet(page)
      await tap(page, sheet(page, 'Group currency').getByRole('button', { name: 'Cancel' }))
      await expect(sheet(page, 'Group currency')).toHaveCount(0)
    })
  })

  test('Escape and a tap on the backdrop close it with the slide; reduced motion closes it at once', async ({ page }) => {
    await openSheet(page)
    expect(await closesAnimated(page, () => page.keyboard.press('Escape'))).toBe(true)
    await tap(page, button(page, 'Currency, EUR'))
    await expect(sheet(page, 'Group currency')).toHaveCSS('translate', 'none')
    const { x } = await centre(sheet(page, 'Group currency'))
    // Above the sheet is the backdrop: the tap lands on the dialog itself.
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
    expect(await closesAnimated(page, () => (touch ? page.touchscreen.tap(x, 40) : page.mouse.click(x, 40)))).toBe(true)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await tap(page, button(page, 'Currency, EUR'))
    expect(await closesAnimated(page, () => tap(page, sheet(page, 'Group currency').getByRole('button', { name: 'Cancel' })))).toBe(false)
  })

  test('Cancel closes the sheet and keeps the currency', async ({ page }) => {
    await page.goto('/')
    await typeInto(page, page.getByLabel('What should people call you?'), ME)
    await tap(page, button(page, `Continue as ${ME}`))
    await tap(page, button(page, 'Start a group'))
    await tap(page, button(page, 'Currency, EUR'))
    await tap(page, sheet(page, 'Group currency').getByRole('button', { name: 'Cancel' }))
    await expect(sheet(page, 'Group currency')).toHaveCount(0)
    await expect(button(page, 'Currency, EUR')).toBeFocused()
  })
})
