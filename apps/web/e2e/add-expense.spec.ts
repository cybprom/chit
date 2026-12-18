// Add expense (06-add-expense-*) and the create-group currency sheet, driven only by taps on
// what is visible (touch.ts). The one console call reads the stored date, which no screen
// shows yet.
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { expectFocusRings, expectScreenAssertions, INACTIVE, INK, moveElements, SCRIM, SURFACE } from './assertions.ts'
import { expectFiguresFace } from './figures.ts'
import { link } from './seed.ts'
import { centre, expectStill, tabToNext, tap, touchDrag, typeInto } from './touch.ts'

const footer = '[data-sync-footer]'
const ME = 'Aleks R.'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const amount = (page: Page) => page.locator('[data-amount]')
const keypad = (page: Page) => page.locator('[data-keypad]')
const perHead = (page: Page) => page.locator('[data-per-head]')
const sheet = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name })
const row = (page: Page, label: string) => page.locator('main li button', { hasText: new RegExp(`^${label}`) })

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

// Opens a sheet from its row and waits for it to finish entering.
async function openSheet(page: Page, label: string, name: string | RegExp) {
  await tap(page, row(page, label))
  const opened = sheet(page, name)
  await expect(opened).toHaveCSS('translate', 'none')
  return opened
}

const section = (page: Page, label: string) => page.locator('section', { has: page.getByRole('heading', { name: label, exact: true }) }).locator('li')

