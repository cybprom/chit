import { expect, test } from '@playwright/test'
import { expectFiguresFace } from './figures.ts'
import { ACTION, actionElements, actionPixels, LISBON, link, ready, SQUARE_FOR_ME, seed } from './seed.ts'
import { tabToNext } from './touch.ts'

const FOCUS = 'rgb(232, 227, 214)'
const FOCUS_ON_ACTION = 'rgb(15, 42, 40)'
const footer = '[data-sync-footer]'

test.describe('balance screen, yellow rule (assertions 01–05)', () => {
  test('with no obligation the screen has zero --action pixels', async ({ page }) => {
    await seed(page, SQUARE_FOR_ME)
    await expect(page.getByText('OWES YOU · 1 ENTRY')).toBeVisible()
    await expect(page.getByRole('button')).toHaveText(['ADD'])
    expect(await actionElements(page)).toEqual([])
    expect(await actionPixels(page)).toBe(0)
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('screen 03: one content region and the control that performs it, in the same words', async ({ page }) => {
    await seed(page, LISBON)
    const rows = page.locator('main > ul > li')
    await expect(rows.first()).toContainText('Theo B.')
    await expect(rows.first()).toContainText('YOU OWE — YOUR MOVE')
    await expect(page.getByRole('button', { name: 'PAY THEO 18.00' })).toBeVisible()
    expect(await actionPixels(page)).toBeGreaterThan(0)

    const painted = await actionElements(page)
    const owners = new Set(painted.map((p) => `${p.owner}:${p.index}`))
    // One row (rail, name, meta, amount) and one button: twice, never more (02).
    expect([...owners].sort()).toEqual(['BUTTON:-1', 'LI:0'])
    const row = painted.find((p) => p.owner === 'LI')?.ownerText ?? ''
    const button = painted.find((p) => p.owner === 'BUTTON')?.ownerText ?? ''
    // The button repeats the row's words (04): the name and the figure.
    expect(button).toBe('PAY THEO 18.00')
    expect(row).toContain('Theo B.')
    expect(row).toContain('18.00')
    // Owed to me is never yellow (05).
    expect(painted.some((p) => p.ownerText.includes('OWES YOU'))).toBe(false)
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('at four debts the rows go back to ink and one summary row carries the signal (03)', async ({ page }) => {
    const others = ['Theo B.', 'Priya N.', 'Jonas K.', 'Nkem A.']
    await seed(page, {
      name: 'Ski house, Jan',
      you: 'Aleks R.',
      others,
      spends: others.map((paidBy) => ({ amountMinor: 1000, paidBy, among: ['Aleks R.', paidBy] })),
    })
    await expect(page.getByRole('button', { name: 'SETTLE 4 DEBTS 20.00' })).toBeVisible()
    const owners = new Set((await actionElements(page)).map((p) => `${p.owner}:${p.index}`))
    expect([...owners].sort()).toEqual(['BUTTON:-1', 'LI:0'])
    await expect(page.locator('main > ul > li').first()).toContainText('SETTLE 4 DEBTS')
  })
})

test.describe('balance screen, the rest of its assertions', () => {
  test.beforeEach(async ({ page }) => {
    await seed(page, LISBON)
  })

  test('every digit-only element is set in Roboto Flex (25)', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'PAY THEO 18.00' })).toBeVisible()
    await expectFiguresFace(page)
  })

  test('direction is a word on every row and the hero, never a sign (08)', async ({ page }) => {
    for (const text of await page.locator('main > ul > li').allTextContents()) expect(text).toMatch(/YOU OWE|OWES YOU/)
    await expect(page.locator('main section').first()).toContainText('OWED TO YOU, IN TOTAL')
    await expect(page.locator('main section').first()).toContainText('128.40')
    const numerals = await page.evaluate(() => document.body.innerText.match(/[+\-−]\s*\d/g) ?? [])
    expect(numerals).toEqual([])
  })

  test('every element holding a digit is tabular-nums (09)', async ({ page }) => {
    const offenders = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && /\d/.test(n.textContent ?? '')))
        .filter((el) => !getComputedStyle(el).fontVariantNumeric.includes('tabular-nums'))
        .map((el) => el.outerHTML.slice(0, 80)),
    )
    expect(offenders).toEqual([])
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('keyboard focus is a 2px --focus outline on every control, never --action (12)', async ({ page }) => {
    const seen: string[] = []
    for (let i = 0; i < 3; i++) {
      await tabToNext(page)
      const ring = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement
        const s = getComputedStyle(el)
        return { text: el.textContent ?? '', onAction: el.className.includes('focus-on-action'), style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor, offset: s.outlineOffset }
      })
      seen.push(ring.text)
      expect(ring.style, ring.text).toBe('solid')
      expect(ring.width, ring.text).toBe('2px')
      expect(ring.color, ring.text).not.toBe(ACTION)
      expect(ring.color, ring.text).toBe(ring.onAction ? FOCUS_ON_ACTION : FOCUS)
      expect(ring.offset, ring.text).toBe(ring.onAction ? '-2px' : '2px')
    }
    expect(seen).toEqual(['ALL GROUPS', 'PAY THEO 18.00', 'ADD'])
  })

  test('radius 0 and no shadow anywhere (13)', async ({ page }) => {
    const offenders = await page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((el) => {
          const s = getComputedStyle(el)
          return s.boxShadow !== 'none' || ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].some((c) => s.getPropertyValue(`border-${c.replace(/([A-Z])/g, '-$1').toLowerCase().slice(1)}-radius`) !== '0px')
        })
        .map((el) => el.outerHTML.slice(0, 80)),
    )
    expect(offenders).toEqual([])
  })

  // Depends on the dark design's sizes and spacing, deleted (ADR-0020); back when this screen is rebuilt.
  test.fixme('type is 12px or more and every control is at least 44px (20)', async ({ page }) => {
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== ''))
        .filter((el) => Number.parseFloat(getComputedStyle(el).fontSize) < 12)
        .map((el) => el.outerHTML.slice(0, 80)),
    )
    expect(small).toEqual([])
    for (const box of await page.getByRole('button').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.width).toBeGreaterThanOrEqual(44)
    }
  })

  test('Recent lists the last three expenses in Archivo, payer named', async ({ page }) => {
    const recent = page.locator('section', { hasText: 'RECENT' }).locator('li')
    await expect(recent).toHaveText(['Taxi to Alfama · Theo B.36.00', 'Cleaning · you85.00', 'Groceries · you207.80'])
  })
})

