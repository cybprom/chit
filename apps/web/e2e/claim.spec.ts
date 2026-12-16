// A claim on both phones (09-settle-1 … -3, 09-never-arrived-*), against DESIGN §5.
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { darkCards, expectKeyboardReachesAll, expectScreenAssertions, moveElements, movePixels } from './assertions.ts'
import { SQUARE_FOR_ME, seed, twoPhones } from './seed.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const card = (page: Page, name: string | RegExp) => page.getByRole('region', { name })
const hero = (page: Page) => page.locator('main section').first()

// A person reloads long after a tap; a test reloads at once. Wait until a meta key that
// starts with `prefix` holds a non-empty list, i.e. the write has reached IndexedDB.
const stored = (page: Page, prefix: string) =>
  expect
    .poll(() =>
      page.evaluate(
        (prefix) =>
          new Promise<boolean>((resolve) => {
            const open = indexedDB.open('chit')
            open.onsuccess = () => {
              const all = open.result.transaction('meta').objectStore('meta').getAllKeys()
              all.onsuccess = () => {
                const keys = all.result.map(String).filter((k) => k.startsWith(prefix))
                if (keys.length === 0) return resolve(false)
                const get = open.result.transaction('meta').objectStore('meta').get(keys[0] ?? '')
                get.onsuccess = () => resolve(typeof get.result === 'string' && get.result !== '[]')
              }
            }
          }),
        prefix,
      ),
    )
    .toBe(true)

// Theo owes Aleks 18.00, and Theo says he sent it from the plan.
async function claimed(browser: import('@playwright/test').Browser) {
  const phones = await twoPhones(browser)
  const { a, t } = phones
  await a.evaluate(() => window.tally?.spend({ amountMinor: 3600, paidBy: 'Aleks R.', description: 'Taxi to Alfama' }))
  await button(t, 'Pay Aleks 18.00').click({ timeout: 45_000 })
  await expect(t.locator('h1')).toHaveText('Settle up')
  await button(t, 'I’ve sent Aleks 18.00').click()
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  return phones
}

test('a confirmed payment is in Recent with no screen of its own; in History the join it had seen sits below its line', async ({ browser }) => {
  test.setTimeout(120_000)
  const { a, close } = await claimed(browser)
  await button(a, 'Yes, it arrived').click({ timeout: 45_000 })
  const recent = a.locator('section', { has: a.getByRole('heading', { name: 'Recent' }) }).locator('li')
  await expect(recent.first()).toHaveText(/^TTheo paid you18\.00$/, { timeout: 15_000 })
  await expect(recent.first().getByRole('link')).toHaveCount(0)
  await a.getByRole('link', { name: 'See all' }).click()
  await expect(a.locator('h1')).toHaveText('History')
  const order = await a.locator('[data-joined], section[aria-label="You and Theo settled"]').evaluateAll((els) => els.map((el) => (el.hasAttribute('data-joined') ? 'join' : 'line')))
  expect(order).toEqual(['line', 'join'])
  await expect(a.locator('main')).toContainText('Theo sent you 18.00 and you said it arrived')
  await close()
})

