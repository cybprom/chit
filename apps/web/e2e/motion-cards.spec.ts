// Cards on the balance that come, go or change (DESIGN §3 Motion 16, ADR-0025): the new content
// fades in out of a blur, what is under it slides to its new place, and the dark card never moves.
import { type Browser, expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { motionDuring, offReduced, played, slowed } from './motion.ts'
import { twoPhones } from './seed.ts'
import { tapNow } from './touch.ts'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const card = (page: Page, name: string | RegExp) => page.getByRole('region', { name })
const of = async (page: Page, kind: 'fade' | 'shift') => (await played(page)).filter((p) => p.kind === kind)
const spend = (page: Page, amountMinor: number) => page.evaluate((amountMinor) => window.chit?.spend({ amountMinor, paidBy: 'Aleks R.', description: 'Taxi' }), amountMinor)

async function finish(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (!(a instanceof CSSTransition) && a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) a.finish()
  })
}

async function phones(browser: Browser, times = 1, reduced = false) {
  const p = await twoPhones(browser)
  for (const page of [p.a, p.t]) {
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' })
    await slowed(page, times)
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect(page.locator('[data-sync-footer]')).toHaveText('Up to date', { timeout: 45_000 })
  }
  return p
}

// Theo owes Aleks 18.00 and says he sent it; Aleks's balance has the question.
async function claimed(browser: Browser, times = 1, reduced = false) {
  const p = await phones(browser, times, reduced)
  await spend(p.a, 3600)
  await button(p.t, 'Pay Aleks 18.00').click({ timeout: 45_000 })
  await button(p.t, 'I’ve sent Aleks 18.00').click()
  await expect(p.t.locator('h1')).toHaveText('Lisbon, March')
  await expect(button(p.a, 'Yes, it arrived')).toBeVisible({ timeout: 45_000 })
  for (const page of [p.a, p.t]) {
    await finish(page)
    await played(page)
  }
  return p
}

test.describe('cards on the balance (DESIGN §3 Motion 16)', () => {
  test('a card from another phone fades in while the balance shows, and what is under it slides down', async ({ browser }) => {
    test.setTimeout(120_000)
    const p = await phones(browser)
    await spend(p.a, 3600)
    await button(p.t, 'Pay Aleks 18.00').click({ timeout: 45_000 })
    await expect(button(p.a, 'Pay Aleks 18.00')).toHaveCount(0)
    await finish(p.a)
    await played(p.a)
    await button(p.t, 'I’ve sent Aleks 18.00').click()
    const asked = card(p.a, 'Theo says they sent you 18.00')
    await expect(asked).toBeVisible({ timeout: 45_000 })
    // Asked once: each ask takes what has played since.
    await p.a.waitForTimeout(500)
    expect((await played(p.a)).map((x) => `${x.kind} ${x.now}`)).toEqual(
      expect.arrayContaining(['fade TTheo says they sent you 18.00Did it arrive?Yes, it arrivedNot yet', expect.stringMatching(/^shift Recent/)]),
    )
    await p.close()
  })

  test('Yes, it arrived: the undo fades into the answers’ place, Undo fades them back; confirmed, the settled line fades in', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, close } = await claimed(browser)
    const asked = card(a, 'Theo says they sent you 18.00')
    await button(a, 'Yes, it arrived').click()
    await expect(asked.getByRole('status')).toBeVisible()
    expect((await of(a, 'fade')).map((x) => x.now)).toEqual([expect.stringMatching(/^Confirmed/)])
    await asked.getByRole('button', { name: /^Undo/ }).click()
    await expect(button(a, 'Yes, it arrived')).toBeVisible()
    expect((await of(a, 'fade')).map((x) => x.now)).toEqual(['Yes, it arrivedNot yet'])
    await button(a, 'Yes, it arrived').click()
    await expect(asked).toHaveCount(0, { timeout: 15_000 })
    const shifts = (await of(a, 'shift')).map((x) => x.now)
    expect(shifts, 'Recent slides up into the card’s place').toEqual([expect.stringMatching(/^Recent/)])
    await close()
  })

  test('Put it back: the payer’s card is replaced, the move fades into the buttons, and a tap mid-motion does its job', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await claimed(browser, 1)
    await button(a, 'Not yet').click()
    const missing = card(t, 'Aleks hasn’t received the 18.00 yet')
    await expect(missing).toBeVisible({ timeout: 45_000 })
    await finish(t)
    await played(t)
    await button(t, 'Put it back').click()
    await expect(card(t, 'You put the 18.00 back')).toBeVisible()
    const fades = (await of(t, 'fade')).map((x) => x.now)
    expect(fades).toContain('You put the 18.00 backIt counts as unpaid again, exactly as before. Nothing was lost.')
    expect(fades.some((now) => now.includes('Pay Aleks 18.00')), fades.join(' / ')).toBe(true)
    await tapNow(t, button(t, 'Pay Aleks 18.00'))
    await expect(t.locator('h1')).toHaveText('Settle up')
    await close()
  })

  test('Keep waiting: the buttons go at once and what is under the card slides up', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await claimed(browser)
    await button(a, 'Not yet').click()
    const missing = card(t, 'Aleks hasn’t received the 18.00 yet')
    await expect(missing).toBeVisible({ timeout: 45_000 })
    await finish(t)
    await played(t)
    await button(t, 'Keep waiting').click()
    await expect(missing.getByRole('button')).toHaveCount(0)
    const shifts = await of(t, 'shift')
    expect(shifts.length).toBeGreaterThan(0)
    expect(await missing.evaluate((el) => el.getAnimations().length), 'the card itself stays').toBe(0)
    await close()
  })

  test('opening, reloading and coming back to a balance with cards plays nothing', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, close } = await claimed(browser)
    await a.reload()
    await expect(button(a, 'Yes, it arrived')).toBeVisible()
    await a.getByRole('link', { name: 'See all' }).click()
    await expect(a.locator('h1')).toHaveText('History')
    await a.goBack()
    await expect(button(a, 'Yes, it arrived')).toBeVisible()
    await a.waitForTimeout(500)
    expect((await played(a)).filter((x) => x.kind === 'fade' || x.kind === 'shift')).toEqual([])
    await close()
  })

  test('under reduced motion every card comes, goes and changes at once', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await claimed(browser, 1, true)
    expect(offReduced(await motionDuring(a, () => button(a, 'Not yet').click()))).toEqual([])
    const missing = card(t, 'Aleks hasn’t received the 18.00 yet')
    await expect(missing).toBeVisible({ timeout: 45_000 })
    expect(offReduced(await motionDuring(t, () => button(t, 'Put it back').click()))).toEqual([])
    expect((await played(a)).filter((x) => x.kind === 'fade' || x.kind === 'shift')).toEqual([])
    expect((await played(t)).filter((x) => x.kind === 'fade' || x.kind === 'shift')).toEqual([])
    await close()
  })
})
