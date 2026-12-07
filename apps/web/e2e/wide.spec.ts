// Above phone width (12-wide-balance-laptop, DESIGN §3 Width, §10.22): every screen, sheet and
// the footer sit in one centred column on a page background that runs to the window's edges.
// From the wide breakpoint (768) a breadcrumb bar spans the window above the column and is
// the way back; below it, the phone layout and its in-column back link.
import { expect, type Locator, type Page, test } from '@playwright/test'
import { expectFocusRings, expectScreenAssertions, PAGE, SCRIM } from './assertions.ts'
import { LISBON, ONE_DEBT, seed } from './seed.ts'

const WIDE = 768
const COLUMN = 480
const HEIGHT = 900
const QUESTION = 'What should people call you?'

const desktop = { deviceScaleFactor: 1, isMobile: false, hasTouch: false }
const at = (width: number) => ({ viewport: { width, height: HEIGHT }, ...desktop })

const breadcrumb = (page: Page) => page.getByRole('navigation', { name: 'Breadcrumb' })
const column = (page: Page) => page.locator('main').locator('..')
const backLink = (page: Page) => page.locator('main').getByRole('link', { name: 'Groups', exact: true })
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel', exact: true })

async function width(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.clientWidth)
}

async function expectInColumn(page: Page, target: Locator) {
  const w = await width(page)
  const box = await target.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  expect(box.x).toBeGreaterThanOrEqual((w - COLUMN) / 2)
  expect(box.x + box.width).toBeLessThanOrEqual((w + COLUMN) / 2)
}

async function expectCentredColumn(page: Page, target: Locator) {
  const w = await width(page)
  const box = await target.boundingBox()
  expect(box).toMatchObject({ x: (w - COLUMN) / 2, width: COLUMN })
}