test('one record: a quiet card on the payer’s phone, the washed question on the payee’s; confirming settles both (01–05, §10.36)', async ({ browser }) => {
  test.setTimeout(120_000)
  const { a, t, close } = await claimed(browser)

  await expect(card(t, '18.00 on its way to Aleks')).toContainText('You said you sent it. It counts as paid once Aleks says it arrived. Nothing else to do.')
  await expect(hero(t)).toContainText('All of it is on its way to Aleks')
  // Nothing left for Theo to do: no terracotta anywhere.
  expect(await movePixels(t)).toBe(0)
  await expectScreenAssertions(t)
  await expectKeyboardReachesAll(t)

  const asked = card(a, 'Theo says they sent you 18.00')
  await expect(asked).toContainText('Did it arrive?', { timeout: 45_000 })
  expect((await moveElements(a)).map((p) => [p.tag, p.fill, p.text])).toEqual([
    ['SECTION', 'wash', 'TTheo says they sent you 18.00Did it arrive?Yes, it arrivedNot yet'],
    ['BUTTON', 'terracotta', 'Yes, it arrived'],
  ])
  await expectScreenAssertions(a)
  await expectKeyboardReachesAll(a)

  // The short undo: in the control's place, and Undo writes nothing.
  await button(a, 'Yes, it arrived').click()
  await expect(asked.getByRole('status')).toContainText(/^Confirmed ·Undo · \ds$/)
  await asked.getByRole('button', { name: /^Undo/ }).click()
  await expect(button(a, 'Yes, it arrived')).toBeVisible()
  await expect(hero(a)).toContainText('18.00')

  await button(a, 'Yes, it arrived').click()
  await expect(asked).toHaveCount(0, { timeout: 15_000 })
  await expect(hero(a)).toHaveText('Everyone is square€0.00Nothing owed either way.')
  await expect(card(t, '18.00 on its way to Aleks')).toHaveCount(0, { timeout: 45_000 })
  await expect(hero(t)).toHaveText('Everyone is square€0.00Nothing owed either way.')
  await close()
})

test('not yet: both phones say so, Put it back is immediate and restates neither claim (09-never-arrived-*)', async ({ browser }) => {
  test.setTimeout(120_000)
  const { a, t, close } = await claimed(browser)

  await button(a, 'Not yet').click({ timeout: 45_000 })
  const waiting = card(a, 'You said Theo’s 18.00 hasn’t arrived yet')
  await expect(waiting).toContainText('Theo can see that. Nothing changes until it arrives.')
  await expect(button(a, 'It’s arrived now')).toBeVisible()
  expect(await movePixels(a)).toBe(0)

  const missing = card(t, 'Aleks hasn’t received the 18.00 yet')
  await expect(missing).toContainText('It may still be on its way. If it didn’t go through, put it back and pay again when you can.', { timeout: 45_000 })
  await expect(hero(t)).toContainText('Sent, but Aleks hasn’t seen it arrive')
  await expectScreenAssertions(t)
  await expectKeyboardReachesAll(t)

  await button(t, 'Put it back').click()
  const back = card(t, 'You put the 18.00 back')
  await expect(back).toHaveText('You put the 18.00 backIt counts as unpaid again, exactly as before. Nothing was lost.')
  // The move is Theo's again, at once.
  await expect(button(t, 'Pay Aleks 18.00')).toBeVisible()
  await expect(waiting).toHaveCount(0, { timeout: 45_000 })
  await close()
})

test('keep waiting writes nothing and drops the question from the card', async ({ browser }) => {
  test.setTimeout(120_000)
  const { a, t, close } = await claimed(browser)
  await button(a, 'Not yet').click({ timeout: 45_000 })
  const missing = card(t, 'Aleks hasn’t received the 18.00 yet')
  await expect(missing).toBeVisible({ timeout: 45_000 })
  await button(t, 'Keep waiting').click()
  await expect(missing.getByRole('button')).toHaveCount(0)
  await expect(missing).toBeVisible()
  // Remembered on this phone across a reload (owner, 2026-12-08).
  await stored(t, 'waited:')
  await t.reload()
  await expect(missing).toBeVisible()
  await expect(missing.getByRole('button')).toHaveCount(0)
  await close()
})

test('put back on the plan is told once on the balance: a reload neither loses nor repeats it', async ({ browser }) => {
  test.setTimeout(120_000)
  const { a, t, close } = await claimed(browser)
  await button(a, 'Not yet').click({ timeout: 45_000 })
  await expect(card(t, 'Aleks hasn’t received the 18.00 yet')).toBeVisible({ timeout: 45_000 })
  const balance = t.url()
  await t.goto(`${balance}/settle`)
  await button(t, 'Put it back').click()
  await expect(button(t, 'I’ve sent Aleks 18.00')).toBeVisible()
  await stored(t, 'putback:')
  await t.goto(balance)
  const back = card(t, 'You put the 18.00 back')
  await expect(back).toBeVisible()
  await t.reload()
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  await expect(button(t, 'Pay Aleks 18.00')).toBeVisible()
  await expect(back).toHaveCount(0)
  await close()
})

