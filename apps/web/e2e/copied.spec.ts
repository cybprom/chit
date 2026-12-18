// "Copied" in place of "Copy" (DESIGN §3 Motion 15, ADR-0025): the old word goes at once, the new
// fades in out of a 4px blur over 400ms; the chip keeps the width of the longer word; "Copy" comes
// back the same way after 2s.
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { motionDuring, offReduced } from './motion.ts'
import { LISBON, seed } from './seed.ts'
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
    // Wide enough for the longer word all along.
    const words = await chip(page).locator('[data-word]').evaluateAll((spans) => spans.map((s) => s.getBoundingClientRect().width))
    expect(Math.max(...words)).toBeLessThanOrEqual(before.width)
  })

  test('“Copied” fades in out of a 4px blur over 400ms ease-out; “Copy” goes at once', async ({ page }) => {
    await openInvite(page)
    const rest = chip(page).locator('[data-word="rest"]')
    const motions = await motionDuring(page, async () => {
      await tap(page, chip(page))
      await expect(rest).toHaveCSS('visibility', 'hidden')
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