test.describe('sync footer from real sync (states 01, 02, 04)', () => {
  test('saved on this phone, held offline, then everyone up to date', async ({ page, context }) => {
    const network = await link(context)
    await seed(page, LISBON)
    await expect(page.locator(footer)).toHaveText('EVERYONE’S UP TO DATE')
    await network.cut()
    await expect(page.locator(footer)).toHaveText('SAVED ON THIS PHONE · NOTHING WAITING')
    await page.evaluate(() => window.tally?.spend({ amountMinor: 1100, paidBy: 'Maya O.', description: 'Tram' }))
    await expect(page.locator(footer)).toHaveText('1 HELD OFFLINE · THEY’LL SEND THEMSELVES')
    network.restore()
    // Reconnecting waits out the backoff (ADR-0013): up to 30 s.
    await expect(page.locator(footer)).toHaveText('EVERYONE’S UP TO DATE', { timeout: 45_000 })
  })
})

test('two profiles: an expense added offline on one arrives on the other after reconnecting', async ({ browser }) => {
  test.setTimeout(120_000)
  const aleks = await browser.newContext()
  const theo = await browser.newContext()
  const a = await aleks.newPage()
  const t = await theo.newPage()
  const network = await link(aleks)

  await seed(a, { name: 'Lisbon, March', you: 'Aleks R.', others: ['Theo B.'], spends: [] })
  await expect(a.locator(footer)).toHaveText('EVERYONE’S UP TO DATE')
  const invite = await a.evaluate(() => window.tally?.invite('Theo B.'))
  if (invite === undefined) throw new Error('no invite')
  // The server learns the invite from the record before anyone can redeem it (ADR-0019).
  await expect(a.locator(footer)).toHaveText('EVERYONE’S UP TO DATE')

  await ready(t)
  expect(await t.evaluate(({ group, token }) => window.tally?.join(group, token), invite)).toBe('joined')
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  await expect(t.getByText('Nobody’s spent anything yet.')).toBeVisible()

  await network.cut()
  await expect(a.locator(footer)).toHaveText('SAVED ON THIS PHONE · NOTHING WAITING')
  await a.evaluate(() => window.tally?.spend({ amountMinor: 3600, paidBy: 'Aleks R.', description: 'Taxi to Alfama' }))
  await expect(a.locator(footer)).toHaveText('1 HELD OFFLINE · THEY’LL SEND THEMSELVES')
  await expect(a.locator('main section').first()).toContainText('18.00')
  // Theo has not heard: still nothing added (screen 21).
  await expect(t.getByText('Nobody’s spent anything yet.')).toBeVisible()

  network.restore()
  await expect(a.locator(footer)).toHaveText('EVERYONE’S UP TO DATE', { timeout: 45_000 })
  await expect(t.getByRole('button', { name: 'PAY ALEKS 18.00' })).toBeVisible()
  await expect(t.locator('main > ul > li').first()).toContainText('YOU OWE — YOUR MOVE')
  await expect(t.locator('main section').first()).toContainText('YOU OWE, IN TOTAL')

  await aleks.close()
  await theo.close()
})

test.describe('header chips: status, not tap targets (DESIGN §10.21)', () => {
  const NAMES = ['Theo B.', 'Priya N.', 'Inés R.', 'Maya O.', 'Jonas K.', 'Nkem A.', 'Sam W.', 'Aline D.']

  for (const [members, more] of [
    [4, 0],
    [5, 1],
    [9, 5],
  ] as const) {
    // Depends on the dark design's sizes and spacing, deleted (ADR-0020); back when this screen is rebuilt.
    test.fixme(`${members} members: ${more === 0 ? 'every other member' : `three and +${more}`}, YO last, 26px tall`, async ({ page }) => {
      await seed(page, { name: 'Chips', you: 'Aleks R.', others: NAMES.slice(0, members - 1), spends: [] })
      const order = await page.evaluate(async () => (await window.tally?.members())?.filter((m) => m.name !== 'Aleks R.').map((m) => m.name) ?? [])
      const initials = order.map((name) => name.split(' ').map((w) => w[0]).join('').toUpperCase())
      const expected = more === 0 ? [...initials, 'YO'] : [...initials.slice(0, 3), `${more}`, 'YO']
      const chips = page.getByRole('list', { name: 'People' }).locator('li')
      await expect(chips).toHaveText(expected)
      if (more > 0) await expect(chips.nth(3).locator('svg')).toHaveCount(1)
      for (const box of await chips.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) expect(box).toBe(26)
      await expect(page.locator('h1')).toHaveText('Chips')
    })
  }
})