test('the payee records a payment received from the person sheet: the amount owed pre-filled, the short undo, never terracotta (§10.36, 05)', async ({ page }) => {
  test.setTimeout(60_000)
  await seed(page, SQUARE_FOR_ME)
  await page.getByRole('link', { name: /^You and / }).click()
  await page.locator('main li').nth(1).getByRole('button').first().click()
  const person = page.getByRole('dialog', { name: 'Inés R.' })
  await person.getByRole('button', { name: 'Inés paid me', exact: true }).click()

  const step = page.getByRole('dialog', { name: 'Inés paid you' })
  const field = step.getByRole('textbox', { name: 'Amount' })
  await expect(field).toHaveValue('103.90')
  await expect(step).toContainText('It counts at once. To take it back later, Inés has to agree.')
  await field.fill('')
  await expect(button(page, 'Type an amount')).toHaveAttribute('aria-disabled', 'true')
  await field.fill('50')
  expect(await movePixels(page)).toBe(0)
  await expectScreenAssertions(page)
  await expectKeyboardReachesAll(page)
  await button(page, 'Inés paid me 50.00').click()

  const recording = page.getByRole('dialog', { name: 'Inés R.' }).getByRole('status')
  await expect(recording).toHaveText(/^Recording 50\.00 from Inés ·Undo · \ds$/)
  await recording.getByRole('button', { name: /^Undo/ }).click()
  await expect(person.getByRole('button', { name: 'Inés paid me', exact: true })).toBeVisible()

  await person.getByRole('button', { name: 'Inés paid me', exact: true }).click()
  await button(page, 'Inés paid me 103.90').click()
  await expect(recording).toBeVisible()
  // Hidden during the window: written at once (DESIGN §10.36).
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(recording).toHaveCount(0)
  await expect(person.getByRole('button', { name: 'Inés paid me', exact: true })).toHaveCount(0)
  await button(page, 'Done').click()
  await page.getByRole('link', { name: 'Porto' }).click()
  await expect(hero(page)).toHaveText('Everyone is square€0.00Nothing owed either way.')
})

