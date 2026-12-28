// The split and several-payers fields type on the app's keypad, inside the sheet (DESIGN §3,
// SHEET FIELD): pinned at the foot while a field takes input, under the running total and Done,
// which stay in view; the phone's keyboard never opens; a hardware keyboard still types.
import { expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { motionDuring, offReduced } from './motion.ts'
import { ready, seed } from './seed.ts'
import { boxOf, expectStill, hold, tap, tapNow } from './touch.ts'

const sheet = (page: Page) => page.getByRole('dialog')
const pad = (page: Page) => sheet(page).locator('[data-keypad]')
const key = (page: Page, name: string) => pad(page).getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => sheet(page).getByRole('textbox', { name, exact: true })

const PEOPLE = ['Maya O.', 'Inés R.', 'Theo B.', 'Kofi A.', 'Lena M.', 'Sam P.', 'Noor H.', 'Ravi K.', 'Ada E.', 'Tomás V.']

async function openSplit(page: Page, mode: 'By amount' | 'By percentage', others = PEOPLE.slice(0, 3), typedAmount = '42'): Promise<void> {
  await seed(page, { name: 'Lisbon, March', you: 'Aleks R.', others, spends: [] })
  await page.getByRole('button', { name: /^Add/ }).first().click()
  const form = page.locator('[data-keypad]')
  await expect(form).toHaveCSS('translate', 'none')
  for (const name of typedAmount) await tap(page, form.getByRole('button', { name: name === '.' ? 'Decimal point' : name, exact: true }))
  await tap(page, page.locator('main li button', { hasText: /^Split/ }))
  await expect(sheet(page)).toHaveCSS('translate', 'none')
  await tap(page, sheet(page).getByRole('button', { name: mode }))
}

// Wholly on screen above the keypad; a row, also inside the list that scrolls.
const inView = async (page: Page, target: Locator, row = false) => {
  const box = await boxOf(target)
  const keys = await boxOf(pad(page))
  const list = row ? await boxOf(sheet(page).locator('[data-sheet-body]')) : { y: 0, height: Number.POSITIVE_INFINITY }
  const bottom = Math.min(keys.y, page.viewportSize()?.height ?? 0, list.y + list.height)
  return box.y >= Math.max(0, list.y) - 0.5 && box.y + box.height <= bottom + 0.5
}

test.describe('the keypad in a sheet (DESIGN §3, SHEET FIELD)', () => {
  test('a field takes input on the keypad, never the phone’s keyboard; the keypad goes with it', async ({ page }) => {
    await openSplit(page, 'By amount')
    await expect(pad(page)).toHaveCount(0)
    await expect(field(page, 'You')).toHaveAttribute('inputmode', 'none')
    await tap(page, field(page, 'You'))
    await expect(pad(page)).toHaveCSS('translate', 'none')
    for (const name of ['1', '2', 'Decimal point', '5']) await tap(page, key(page, name))
    await expect(field(page, 'You')).toHaveValue('12.5')
    await expect(field(page, 'You')).toBeFocused()
    await tap(page, key(page, 'Delete'))
    await expect(field(page, 'You')).toHaveValue('12.')
    await expect(sheet(page).getByText('12.00 of 42.00 assigned')).toBeVisible()
    // Another field: the keypad stays and types there.
    await tap(page, field(page, 'Maya O.'))
    await tap(page, key(page, '8'))
    await expect(field(page, 'Maya O.')).toHaveValue('8')
    await expect(field(page, 'You')).toHaveValue('12.')
    // Nothing taking input: it goes.
    await tap(page, sheet(page).locator('h2'))
    await expect(pad(page)).toHaveCount(0)
  })

  // Some phones take focus from the field when a key is touched, whatever the key's pointerdown
  // does (owner's phone, 2026-12-18): the keypad stays, and the key types.
  test('a key still types, and the keypad stays, when touching it takes focus from the field', async ({ page }) => {
    await openSplit(page, 'By amount')
    await tap(page, field(page, 'You'))
    await expect(pad(page)).toHaveCSS('translate', 'none')
    await page.evaluate(() => {
      document.addEventListener('pointerup', () => (document.activeElement as HTMLElement | null)?.blur(), true)
    })
    for (const name of ['4', '2', 'Decimal point', '5']) await tap(page, key(page, name))
    await expect(field(page, 'You')).toHaveValue('42.5')
    await expect(pad(page)).toHaveCSS('translate', 'none')
    await expect(pad(page)).not.toHaveAttribute('data-closing')
    // The field has its focus back, so leaving it still puts the keypad away.
    await expect(field(page, 'You')).toBeFocused()
    await tap(page, sheet(page).locator('h2'))
    await expect(pad(page)).toHaveCount(0)
  })

  // The phone's caret drifts out of a field in a list that scrolls (owner's phone): the app's caret
  // instead, as the amount's (DESIGN §3, Amount caret), always at the end.
  test('the field shows the app’s caret, before the hint when empty and after the digits once typed', async ({ page }) => {
    await openSplit(page, 'By amount')
    const you = field(page, 'You')
    await tap(page, you)
    await expect(you).toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)')
    const row = you.locator('xpath=ancestor::li')
    const caret = row.locator('[data-caret]')
    await expect(caret).toHaveCount(1)
    const order = () => caret.evaluate((el) => [...(el.parentElement?.children ?? [])].map((c) => (c === el ? '|' : c.textContent)).join(''))
    expect(await order()).toBe('|10.50')
    await tap(page, key(page, '1'))
    await tap(page, key(page, '2'))
    expect(await order()).toBe('12|')
    // Its height is the figure's line.
    const [h, line] = await caret.evaluate((el) => [el.getBoundingClientRect().height, Number.parseFloat(getComputedStyle(el).lineHeight) || el.getBoundingClientRect().height])
    expect(h).toBeGreaterThan(14)
    expect(h).toBeLessThan(30)
    expect(line).toBeGreaterThan(0)
    // A tap at the field's start: its caret goes back to the end, and a key deletes there.
    const box = await boxOf(you)
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
    if (touch) await page.touchscreen.tap(box.x + 4, box.y + box.height / 2)
    else await page.mouse.click(box.x + 4, box.y + box.height / 2)
    await expect.poll(() => you.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(2)
    await tap(page, key(page, 'Delete'))
    await expect(you).toHaveValue('1')
    // Left, the field shows its own text again, and no caret.
    await tap(page, sheet(page).locator('h2'))
    await expect(caret).toHaveCount(0)
    await expect(you).toHaveCSS('color', await sheet(page).locator('h2').evaluate((el) => getComputedStyle(el).color))
  })

  test('a key held for a while before the lift still types, and the keypad stays', async ({ page }) => {
    await openSplit(page, 'By amount')
    await tap(page, field(page, 'You'))
    await expect(pad(page)).toHaveCSS('translate', 'none')
    await page.evaluate(() => {
      document.addEventListener('pointerup', () => (document.activeElement as HTMLElement | null)?.blur(), true)
    })
    const finger = await hold(page, key(page, '7'))
    await page.waitForTimeout(1500)
    await finger.lift()
    await expect(field(page, 'You')).toHaveValue('7')
    await expect(pad(page)).not.toHaveAttribute('data-closing')
    await expect(pad(page)).toHaveCSS('translate', 'none')
  })

  test('moving between fields keeps the keypad up, with no closing frame, and the footer still', async ({ page }) => {
    await openSplit(page, 'By amount')
    await tap(page, field(page, 'You'))
    await expect(pad(page)).toHaveCSS('translate', 'none')
    await pad(page).evaluate((el) => {
      const w = window as unknown as { closed: boolean }
      w.closed = false
      new MutationObserver(() => {
        if (el.hasAttribute('data-closing') || !el.isConnected) w.closed = true
      }).observe(el, { attributes: true })
    })
    // Nor does the footer move.
    await expectStill(page, footButton(page), async () => {
      await tap(page, field(page, 'Maya O.'))
      await tap(page, field(page, 'Theo B.'))
    })
    await expect(field(page, 'Theo B.')).toBeFocused()
    expect(await page.evaluate(() => (window as unknown as { closed: boolean }).closed)).toBe(false)
  })

  test('percentages type two decimals', async ({ page }) => {
    await openSplit(page, 'By percentage')
    await tap(page, field(page, 'You'))
    for (const name of ['3', '3', 'Decimal point', '3', '3', '3']) await tap(page, key(page, name))
    await expect(field(page, 'You')).toHaveValue('33.33')
  })

  test('ten fast keys all register', async ({ page }) => {
    await openSplit(page, 'By amount')
    await tap(page, field(page, 'You'))
    await expect(pad(page)).toHaveCSS('translate', 'none')
    for (const name of ['1', '2', '3', '4', '5', '6', 'Decimal point', '7', '8', '9']) await tapNow(page, key(page, name))
    await expect(field(page, 'You')).toHaveValue('123456.78')
  })

  test('a hardware keyboard still types into the field', async ({ page }) => {
    await openSplit(page, 'By amount')
    await tap(page, field(page, 'You'))
    await page.keyboard.type('7.25')
    await expect(field(page, 'You')).toHaveValue('7.25')
    await expect(pad(page)).toBeVisible()
  })

  test('at phone size with a long list, Done, the running total and the row typed stay in view', async ({ page }) => {
    await openSplit(page, 'By amount', PEOPLE)
    const last = field(page, 'Tomás V.')
    await last.scrollIntoViewIfNeeded()
    await tap(page, last)
    await expect(pad(page)).toHaveCSS('translate', 'none')
    await expect.poll(() => inView(page, last, true)).toBe(true)
    await tap(page, key(page, '3'))
    await expect(last).toHaveValue('3')
    expect(await inView(page, sheet(page).getByText('3.00 of 42.00 assigned'))).toBe(true)
    expect(await inView(page, sheet(page).getByRole('button', { name: 'Assign 39.00 more to finish' }))).toBe(true)
    // The first row is typed in view too, scrolled back.
    await field(page, 'You').scrollIntoViewIfNeeded()
    await tap(page, field(page, 'You'))
    await expect.poll(() => inView(page, field(page, 'You'), true)).toBe(true)
  })

  test('in a currency with no minor unit, amounts have no decimal key; percentages keep theirs', async ({ page }) => {
    await ready(page)
    await page.evaluate(async () => {
      await window.chit?.create('Tokyo', 'JPY', 'Aleks R.')
      await window.chit?.member('Maya O.')
    })
    await expect(page.locator('h1')).toHaveText('Tokyo')
    await page.getByRole('button', { name: /^Add/ }).first().click()
    const form = page.locator('[data-keypad]')
    await expect(form).toHaveCSS('translate', 'none')
    for (const name of ['9', '0']) await tap(page, form.getByRole('button', { name, exact: true }))
    await tap(page, page.locator('main li button', { hasText: /^Split/ }))
    await expect(sheet(page)).toHaveCSS('translate', 'none')
    await tap(page, sheet(page).getByRole('button', { name: 'By amount' }))
    await tap(page, field(page, 'You'))
    await expect(key(page, '0')).toBeVisible()
    await expect(key(page, 'Decimal point')).toHaveCount(0)
    await tap(page, sheet(page).getByRole('button', { name: 'By percentage' }))
    await tap(page, field(page, 'You'))
    await expect(key(page, 'Decimal point')).toBeVisible()
  })

  test('several payers type their amounts on the keypad', async ({ page }) => {
    await seed(page, { name: 'Lisbon, March', you: 'Aleks R.', others: ['Theo B.'], spends: [] })
    await page.getByRole('button', { name: /^Add/ }).first().click()
    const form = page.locator('[data-keypad]')
    await expect(form).toHaveCSS('translate', 'none')
    for (const name of ['1', '0']) await tap(page, form.getByRole('button', { name, exact: true }))
    await tap(page, page.locator('main li button', { hasText: /^Paid by/ }))
    await expect(sheet(page)).toHaveCSS('translate', 'none')
    await tap(page, sheet(page).getByRole('button', { name: 'Several people paid' }))
    await tap(page, sheet(page).getByRole('button', { name: 'Theo B.', exact: true }))
    await tap(page, field(page, 'You'))
    await tap(page, key(page, '6'))
    await tap(page, field(page, 'Theo B.'))
    await tap(page, key(page, '4'))
    await expect(sheet(page).getByText('Adds up')).toBeVisible()
    await tap(page, sheet(page).getByRole('button', { name: 'Use these two payers' }))
    await expect(sheet(page)).toHaveCount(0)
  })

  test('a key tapped as the keypad comes up types, and Done takes the tap that puts it away', async ({ page }) => {
    await openSplit(page, 'By amount')
    const tray = page.locator('dialog')
    await tap(page, field(page, 'You'))
    // Mid-entry: the top row is on screen, the tray still rising.
    const bottom = await boxOf(tray)
    await expect.poll(async () => (await boxOf(key(page, '4'))).y + 60 < bottom.y + bottom.height).toBe(true)
    expect(await pad(page).evaluate((el) => el.getAnimations().length)).toBeGreaterThan(0)
    await tapNow(page, key(page, '4'))
    await tapNow(page, key(page, '2'))
    await expect(field(page, 'You')).toHaveValue('42')
    await expect(sheet(page).getByText('Adds up')).toBeVisible()
    await tapNow(page, sheet(page).getByRole('button', { name: 'Done', exact: true }))
    await expect(sheet(page)).toHaveCount(0)
  })

  test('as the keypad goes, the running total and Done ride down with it, and a tap where Done was reaches no row', async ({ page }) => {
    await typedTwo(page)
    const was = await boxOf(footButton(page))
    await page.evaluate(() => document.documentElement.style.setProperty('--duration-sheet-close', '2000ms'))
    // Every frame while the keypad is there: Done's foot and the keypad's top.
    await page.evaluate(() => {
      const w = window as unknown as { rides: { done: number; pad: number }[] }
      w.rides = []
      const start = performance.now()
      const tick = () => {
        const done = [...document.querySelectorAll('dialog button')].find((b) => /^(Done|Assign)/.test(b.textContent ?? ''))
        const pad = document.querySelector('dialog [data-keypad]')
        if (done && pad) w.rides.push({ done: done.getBoundingClientRect().bottom, pad: pad.getBoundingClientRect().top })
        if (performance.now() - start < 3000) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await tap(page, fillButton(page))

    // Mid-slide, where Done was: over a row's field, which ignores the tap.
    await page.waitForTimeout(1400)
    await at(page, { x: was.x + was.width - 30, y: was.y + was.height / 2 })
    await expect(sheet(page).getByRole('textbox').and(page.locator(':focus'))).toHaveCount(0)
    await expect(sheet(page)).toBeVisible()
    await expect(sheet(page).locator('[data-keypad]:not([data-closing])')).toHaveCount(0)

    await expect(pad(page)).toHaveCount(0, { timeout: 5000 })
    const rides = await page.evaluate(() => (window as unknown as { rides: { done: number; pad: number }[] }).rides)
    const gaps = rides.map((r) => r.pad - r.done)
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1)
    expect(new Set(rides.map((r) => Math.round(r.done))).size).toBeGreaterThanOrEqual(5)

    // After it, Done works.
    await page.waitForTimeout(2200)
    await tap(page, footButton(page))
    await expect(sheet(page)).toHaveCount(0)
    await expect(page.locator('main li button', { hasText: /^Split/ })).toHaveText(/By amount/)
  })
  test('as the keypad goes from a list scrolled to its last row, the rows on screen stay where they are', async ({ page }) => {
    await openSplit(page, 'By amount', PEOPLE)
    await tap(page, field(page, 'Tomás V.'))
    await tap(page, key(page, '5'))
    await expect(pad(page)).toHaveCSS('translate', 'none')
    expect(await sheet(page).locator('[data-sheet-body]').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    // Every frame within half a pixel: WebKit snaps the list to a device pixel anew as it grows.
    const row = field(page, 'Tomás V.')
    const before = (await boxOf(row)).y
    await row.evaluate((el) => {
      const w = window as unknown as { ys: number[] }
      w.ys = []
      const start = performance.now()
      const tick = () => {
        w.ys.push(el.getBoundingClientRect().y)
        if (performance.now() - start < 1000) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await tap(page, sheet(page).locator('h2'))
    await expect(pad(page)).toHaveCount(0)
    await page.waitForTimeout(1000)
    const ys = await page.evaluate(() => (window as unknown as { ys: number[] }).ys)
    expect(Math.max(...ys.map((y) => Math.abs(y - before)))).toBeLessThanOrEqual(0.5)
  })

  test('as the keypad goes from a short list scrolled partway, its rows stay where they are, with room after them', async ({ page }) => {
    await openSplit(page, 'By amount', PEOPLE.slice(0, 2))
    await tap(page, field(page, 'You'))
    await expect(pad(page)).toHaveCSS('translate', 'none')
    const list = sheet(page).locator('[data-sheet-body]')
    // A person scrolled it a little; once the keypad goes, the list is taller than its rows.
    const scrolled = await list.evaluate((el) => {
      el.scrollTop = Math.min(12, el.scrollHeight - el.clientHeight)
      return el.scrollTop
    })
    expect(scrolled).toBeGreaterThan(0)
    const row = field(page, 'You')
    const before = (await boxOf(row)).y
    await row.evaluate((el) => {
      const w = window as unknown as { ys: number[] }
      w.ys = []
      const start = performance.now()
      const tick = () => {
        w.ys.push(el.getBoundingClientRect().y)
        if (performance.now() - start < 1000) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await tap(page, sheet(page).locator('h2'))
    await expect(pad(page)).toHaveCount(0)
    await page.waitForTimeout(1000)
    const ys = await page.evaluate(() => (window as unknown as { ys: number[] }).ys)
    expect(Math.max(...ys.map((y) => Math.abs(y - before)))).toBeLessThanOrEqual(0.5)
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThanOrEqual(scrolled - 0.5)
  })
})

// You and Maya typed on the keypad, which is up; the rest left blank, 22.00 to go. Long enough
// that rows fill the room the footer leaves.
async function typedTwo(page: Page): Promise<void> {
  await openSplit(page, 'By amount', PEOPLE.slice(0, 6))
  await tap(page, field(page, 'You'))
  for (const name of ['1', '2']) await tap(page, key(page, name))
  await tap(page, field(page, 'Maya O.'))
  await tap(page, key(page, '8'))
  await expect(pad(page)).toHaveCSS('translate', 'none')
}

const fillButton = (page: Page) => sheet(page).getByRole('button', { name: /^Split the 22\.00 between/ })
const footButton = (page: Page) => sheet(page).getByRole('button', { name: /^(Done|Assign)/ })

// A tap at a point, on whatever is there.
async function at(page: Page, { x, y }: { x: number; y: number }): Promise<void> {
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
}

test.describe('the keypad in a sheet under reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('it comes and goes at once', async ({ page }) => {
    await openSplit(page, 'By amount')
    const coming = await motionDuring(page, () => tap(page, field(page, 'You')))
    expect(offReduced(coming)).toEqual([])
    await expect(pad(page)).toHaveCSS('translate', 'none')
    await tap(page, key(page, '5'))
    await expect(field(page, 'You')).toHaveValue('5')
    await tap(page, sheet(page).locator('h2'))
    await expect(pad(page)).toHaveCount(0)
  })

  test('as the keypad goes, the running total and Done are at the foot at once, and a tap where Done was is refused for a moment', async ({ page }) => {
    await typedTwo(page)
    const was = await boxOf(footButton(page))
    const point = { x: was.x + was.width - 30, y: was.y + was.height / 2 }
    // The guard is 100 ms: the tap goes from the page, one frame after the click that ends typing.
    await page.evaluate((point) => {
      const w = window as unknown as { refused?: boolean; under?: string }
      document.addEventListener(
        'click',
        (event) => {
          if (!(event.target instanceof Element) || !event.target.closest('button')?.textContent?.startsWith('Split the')) return
          requestAnimationFrame(() => {
            const under = document.elementFromPoint(point.x, point.y)
            w.under = under?.closest('li') ? 'row' : (under?.tagName ?? 'nothing')
            const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: point.x, clientY: point.y })
            under?.dispatchEvent(down)
            w.refused = down.defaultPrevented
          })
        },
        { capture: true },
      )
    }, point)
    await tap(page, fillButton(page))
    await expect.poll(() => page.evaluate(() => (window as unknown as { refused?: boolean }).refused)).toBeDefined()
    expect(await page.evaluate(() => (window as unknown as { under?: string }).under)).toBe('row')
    expect(await page.evaluate(() => (window as unknown as { refused?: boolean }).refused)).toBe(true)
    expect((await boxOf(footButton(page))).y).toBeGreaterThan(was.y + 100)

    await page.waitForTimeout(200)
    await tap(page, footButton(page))
    await expect(sheet(page)).toHaveCount(0)
  })

  test('the caret is steady', async ({ page }) => {
    await openSplit(page, 'By amount')
    await tap(page, field(page, 'You'))
    await expect(sheet(page).locator('[data-caret]')).toHaveCSS('animation-name', 'none')
  })
})

// DESIGN §10.47: an empty field suggests what "Split the X between the N left blank" would put there.
test.describe('what an empty split field suggests', () => {
  const hints = (page: Page) => sheet(page).getByRole('textbox').evaluateAll((fields) => fields.map((f) => (f as HTMLInputElement).placeholder))
  const values = (page: Page) => sheet(page).getByRole('textbox').evaluateAll((fields) => fields.map((f) => (f as HTMLInputElement).value))

  test('by amount: the blanks suggest the core’s split of what is left, cents included, as the button fills it', async ({ page }) => {
    await openSplit(page, 'By amount', PEOPLE.slice(0, 2), '10')
    const shown = await hints(page)
    expect([...shown].sort()).toEqual(['3.33', '3.33', '3.34'])
    expect(await values(page)).toEqual(['', '', ''])
    await tap(page, sheet(page).getByRole('button', { name: 'Split the 10.00 between the three left blank' }))
    expect(await values(page)).toEqual(shown)
  })

  test('typing one moves the others’ suggestions; a typed field suggests nothing', async ({ page }) => {
    await openSplit(page, 'By amount')
    expect(await hints(page)).toEqual(['10.50', '10.50', '10.50', '10.50'])
    await tap(page, field(page, 'You'))
    // Taking input, the suggestion shows after the caret.
    await expect(field(page, 'You').locator('xpath=following-sibling::span[@aria-hidden="true"]')).toHaveText('10.50')
    await tap(page, key(page, '1'))
    await tap(page, key(page, '2'))
    expect((await hints(page)).slice(1)).toEqual(['10.00', '10.00', '10.00'])
    await tap(page, field(page, 'Maya O.'))
    for (const name of ['3', '0']) await tap(page, key(page, name))
    // Nothing left: the rest go back to 0.00.
    expect((await hints(page)).slice(2)).toEqual(['0.00', '0.00'])
  })

  test('a suggestion is never a value: Done waits until the typed amounts add up', async ({ page }) => {
    await openSplit(page, 'By amount')
    const done = sheet(page).getByRole('button', { name: 'Assign 42.00 more to finish' })
    await expect(done).toHaveAttribute('aria-disabled', 'true')
    await tap(page, done)
    await expect(sheet(page)).toBeVisible()
    expect(await values(page)).toEqual(['', '', '', ''])
    await expect(sheet(page).getByText('0.00 of 42.00 assigned')).toBeVisible()
  })

  test('by percentage: the blanks suggest their share of what is left of 100%', async ({ page }) => {
    await openSplit(page, 'By percentage', PEOPLE.slice(0, 2))
    expect([...(await hints(page))].sort()).toEqual(['33.33', '33.33', '33.34'])
    await tap(page, field(page, 'You'))
    for (const name of ['5', '0']) await tap(page, key(page, name))
    expect((await hints(page)).slice(1)).toEqual(['25', '25'])
    await expect(sheet(page).getByRole('button', { name: 'Assign 50% more to finish' })).toHaveAttribute('aria-disabled', 'true')
  })

  test('with no amount on the form, the fields keep 0.00', async ({ page }) => {
    await openSplit(page, 'By amount', PEOPLE.slice(0, 2), '')
    expect(await hints(page)).toEqual(['0.00', '0.00', '0.00'])
  })
})