test.describe('add expense, the form (06-add-expense-*)', () => {
  test('opens with the keypad up, the amount taking input and everything else pre-answered (06-add-expense-empty)', async ({ page }) => {
    await addScreen(page)
    await expect(amount(page)).toBeFocused()
    await expect(amount(page)).toHaveText('€0.00')
    await expect(button(page, 'Currency, EUR')).toHaveText('EUR')
    await expect(row(page, 'When')).toHaveText('WhenToday')
    await expect(row(page, 'Paid by')).toHaveText('Paid byYYou')
    await expect(row(page, 'Split')).toHaveText('SplitEqually, all three')
    const add = button(page, 'Type an amount')
    await expect(add).toHaveAttribute('aria-disabled', 'true')
    await expect(add).toHaveCSS('background-color', INACTIVE)
    await expect(perHead(page)).toHaveCount(0)
    // Adding is not a money move: no terracotta anywhere (DESIGN §4, assertions 01–05).
    expect(await moveElements(page)).toEqual([])
    await expectScreenAssertions(page)
  })

  test('type and save is two taps; the per-head line names who gets the extra cent, and the balance agrees (assertion 22)', async ({ page }) => {
    await addScreen(page)
    await keys(page, '4')
    await expect(perHead(page)).toHaveText(/^1\.33 each\. The extra 0\.01 will be added to (your|Maya’s|Theo’s) share\.$/)
    await keys(page, '2.5')
    await expect(amount(page)).toContainText('42.5')
    const line = (await perHead(page).textContent()) ?? ''
    expect(line).toMatch(/^14\.16 each\. The extra 0\.02 will be added to (Maya’s and your|Theo’s and your|Maya’s and Theo’s) shares, one cent each\.$/)

    // Confirm style, never terracotta: adding is not a money move (DESIGN §4).
    const add = button(page, 'Add 42.50')
    await expect(add).toHaveCSS('background-color', SURFACE)
    await expect(add).toHaveCSS('border-top-color', INK)
    expect(await moveElements(page)).toEqual([])
    await expectScreenAssertions(page)

    await tap(page, add)
    await expect(page).toHaveURL(/\/g\/[0-9a-f]+$/)
    await expect(section(page, 'Recent')).toHaveText(['YYou paid42.50'])
    // Whoever the line named owes the extra cent; the other owes the plain share.
    for (const name of ['Maya', 'Theo']) {
      const owes = line.includes(`${name}’s`) ? '14.17' : '14.16'
      await expect(section(page, 'Owe you').filter({ hasText: name })).toHaveText(new RegExp(`Pays you${owes.replace('.', '\\.')}$`))
    }
  })

  test('the keypad does not move by a pixel, whatever is pressed above or on it', async ({ page }) => {
    await addScreen(page)
    const pad = keypad(page)
    for (const key of ['4', '2', 'Decimal point', '5', 'Delete']) await expectStill(page, pad, () => tap(page, button(page, key)))
    await expectStill(page, pad, () => tap(page, amount(page)))
    await expectStill(page, pad, async () => {
      const when = await openSheet(page, 'When', 'When was it?')
      await tap(page, when.getByRole('button', { name: /^Yesterday/ }))
      await expect(when).toHaveCount(0)
    })
    await expectStill(page, pad, async () => {
      const paid = await openSheet(page, 'Paid by', 'Who paid?')
      await tap(page, paid.getByRole('button', { name: 'Cancel' }))
      await expect(paid).toHaveCount(0)
    })
  })

  test('saving offline looks the same: no warning, no disabled state, only the footer’s words (assertion 19)', async ({ page, context }) => {
    const sync = await link(context)
    await addScreen(page)
    await sync.cut()
    await context.setOffline(true)

    await typeInto(page, page.getByLabel('What was it for?'), 'Dinner at Ramiro')
    await tap(page, amount(page))
    await keys(page, '88')
    const add = button(page, 'Add 88.00')
    await expect(add).not.toHaveAttribute('aria-disabled')
    await expect(page.locator('main')).not.toContainText(/offline|sync|signal|network/i)
    await expect(page.locator(footer)).toHaveText('Saved on this phone')
    await tap(page, add)

    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect(section(page, 'Recent')).toHaveText(['YDinner at RamiroYou paid88.00'])
  })

  test('the per-head line stays on screen with the keypad up, four people in (DESIGN §10.26)', async ({ page }) => {
    await addScreen(page, ['Maya O.', 'Inés R.', 'Theo B.'])
    await keys(page, '42.5')
    await expect(perHead(page)).toHaveText(/^10\.62 each\. The extra 0\.02 will be added to /)
    await expect(perHead(page)).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Add 42.50')).toBeInViewport({ ratio: 1 })
  })

  test('the caret blinks before the placeholder, then follows the digits (owner, 2026-11-23)', async ({ page }) => {
    await addScreen(page)
    const caret = amount(page).locator('svg')
    const digits = amount(page).locator('span').last()
    await expect(caret).toHaveCSS('animation-name', 'caret-blink')
    expect((await caret.boundingBox())?.x ?? 0).toBeLessThan((await digits.boundingBox())?.x ?? 0)
    await keys(page, '4')
    await expect(amount(page)).toHaveText('€4')
    const typed = amount(page).locator('span', { hasText: '4' }).first()
    expect((await caret.boundingBox())?.x ?? 0).toBeGreaterThan((await typed.boundingBox())?.x ?? 0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(caret).toHaveCSS('animation-name', 'none')
  })

  test('typing a description puts the keypad away; tapping the amount brings it back', async ({ page }) => {
    await addScreen(page)
    await tap(page, page.getByLabel('What was it for?'))
    await expect(keypad(page)).toHaveCount(0)
    await tap(page, amount(page))
    await expect(keypad(page)).toBeVisible()
    await expect(amount(page)).toBeFocused()
  })

  test('Cancel goes back to the group without adding anything', async ({ page }) => {
    await addScreen(page)
    await keys(page, '5')
    await tap(page, button(page, 'Cancel'))
    await expect(button(page, 'Add the first expense')).toBeVisible()
  })

  test('the currency chip opens the currency sheet: the group’s currency suggested, then every currency, and the note (06-add-expense-sheet-currency)', async ({ page }) => {
    await addScreen(page)
    await tap(page, button(page, 'Currency, EUR'))
    const currency = sheet(page, 'Currency')
    await expect(currency).toHaveCSS('translate', 'none')
    await expect(currency.getByRole('button', { name: /^EUR/ })).toHaveAttribute('aria-current', 'true')
    await expect(currency.getByRole('region', { name: 'Suggested' }).locator('li')).toHaveText(['EUREuroThis group’s currency'])
    await expect(currency.getByRole('region', { name: 'All currencies' }).locator('li').first()).toHaveText(/^AED/)
    await expect(currency).toContainText('Paid in another currency? Chit keeps the amount you typed and converts it for everyone at the rate fixed when you add it.')
    await expectScreenAssertions(page)
    await tap(page, currency.getByRole('button', { name: /^EUR/ }))
    await expect(currency).toHaveCount(0)
    await expect(button(page, 'Currency, EUR')).toBeFocused()
  })
})

test.describe('add expense, its sheets (06-add-expense-sheet-*)', () => {
  test('When offers Today and Yesterday, then any day of the past year on a calendar (06-add-expense-sheet-when)', async ({ page }) => {
    await addScreen(page)
    let when = await openSheet(page, 'When', 'When was it?')
    await expect(when.getByRole('button', { name: /^Today/ })).toBeFocused()
    await expect(when.getByRole('button', { name: /^Yesterday/ })).toBeVisible()
    await expect(when.getByText('Or any day in the past year')).toBeVisible()
    const months = when.getByRole('button', { name: /^[A-Z][a-z]+ \d{4}$/ })
    await expect(months).toHaveCount(12)
    await expect(months.last()).toHaveAttribute('aria-pressed', 'true')
    await expect(button(page, 'Use today')).toBeVisible()
    await expectScreenAssertions(page)

    await tap(page, when.getByRole('button', { name: /^Yesterday/ }))
    await expect(when).toHaveCount(0)
    await expect(row(page, 'When')).toHaveText('WhenYesterday')
    await expect(row(page, 'When')).toBeFocused()

    // Escape slides it away and keeps the date.
    when = await openSheet(page, 'When', 'When was it?')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(row(page, 'When')).toBeFocused()

    // The oldest month, its 15th: picked on the grid, then used.
    when = await openSheet(page, 'When', 'When was it?')
    await tap(page, months.first())
    const fifteenth = when.getByRole('button', { name: /^[A-Z][a-z]+day 15 / })
    await tap(page, fifteenth)
    await expect(fifteenth).toHaveAttribute('aria-pressed', 'true')
    const use = when.getByRole('button', { name: /^Use (Mon|Tue|Wed|Thu|Fri|Sat|Sun) 15 [A-Z][a-z]{2}( \d{4})?$/ })
    const words = ((await use.textContent()) ?? '').replace(/^Use /, '')
    await tap(page, use)
    await expect(when).toHaveCount(0)
    await expect(row(page, 'When')).toHaveText(`When${words}`)

    await keys(page, '9')
    await tap(page, button(page, 'Add 9.00'))
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    const written = await page.evaluate(async () => {
      const at = new Date()
      at.setDate(1)
      at.setMonth(at.getMonth() - 11)
      const oldest = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-15`
      return { oldest, dates: (await window.chit?.expenses())?.map((e) => e.date) }
    })
    expect(written.dates).toEqual([written.oldest])
  })

  test('Paid by picks the one person who paid (06-add-expense-sheet-paid-by)', async ({ page }) => {
    await addScreen(page)
    const paid = await openSheet(page, 'Paid by', 'Who paid?')
    await expect(paid.getByRole('button', { name: 'You' })).toHaveAttribute('aria-current', 'true')
    await expectScreenAssertions(page)
    await tap(page, paid.getByRole('button', { name: 'Theo B.' }))
    await expect(paid).toHaveCount(0)
    await expect(row(page, 'Paid by')).toHaveText('Paid byTTheo')
    await keys(page, '36')
    await tap(page, button(page, 'Add 36.00'))
    await expect(button(page, 'Pay Theo 12.00')).toBeVisible()
  })

  test('several people paid: tick them, say what each put in, and the button waits until it adds up (06-add-expense-sheet-several-payers)', async ({ page }) => {
    await addScreen(page)
    await keys(page, '42.5')
    let paid = await openSheet(page, 'Paid by', 'Who paid?')
    await tap(page, paid.getByRole('button', { name: 'Several people paid' }))
    paid = sheet(page, 'Who paid 42.50?')
    await expect(paid.getByText('Tick everyone who paid, then say how much each put in.')).toBeVisible()
    await expect(paid.getByRole('button', { name: 'You', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await tap(page, paid.getByRole('button', { name: 'Theo B.', exact: true }))
    await typeInto(page, paid.getByRole('textbox', { name: 'You' }), '30')
    await expect(button(page, 'Say who paid the other 12.50')).toHaveAttribute('aria-disabled', 'true')
    await expect(paid.getByText('12.50 to go')).toBeVisible()
    await typeInto(page, paid.getByRole('textbox', { name: 'Theo B.' }), '12.5')
    await expect(paid.getByText('Adds up')).toBeVisible()
    await expectScreenAssertions(page)
    await tap(page, button(page, 'Use these two payers'))
    await expect(paid).toHaveCount(0)
    await expect(row(page, 'Paid by')).toHaveText(/You 30\.00, Theo 12\.50$/)

    // Back on the form, a new amount leaves who paid not adding up, and the button says so.
    await tap(page, amount(page))
    await keys(page, '9')
    await expect(button(page, 'Say who paid the other 0.09')).toHaveAttribute('aria-disabled', 'true')
    await tap(page, button(page, 'Delete'))
    await tap(page, button(page, 'Add 42.50'))
    // Recent names everyone who paid, not only the first.
    await expect(section(page, 'Recent')).toHaveText([/^(YYou and Theo|TTheo and you) paid42\.50$/])
  })

  test('Split equally: tap to leave someone out; the total names who pays the extra cent (06-add-expense-split-equally)', async ({ page }) => {
    await addScreen(page)
    await keys(page, '10')
    let split = await openSheet(page, 'Split', 'Split 10.00')
    await expect(split.getByRole('button', { name: 'Equally' })).toHaveAttribute('aria-pressed', 'true')
    await expect(split.getByRole('button', { name: /^Theo B\./ })).toHaveAttribute('aria-pressed', 'true')
    await expect(split.getByText(/^3\.33 each; (You|Maya|Theo) 3\.34$/)).toBeVisible()
    await expectScreenAssertions(page)
    await tap(page, split.getByRole('button', { name: /^Theo B\./ }))
    await expect(split.getByRole('button', { name: /^Theo B\./ })).toHaveText('TTheo B.Left out')
    await expect(split.getByText('2 of 3 sharing')).toBeVisible()
    await expect(split.getByText('5.00 each')).toBeVisible()
    await tap(page, split.getByRole('button', { name: 'Done' }))
    await expect(split).toHaveCount(0)
    await expect(row(page, 'Split')).toHaveText('SplitEqually, 2 of 3')
    await expect(perHead(page)).toHaveText('5.00 each.')

    // Everyone left out: the sheet and the form both say who is missing (06-add-expense-pick-who-shared).
    split = await openSheet(page, 'Split', 'Split 10.00')
    await tap(page, split.getByRole('button', { name: /^You/ }))
    await tap(page, split.getByRole('button', { name: /^Maya O\./ }))
    await expect(split.getByRole('button', { name: 'Pick who shared' })).toHaveAttribute('aria-disabled', 'true')
    await tap(page, split.getByRole('button', { name: /^Theo B\./ }))
    await tap(page, split.getByRole('button', { name: 'Done' }))
    await expect(perHead(page)).toHaveText('10.00, just Theo.')
    await tap(page, button(page, 'Add 10.00'))
    await expect(section(page, 'Owe you')).toHaveText(['TTheo B.Pays you10.00'])
  })

  test('Split by amount: the button holds what is unassigned, and the blanks can take the rest (06-add-expense-exact-left-to-assign)', async ({ page }) => {
    await addScreen(page)
    await keys(page, '42.5')
    const split = await openSheet(page, 'Split', 'Split 42.50')
    await tap(page, split.getByRole('button', { name: 'By amount' }))
    await typeInto(page, split.getByRole('textbox', { name: 'You' }), '12')
    await typeInto(page, split.getByRole('textbox', { name: 'Maya O.' }), '8')
    // The field taking input shows the typing border (§3 States).
    await expect(split.getByRole('textbox', { name: 'Maya O.' }).locator('xpath=..')).toHaveCSS('border-top-color', INK)
    await expect(button(page, 'Assign 22.50 more to finish')).toHaveAttribute('aria-disabled', 'true')
    await expect(split.getByText('20.00 of 42.50 assigned')).toBeVisible()
    await expectScreenAssertions(page)
    await tap(page, split.getByRole('button', { name: 'Put the 22.50 on Theo’s share' }))
    await expect(split.getByRole('textbox', { name: 'Theo B.' })).toHaveValue('22.50')
    await expect(split.getByText('Adds up')).toBeVisible()
    await tap(page, split.getByRole('button', { name: 'Done' }))
    await expect(row(page, 'Split')).toHaveText('SplitBy amount')
    await expect(perHead(page)).toHaveCount(0)
    await tap(page, button(page, 'Add 42.50'))
    await expect(section(page, 'Owe you')).toHaveText(['TTheo B.Pays you22.50', 'MMaya O.Pays you8.00'])
  })

  test('Split by amount: two left blank share the rest', async ({ page }) => {
    await addScreen(page)
    await keys(page, '42.5')
    const split = await openSheet(page, 'Split', 'Split 42.50')
    await tap(page, split.getByRole('button', { name: 'By amount' }))
    await typeInto(page, split.getByRole('textbox', { name: 'You' }), '12.5')
    await tap(page, split.getByRole('button', { name: 'Split the 30.00 between the two left blank' }))
    await expect(split.getByRole('textbox', { name: 'Maya O.' })).toHaveValue('15.00')
    await expect(split.getByRole('textbox', { name: 'Theo B.' })).toHaveValue('15.00')
  })

  test('Split by percentage: the same sheet in percent, Done only at 100% (06-add-expense-percentage)', async ({ page }) => {
    await addScreen(page)
    await keys(page, '42.5')
    const split = await openSheet(page, 'Split', 'Split 42.50')
    await tap(page, split.getByRole('button', { name: 'By percentage' }))
    await typeInto(page, split.getByRole('textbox', { name: 'You' }), '50')
    await typeInto(page, split.getByRole('textbox', { name: 'Maya O.' }), '25')
    await expect(button(page, 'Assign 25% more to finish')).toHaveAttribute('aria-disabled', 'true')
    await expect(split.getByText('75% of 42.50')).toBeVisible()
    await typeInto(page, split.getByRole('textbox', { name: 'Theo B.' }), '25')
    await expect(split.getByText('Adds up')).toBeVisible()
    await expect(split.locator('li', { hasText: 'Theo B.' })).toContainText(/10\.6[23]/)
    await expectScreenAssertions(page)
    await tap(page, split.getByRole('button', { name: 'Done' }))
    await expect(row(page, 'Split')).toHaveText('SplitBy percentage')
    await tap(page, button(page, 'Add 42.50'))
    await expect(section(page, 'Owe you')).toHaveCount(2)
    for (const name of ['Maya O.', 'Theo B.']) await expect(section(page, 'Owe you').filter({ hasText: name })).toHaveText(/Pays you10\.6[23]$/)
  })

  test('Cancel on a sheet keeps what the form had', async ({ page }) => {
    await addScreen(page)
    await keys(page, '30')
    const split = await openSheet(page, 'Split', 'Split 30.00')
    await tap(page, split.getByRole('button', { name: /^Theo B\./ }))
    await tap(page, split.getByRole('button', { name: 'Cancel' }))
    await expect(split).toHaveCount(0)
    await expect(row(page, 'Split')).toHaveText('SplitEqually, all three')
  })
})

test.describe('add expense: motion and the list rule (owner, 2026-11-25)', () => {
  // Records whether the keypad was ever seen sliding out while `act` runs.
  const slidOut = async (page: Page, act: () => Promise<void>) => {
    await page.evaluate(() => {
      const w = window as unknown as { __slid: boolean }
      w.__slid = false
      new MutationObserver(() => {
        if (document.querySelector('[data-keypad][data-closing]')) w.__slid = true
      }).observe(document.body, { subtree: true, attributes: true, childList: true })
    })
    await act()
    return page.evaluate(() => (window as unknown as { __slid: boolean }).__slid)
  }

  test('the keypad slides out when the description takes focus and back in when it leaves; a sheet moves it not at all', async ({ page }) => {
    await addScreen(page)
    expect(await slidOut(page, async () => {
      await tap(page, page.getByLabel('What was it for?'))
      await expect(keypad(page)).toHaveCount(0)
    })).toBe(true)
    await tap(page, amount(page))
    // Back in on the sheet curve: it starts below and settles at rest.
    await expect(keypad(page)).toHaveCSS('translate', 'none')
    expect(await slidOut(page, async () => {
      const when = await openSheet(page, 'When', 'When was it?')
      await tap(page, when.getByRole('button', { name: 'Cancel' }))
      await expect(when).toHaveCount(0)
    })).toBe(false)
    await expect(keypad(page)).toHaveCount(1)
  })

  test('by keyboard, Tab out of the description brings the keypad back, so every key is reached with its ring (assertion 12)', async ({ page }) => {
    await addScreen(page)
    await page.getByLabel('What was it for?').focus()
    await expect(keypad(page)).toHaveCount(0)
    await tabToNext(page)
    await expect(keypad(page)).toHaveCSS('translate', 'none')
    const stops = ['When']
    while (stops.at(-1) !== 'Delete' && stops.length < 20) stops.push(...(await expectFocusRings(page, 1)))
    expect(stops).toEqual(expect.arrayContaining(['1', '0', 'Decimal point', 'Delete']))
    // By touch, leaving the description does not bring it back: only the amount does.
    await tap(page, page.getByLabel('What was it for?'))
    await expect(keypad(page)).toHaveCount(0)
    await tap(page, page.locator('main li button', { hasText: /^When/ }))
    await expect(page.getByRole('dialog', { name: 'When was it?' })).toBeVisible()
    await expect(keypad(page)).toHaveCount(0)
  })

  test('under reduced motion the keypad shows and hides at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await addScreen(page)
    expect(await slidOut(page, async () => {
      await tap(page, page.getByLabel('What was it for?'))
      await expect(keypad(page)).toHaveCount(0)
    })).toBe(false)
    await tap(page, amount(page))
    await expect(keypad(page)).toHaveCSS('transition-duration', '0s')
  })

  test('a digit tapped the moment a sheet closes lands in the amount', async ({ page }) => {
    await addScreen(page)
    await keys(page, '4')
    const when = await openSheet(page, 'When', 'When was it?')
    await tap(page, when.getByRole('button', { name: /^Yesterday/ }))
    // The moment the sheet is gone (a tap during its slide lands on the sheet), with no wait for focus.
    await expect(when).toHaveCount(0)
    await keys(page, '2')
    await expect(amount(page)).toHaveText('€42')
    const paid = await openSheet(page, 'Paid by', 'Who paid?')
    await tap(page, paid.getByRole('button', { name: 'Theo B.' }))
    await expect(paid).toHaveCount(0)
    await tap(page, amount(page))
    await keys(page, '9')
    await expect(amount(page)).toHaveText('€429')
  })

  test('a highlighted row’s fill never touches a hairline, and no hairline is hidden (DESIGN §3 Lists)', async ({ page }) => {
    await addScreen(page)
    const paid = await openSheet(page, 'Paid by', 'Who paid?')
    const rows = paid.locator('li')
    const count = await rows.count()
    for (let i = 0; i < count; i++) {
      const li = rows.nth(i)
      const fill = li.getByRole('button')
      const [lb, fb] = [await li.boundingBox(), await fill.boundingBox()]
      if (lb === null || fb === null) throw new Error('no box')
      // Clear of the line above (the previous row's) and below.
      expect(fb.y - lb.y, `row ${i} top`).toBeGreaterThanOrEqual(4)
      expect(lb.y + lb.height - (fb.y + fb.height), `row ${i} bottom`).toBeGreaterThanOrEqual(4)
      await expect(li).toHaveCSS('border-bottom-width', i === count - 1 ? '0px' : '1px')
    }
    // The selected row keeps both of its neighbours' lines.
    await expect(paid.getByRole('button', { name: 'You' })).toHaveAttribute('aria-current', 'true')
  })

  test('the calendar rings today with the ink border', async ({ page }) => {
    await addScreen(page)
    const when = await openSheet(page, 'When', 'When was it?')
    const today = when.locator('[aria-current="date"]')
    await expect(today).toHaveCount(1)
    // Colour, not width: browsers snap 1.5px borders to device pixels.
    await expect(today).toHaveCSS('border-top-color', INK)
    await expect(today).toHaveCSS('border-top-style', 'solid')
    // Picking another day keeps today's ring and fills the picked day.
    const others = when.getByRole('button', { name: /^[A-Z][a-z]+day \d+ / })
    if ((await others.count()) > 1) {
      await tap(page, others.first())
      await expect(today).toHaveCSS('border-top-color', INK)
    }
  })
})

test('add expense: every digit-only element is set in Roboto Flex, typing and after saving (assertion 25)', async ({ page }) => {
  await addScreen(page)
  await keys(page, '42.5')
  await expect(perHead(page)).toBeVisible()
  await expectFiguresFace(page)
  await tap(page, button(page, 'Add 42.50'))
  await expect(section(page, 'Recent')).toHaveText(['YYou paid42.50'])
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
    await expect(amount(page)).toHaveText(/^¥0$/)
    await expect(button(page, 'Decimal point')).toHaveCount(0)
  })

  // Opens the currency sheet on a fresh create-group form, settled in place.
  const openCurrencies = async (page: Page) => {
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
    // Watches the dialog while the act runs: it slides away by a tap, or springs away when let go.
    await page.evaluate(() => {
      const w = window as unknown as { __closing: boolean }
      w.__closing = false
      const dialog = document.querySelector('dialog')
      if (dialog === null) throw new Error('no sheet')
      new MutationObserver(() => {
        if (dialog.hasAttribute('data-closing')) w.__closing = true
      }).observe(dialog, { attributes: true })
      const watch = () => {
        if (dialog.getAnimations().some((a) => !(a instanceof CSSTransition))) w.__closing = true
        if (dialog.isConnected) requestAnimationFrame(watch)
      }
      requestAnimationFrame(watch)
    })
    await act()
    await expect(sheet(page, 'Group currency')).toHaveCount(0)
    return page.evaluate(() => (window as unknown as { __closing: boolean }).__closing)
  }

  test.describe('dragged down by a finger', () => {
    test.skip(({ browserName }) => browserName === 'webkit', 'Playwright has no touch-move input for WebKit, only taps')

    test('past a third of its height, it slides away and the currency stays', async ({ page }) => {
      await openCurrencies(page)
      const height = (await handle(page).locator('xpath=ancestor::dialog').boundingBox())?.height ?? 0
      expect(await closesAnimated(page, () => touchDrag(page, handle(page), height * 0.5, { steps: 30, ms: 1500 }))).toBe(true)
      await expect(button(page, 'Currency, EUR')).toBeFocused()
    })

    test('short of a third, slowly, it springs back and stays open', async ({ page }) => {
      const currencies = await openCurrencies(page)
      await touchDrag(page, handle(page), 80, { steps: 20, ms: 800 })
      await expect(currencies).toBeVisible()
      await expect(currencies).not.toHaveAttribute('data-dragging')
      await expect(currencies).toHaveCSS('translate', 'none')
      // Still usable after springing back.
      await tap(page, currencies.getByRole('button', { name: /^EUR/ }))
      await expect(currencies).toHaveCount(0)
    })

    test('a quick downward flick closes it, however short', async ({ page }) => {
      await openCurrencies(page)
      expect(await closesAnimated(page, () => touchDrag(page, handle(page), 60, { steps: 3, ms: 45 }))).toBe(true)
    })

    test('a tap on the handle is not a drag: Cancel still works', async ({ page }) => {
      await openCurrencies(page)
      await tap(page, sheet(page, 'Group currency').getByRole('button', { name: 'Cancel' }))
      await expect(sheet(page, 'Group currency')).toHaveCount(0)
    })
  })

  test('Escape and a tap on the backdrop close it with the slide; reduced motion closes it at once', async ({ page }) => {
    await openCurrencies(page)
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

  test('the search stays at the top, the current currency comes first under it, and the list opens at the top', async ({ page }) => {
    const currencies = await openCurrencies(page)
    await expect(currencies.locator('li').first()).toHaveText(/^EUR/)
    const scroller = currencies.locator('ul').locator('xpath=..')
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0)
    const search = currencies.getByRole('searchbox', { name: 'Group currency' })
    const before = await search.boundingBox()
    await scroller.evaluate((el) => el.scrollBy(0, 600))
    expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    expect((await search.boundingBox())?.y).toBe(before?.y)
    await expect(search).toBeInViewport()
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