test('a payment written twice, offline: the dark card on both phones, the question in the conflict geometry, decided with the short undo (§10.35, 07)', async ({ browser }) => {
  test.setTimeout(150_000)
  const { a, t, aNet, tNet, close } = await twoPhones(browser)
  await a.evaluate(() => window.tally?.spend({ amountMinor: 3600, paidBy: 'Aleks R.', description: 'Taxi to Alfama' }))
  await expect(button(t, 'Pay Aleks 18.00')).toBeVisible({ timeout: 45_000 })
  await aNet.cut()
  await tNet.cut()

  // Neither sees the other: Theo says he sent it, Aleks records it.
  await button(t, 'Pay Aleks 18.00').click()
  await button(t, 'I’ve sent Aleks 18.00').click()
  await expect(card(t, '18.00 on its way to Aleks')).toBeVisible()
  await a.getByRole('link', { name: /^You and / }).click()
  await a.locator('main li').nth(1).getByRole('button').first().click()
  await a.getByRole('button', { name: 'Theo paid me', exact: true }).click()
  await button(a, 'Theo paid me 18.00').click()
  await a.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await button(a, 'Done').click()
  await a.getByRole('link', { name: 'Lisbon, March' }).click()

  aNet.restore()
  tNet.restore()
  const body = (who: string, them: string) => `${who} said ${who === 'You' ? 'you' : 'they'} sent ${them} 18.00 and ${them} said ${who === 'You' ? 'you paid' : `${who} paid you`}, neither seeing the other. It counts once until someone chooses.`
  await expect(t.locator('[data-attend]')).toContainText(body('You', 'Aleks'), { timeout: 45_000 })
  // Never plainly on its way while the question is open.
  await expect(card(t, '18.00 on its way to Aleks')).toHaveCount(0)
  await expect(a.locator('[data-attend]')).toContainText(body('Theo', 'you'), { timeout: 45_000 })
  expect(await movePixels(a)).toBe(0)

  await a.locator('[data-attend]').getByRole('button', { name: 'Choose' }).click()
  await expect(a.locator('h1')).toHaveText('One payment or two?')
  await expect(a.getByRole('list', { name: 'Payments' }).locator('li')).toHaveText(['TTheosaid they sent it18.00 to you', 'YYousaid you were paid18.00 from Theo'])
  expect(await darkCards(a)).toHaveLength(1)
  expect(await movePixels(a)).toBe(0)
  await expectScreenAssertions(a)
  await expectKeyboardReachesAll(a)

  await button(a, 'Two payments: count both').click()
  await expect(a.getByRole('status').filter({ hasText: 'Counting' })).toHaveText(/^Counting both ·Undo · \ds$/)
  await a.getByRole('button', { name: /^Undo/ }).click()
  await button(a, 'Same payment: count it once').click()
  await expect(a.getByRole('status').filter({ hasText: 'Counting' })).toHaveText(/^Counting it once ·Undo · \ds$/)
  await expect(a.locator('h1')).toHaveText('Lisbon, March', { timeout: 15_000 })
  await expect(a.locator('[data-attend]')).toHaveCount(0)
  await expect(hero(a)).toHaveText('Everyone is square€0.00Nothing owed either way.')
  await expect(t.locator('[data-attend]')).toHaveCount(0, { timeout: 45_000 })
  await expect(hero(t)).toHaveText('Everyone is square€0.00Nothing owed either way.')
  await close()
})

test('confirming draws the barrier in History; an expense written before the confirm and synced after sits above the line, saying why (09-settle-4, §10.18, 16, 18)', async ({ browser }) => {
  test.setTimeout(150_000)
  const { a, t, tNet, close } = await claimed(browser)
  await expect(card(a, 'Theo says they sent you 18.00')).toBeVisible({ timeout: 45_000 })
  // Theo goes offline and adds a taxi he paid for; Aleks confirms without seeing it.
  await tNet.cut()
  await t.evaluate(() => window.tally?.spend({ amountMinor: 2000, paidBy: 'Theo B.', description: 'Taxi home', date: '2026-03-06' }))
  await button(a, 'Yes, it arrived').click()
  // The window runs out; a page made to look hidden would stop syncing.
  await expect(card(a, 'Theo says they sent you 18.00')).toHaveCount(0, { timeout: 15_000 })
  tNet.restore()

  await a.getByRole('link', { name: 'See all' }).click()
  await expect(a.locator('h1')).toHaveText('History')
  const barrier = a.getByRole('region', { name: 'You and Theo settled' })
  await expect(barrier).toHaveText('You and Theo settledTheo sent you 18.00 and you said it arrived')
  const late = a.getByRole('link', { name: /^Taxi home/ })
  await expect(late).toBeVisible({ timeout: 45_000 })
  const note = a.getByText('Theo added it before seeing the settlement, so it starts the next round rather than reopening it.')
  await expect(note).toBeVisible()
  // Above the line, whatever its date; what it settled below, in --ink-secondary.
  const y = async (l: import('@playwright/test').Locator) => (await l.boundingBox())?.y ?? 0
  expect(await y(late)).toBeLessThan(await y(barrier))
  const settled = a.getByRole('link', { name: /^Taxi to Alfama/ })
  expect(await y(settled)).toBeGreaterThan(await y(barrier))
  expect(await darkCards(a)).toEqual([])
  expect(await movePixels(a)).toBe(0)
  await expectScreenAssertions(a)
  await expectKeyboardReachesAll(a)
  await close()
})