// Below the bar's strip, every pixel either side of the column is the one colour, so nothing
// but the root paints there. The strip itself holds the trail and its rule, across the window.
async function expectBleed(page: Page, colour: string) {
  await expect(page.locator('html')).toHaveCSS('background-color', colour)
  const w = await width(page)
  const bar = await breadcrumb(page).boundingBox()
  const top = bar === null ? 0 : Math.ceil(bar.y + bar.height)
  expect(top).toBeGreaterThan(0)
  const side = (w - COLUMN) / 2
  for (const x of [0, side + COLUMN]) {
    const png = (await page.screenshot({ clip: { x, y: top, width: side, height: HEIGHT - top } })).toString('base64')
    const off = await page.evaluate(
      async ({ data, want }) => {
        const image = new Image()
        image.src = `data:image/png;base64,${data}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const context = canvas.getContext('2d')
        if (context === null) throw new Error('no canvas')
        context.drawImage(image, 0, 0)
        const px = context.getImageData(0, 0, image.width, image.height).data
        let count = 0
        for (let i = 0; i < px.length; i += 4) if (`rgb(${px[i]}, ${px[i + 1]}, ${px[i + 2]})` !== want) count += 1
        return count
      },
      { data: png, want: colour },
    )
    expect(off).toBe(0)
  }
}

async function named(page: Page) {
  await page.goto('/')
  await page.getByLabel(QUESTION).fill('Aleks R.')
  await page.getByRole('button', { name: 'Continue as Aleks R.' }).click()
  await expect(page.getByLabel(QUESTION)).toBeHidden()
  await page.waitForFunction(() => window.tally !== undefined)
}

const go = async (page: Page, path: string) => {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

type Screen = { name: string; reach: (page: Page) => Promise<void>; trail: string[]; back?: boolean; form?: boolean }

// The trails the owner gave (2026-11-25); only the balance's is drawn.
const SCREENS: Screen[] = [
  {
    name: 'first run',
    reach: async (page) => {
      await page.goto('/')
      await expect(page.getByLabel(QUESTION)).toBeVisible()
    },
    // No bar at any width: its trail would be one crumb that leads nowhere. The wordmark stays.
    trail: [],
  },
  {
    name: 'empty group list',
    reach: async (page) => {
      await named(page)
      await expect(page.getByText('No groups yet')).toBeVisible()
    },
    trail: ['Tally', 'Groups'],
  },
  {
    name: 'group list',
    reach: async (page) => {
      await named(page)
      await seed(page, LISBON)
      await go(page, '/')
      await expect(page.locator('main a', { hasText: 'Lisbon, March' })).toBeVisible()
    },
    trail: ['Tally', 'Groups'],
  },
  {
    name: 'create group',
    reach: async (page) => {
      await named(page)
      await go(page, '/new')
      await expect(page.locator('h1')).toHaveText('New group')
    },
    trail: ['Tally', 'Groups', 'New group'],
    form: true,
  },
  { name: 'balance', reach: (page) => seed(page, LISBON).then(() => undefined), trail: ['Tally', 'Groups', 'Lisbon, March'], back: true },
  {
    name: 'add expense',
    reach: async (page) => {
      await seed(page, LISBON)
      await page.getByRole('button', { name: 'Add', exact: true }).click()
      await expect(page.locator('h1')).toHaveText('New expense')
    },
    trail: ['Tally', 'Groups', 'Lisbon, March', 'Add expense'],
    form: true,
  },
]

for (const w of [WIDE - 1, WIDE, 1440]) {
  test.describe(`at ${w}px`, () => {
    test.use(at(w))
    for (const screen of SCREENS) {
      const wide = w >= WIDE && screen.trail.length > 0
      test(`${screen.name}: ${wide ? 'the breadcrumb is the way back' : 'no breadcrumb'}`, async ({ page }) => {
        await screen.reach(page)
        const nav = breadcrumb(page)
        if (screen.trail.length === 0) {
          await expect(nav).toHaveCount(0)
          await expect(page.locator('main').getByText('Tally', { exact: true })).toBeVisible()
        } else if (w < WIDE) {
          await expect(nav).toBeHidden()
          if (screen.back) await expect(backLink(page)).toBeVisible()
        } else {
          await expect(nav).toBeVisible()
          // Every crumb but the last is a link; the last is the page.
          await expect(nav.locator('li > :last-child')).toHaveText(screen.trail)
          await expect(nav.getByRole('link')).toHaveText(screen.trail.slice(0, -1))
          await expect(nav.locator('[aria-current="page"]')).toHaveText(screen.trail.at(-1) ?? '')
          for (const [i, href] of (await nav.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).entries()) {
            expect(href).toMatch(i < 2 ? /^\/$/ : /^\/g\/[^/]+$/)
          }
          expect(await nav.boundingBox()).toMatchObject({ x: 0, width: w })
          if (screen.back) await expect(backLink(page)).toBeHidden()
          await expectScreenAssertions(page)
        }
        if (screen.form) await expect(cancel(page)).toBeVisible()
        await expectCentredColumn(page, column(page))
      })
    }
  })
}

test.describe('at 1440px', () => {
  test.use(at(1440))

  test('balance: one centred column, footer inside it, page colour to the edges below the bar', async ({ page }) => {
    await seed(page, ONE_DEBT)
    await expectCentredColumn(page, column(page))
    await expectInColumn(page, page.locator('h1'))
    await expectInColumn(page, page.getByRole('button', { name: 'Pay Theo 18.00' }))
    await expectInColumn(page, page.locator('[data-sync-footer]'))
    await expectBleed(page, PAGE)
  })

  test('a sheet opens in the same column, its scrim to the edges below the bar', async ({ page }) => {
    await seed(page, LISBON)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    const keypad = page.locator('[data-keypad]')
    await expect(keypad).toHaveCSS('translate', 'none')
    await expectInColumn(page, keypad)
    await page.locator('main li button', { hasText: /^When/ }).click()
    const sheet = page.getByRole('dialog', { name: 'When was it?' })
    await expect(sheet).toHaveCSS('translate', 'none')
    await expectCentredColumn(page, sheet)
    expect(await sheet.evaluate((el) => Math.round(el.getBoundingClientRect().bottom))).toBe(HEIGHT)
    await expectBleed(page, SCRIM)
  })

  test('keyboard: the trail comes first, each crumb with its ring, then the column; the hidden back link is skipped', async ({ page }) => {
    await seed(page, LISBON)
    const order = await expectFocusRings(page, 3)
    // The third stop is the column's first: Add, or in Chromium the scrolling main itself.
    expect(order.slice(0, 2)).toEqual(['Tally', 'Groups'])
    expect(order[2]).not.toBe('Groups')
    await expect(column(page).locator(':focus')).toHaveCount(1)
  })

  test('keyboard on a form: back from its first field, Cancel, then the trail', async ({ page, browserName }) => {
    await seed(page, LISBON)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.locator('h1')).toHaveText('New expense')
    const back = browserName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab'
    const seen: string[] = []
    await page.getByRole('button', { name: 'Currency, EUR' }).focus()
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press(back)
      seen.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''))
    }
    expect(seen).toEqual(['Cancel', 'Lisbon, March', 'Groups', 'Tally'])
  })

  test('crumbs navigate: the group from add expense, then Groups from the balance', async ({ page }) => {
    await named(page)
    await seed(page, LISBON)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await breadcrumb(page).getByRole('link', { name: 'Lisbon, March' }).click()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await breadcrumb(page).getByRole('link', { name: 'Groups' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('h1')).toHaveText('Groups')
  })

})

test.describe(`at ${WIDE}px`, () => {
  test.use(at(WIDE))

  test('a long group name gives way in the trail; the bar stays one line', async ({ page }) => {
    const name = 'The very long weekend away with everyone from the old flat, their partners, their partners’ friends and the dog, again'
    await seed(page, { ...LISBON, name })
    const nav = breadcrumb(page)
    const current = nav.locator('[aria-current="page"]')
    await expect(current).toHaveText(name)
    // An untruncated copy of the crumb is wider than the crumb, which ends inside the window.
    // The name must overflow at 768 on every runner: Linux fonts set it narrower than macOS.
    const fit = await current.evaluate((el) => {
      const copy = el.cloneNode(true) as HTMLElement
      copy.classList.remove('truncate')
      copy.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;width:max-content'
      document.body.append(copy)
      const text = copy.getBoundingClientRect().width
      copy.remove()
      const box = el.getBoundingClientRect()
      return { text, box: box.width, right: box.right, window: document.documentElement.clientWidth }
    })
    expect(fit.text).toBeGreaterThan(fit.box)
    expect(fit.right).toBeLessThanOrEqual(fit.window)
    await expect(current).toHaveCSS('text-overflow', 'ellipsis')
    expect(await nav.boundingBox()).toMatchObject({ width: WIDE })
    expect((await nav.boundingBox())?.height).toBeLessThan(2 * 44)
  })
})

