// DESIGN §5's checks, run the same way on every screen a phone reaches alone: at phone size, at
// 1440 with its trail (§3 Width), and with the webfonts blocked (§8). Screens that need two
// phones (a conflict, a claim, a reopen, a refused or at-risk phone, a move) run the same
// checks in their own specs. Reduced motion (§3 Motion) and long content (§3 Long content)
// are at the end.
import { type Browser, expect, type Locator, type Page } from '@playwright/test'
import {
  darkCards,
  INACTIVE,
  INK,
  PAGE,
  PLACEHOLDER,
  SURFACE,
  TERRACOTTA,
  expectActionRule,
  expectKeyboardReachesAll,
  expectLongContentHolds,
  expectScreenAssertions,
  expectUniformDigits,
  inkFillPixels,
} from './assertions.ts'
import { test } from './fixtures.ts'
import { EMPTY, FOUR_DEBTS, LISBON, ONE_DEBT, SKI_HOUSE, SQUARE, SQUARE_FOR_ME, seed } from './seed.ts'

const QUESTION = 'What should people call you?'
const DAY = 86_400_000

const go = async (page: Page, path: string) => {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function named(page: Page) {
  await page.goto('/')
  await page.getByLabel(QUESTION).fill('Aleks R.')
  await page.getByRole('button', { name: 'Continue as Aleks R.' }).click()
  await expect(page.getByLabel(QUESTION)).toBeHidden()
  await page.waitForFunction(() => window.tally !== undefined)
}

const settled = async (sheet: Locator) => {
  await expect(sheet).toBeVisible()
  await expect(sheet).toHaveCSS('translate', 'none')
  await expect(sheet).toHaveCSS('opacity', '1')
}

const addForm = async (page: Page) => {
  await seed(page, LISBON)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('New expense')
  await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
}

const formRow = async (page: Page, label: RegExp) => {
  await addForm(page)
  await page.locator('main li button', { hasText: label }).click()
  await settled(page.getByRole('dialog'))
}

// A link whose token the server never learned: its preview, then a join that waits.
async function joinLink(page: Page, browser: Browser) {
  const inviter = await browser.newContext()
  const a = await inviter.newPage()
  const id = await seed(a, LISBON)
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')
  const hint = { group: 'Lisbon, March', by: 'Aleks', as: 'Theo B.', colour: 2, people: 4, expenses: 3, at: Date.now() - DAY, faces: [['A', 1]] as [string, number][] }
  const url = await a.evaluate(({ id, token, hint }) => window.tally?.link(id, token, hint), { id, token, hint })
  await inviter.close()
  await page.goto(url ?? '')
  await expect(page.getByRole('button', { name: 'Join as Theo B.' })).toBeVisible()
}

type Screen = {
  name: string
  reach: (page: Page, browser: Browser) => Promise<Page | undefined>
  // The breadcrumb at 1440; null where there is no bar at any width. A sheet keeps its screen's.
  trail: readonly string[] | null
  move?: boolean
  attend?: number
}

const group = (name: string, ...rest: string[]) => ['Tally', 'Groups', name, ...rest]

const SCREENS: Screen[] = [
  {
    name: 'first run',
    reach: async (page) => {
      await page.goto('/')
      await expect(page.getByLabel(QUESTION)).toBeVisible()
      return page
    },
    trail: null,
  },
  {
    name: 'empty group list',
    reach: async (page) => {
      await named(page)
      await expect(page.getByText('No groups yet')).toBeVisible()
      return page
    },
    trail: ['Tally', 'Groups'],
  },
  {
    name: 'group list, one owing',
    reach: async (page) => {
      await named(page)
      await seed(page, ONE_DEBT)
      await seed(page, SQUARE_FOR_ME)
      await go(page, '/')
      await expect(page.locator('h1')).toHaveText('Groups')
      return page
    },
    trail: ['Tally', 'Groups'],
    move: true,
  },
  {
    name: 'paste a link',
    reach: async (page) => {
      await named(page)
      await go(page, '/join')
      await expect(page.getByLabel('Open an invite link')).toBeVisible()
      return page
    },
    trail: ['Tally', 'Groups', 'Invite link'],
  },
  {
    name: 'create group',
    reach: async (page) => {
      await named(page)
      await go(page, '/new')
      await expect(page.locator('h1')).toHaveText('New group')
      return page
    },
    trail: ['Tally', 'Groups', 'New group'],
  },
  { name: 'balance, owed overall', reach: (page) => seed(page, LISBON).then(() => page), trail: group(LISBON.name) },
  { name: 'balance, one debt', reach: (page) => seed(page, ONE_DEBT).then(() => page), trail: group(ONE_DEBT.name), move: true },
  { name: 'balance, the plan asks one payment of many balances', reach: (page) => seed(page, SKI_HOUSE).then(() => page), trail: group(SKI_HOUSE.name), move: true },
  { name: 'balance, no expenses', reach: (page) => seed(page, EMPTY).then(() => page), trail: group(EMPTY.name) },
  { name: 'balance, all square', reach: (page) => seed(page, SQUARE).then(() => page), trail: group(SQUARE.name) },
  {
    name: 'add expense',
    reach: async (page) => {
      await addForm(page)
      return page
    },
    trail: group(LISBON.name, 'Add expense'),
  },
  { name: 'add expense, When', reach: (page) => formRow(page, /^When/).then(() => page), trail: group(LISBON.name, 'Add expense') },
  { name: 'add expense, Paid by', reach: (page) => formRow(page, /^Paid by/).then(() => page), trail: group(LISBON.name, 'Add expense') },
  { name: 'add expense, Split', reach: (page) => formRow(page, /^Split/).then(() => page), trail: group(LISBON.name, 'Add expense') },
  {
    name: 'add expense, Currency',
    reach: async (page) => {
      await addForm(page)
      await page.getByRole('button', { name: 'Currency, EUR' }).click()
      await settled(page.getByRole('dialog', { name: 'Currency' }))
      return page
    },
    trail: group(LISBON.name, 'Add expense'),
  },
  {
    name: 'expense detail',
    reach: async (page) => {
      await seed(page, LISBON)
      await page.getByRole('link', { name: /Taxi to Alfama/ }).click()
      await expect(page.locator('h1')).toHaveText('Taxi to Alfama')
      return page
    },
    trail: group(LISBON.name, 'Taxi to Alfama'),
  },
  {
    name: 'edit expense',
    reach: async (page) => {
      await seed(page, LISBON)
      await page.getByRole('link', { name: /Taxi to Alfama/ }).click()
      await page.getByRole('button', { name: 'Edit', exact: true }).click()
      await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
      return page
    },
    trail: group(LISBON.name, 'Taxi to Alfama', 'Edit'),
  },
  {
    name: 'history',
    reach: async (page) => {
      const id = await seed(page, LISBON)
      await go(page, `/g/${id}/history`)
      await expect(page.locator('h1')).toHaveText('History')
      return page
    },
    trail: group(LISBON.name, 'History'),
  },
  {
    name: 'people',
    reach: async (page) => {
      const id = await seed(page, LISBON)
      await go(page, `/g/${id}/people`)
      await expect(page.locator('main li')).not.toHaveCount(0)
      return page
    },
    trail: group(LISBON.name, 'People'),
  },
  {
    name: 'a person’s sheet',
    reach: async (page) => {
      const id = await seed(page, LISBON)
      await go(page, `/g/${id}/people`)
      await page.locator('main li').filter({ hasText: 'Theo B.' }).getByRole('button').first().click()
      await settled(page.getByRole('dialog', { name: 'Theo B.' }))
      return page
    },
    trail: group(LISBON.name, 'People'),
  },
  {
    name: 'your own sheet',
    reach: async (page) => {
      const id = await seed(page, LISBON)
      await go(page, `/g/${id}/people`)
      await page.locator('main li').filter({ hasText: /^.You/ }).getByRole('button').first().click()
      await settled(page.getByRole('dialog', { name: 'You' }))
      return page
    },
    trail: group(LISBON.name, 'People'),
  },
  {
    name: 'settle up',
    reach: async (page) => {
      const id = await seed(page, SKI_HOUSE)
      await go(page, `/g/${id}/settle`)
      await expect(page.getByRole('button', { name: 'I’ve sent Nkem 22.20' })).toBeVisible()
      return page
    },
    trail: group(SKI_HOUSE.name, 'Settle up'),
    move: true,
  },
  {
    name: 'every position',
    reach: async (page) => {
      const id = await seed(page, SKI_HOUSE)
      await go(page, `/g/${id}/settle/positions`)
      await expect(page.locator('main')).toContainText('Nkem')
      return page
    },
    trail: group(SKI_HOUSE.name, 'Settle up', 'Every position'),
  },
  {
    name: 'join, the preview',
    reach: async (page, browser) => {
      await joinLink(page, browser)
      return page
    },
    trail: ['Tally', 'Join'],
  },
  {
    name: 'join, another name',
    reach: async (page, browser) => {
      await joinLink(page, browser)
      await page.getByRole('button', { name: 'Use a different name' }).click()
      await expect(page.locator('h1')).toHaveText('How should people see you?')
      return page
    },
    trail: ['Tally', 'Join'],
  },
  {
    name: 'join, waiting',
    reach: async (page, browser) => {
      await joinLink(page, browser)
      await page.getByRole('button', { name: 'Join as Theo B.' }).click()
      await expect(page.getByText('Your phone will finish joining by itself, and everything added for Theo will appear.')).toBeVisible({ timeout: 30_000 })
      return page
    },
    trail: ['Tally', 'Join'],
  },
  {
    name: 'open somewhere else',
    reach: async (page) => {
      const id = await seed(page, LISBON)
      const second = await page.context().newPage()
      await second.goto(`/g/${id}`)
      await expect(second.locator('h1')).toHaveText('Tally is open somewhere else')
      return second
    },
    trail: null,
  },
]

// Every check that reads off one screen as it stands.
async function audit(page: Page, screen: Screen) {
  await expectScreenAssertions(page)
  await expectActionRule(page, screen.move === true)
  const attend = screen.attend ?? 0
  expect(await darkCards(page), 'the dark card only where contested or at risk (07)').toEqual(Array(attend).fill('attend'))
  expect((await inkFillPixels(page)) > 0, '--ink fills only the dark card (07)').toBe(attend > 0)
  await expectUniformDigits(page)
  await expectKeyboardReachesAll(page)
  await expectEverythingInALandmark(page)
}

const desktop = (width: number) => ({ viewport: { width, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false })

test.describe('at phone size', () => {
  for (const screen of SCREENS) {
    test(screen.name, async ({ page, browser }) => {
      test.setTimeout(90_000)
      const shown = (await screen.reach(page, browser)) ?? page
      await audit(shown, screen)
    })
  }
})

test.describe('at 1440, with the breadcrumb (DESIGN §3 Width)', () => {
  test.use(desktop(1440))
  for (const screen of SCREENS) {
    test(screen.name, async ({ page, browser }) => {
      test.setTimeout(90_000)
      const shown = (await screen.reach(page, browser)) ?? page
      const nav = shown.getByRole('navigation', { name: 'Breadcrumb' })
      if (screen.trail === null) await expect(nav).toHaveCount(0)
      else {
        await expect(nav.locator('li > :last-child')).toHaveText([...screen.trail])
        await expect(nav.locator('[aria-current="page"]')).toHaveText(screen.trail.at(-1) ?? '')
      }
      await audit(shown, screen)
    })
  }
})

test.describe('with the webfonts blocked (DESIGN §7.4, §8)', () => {
  // The worker's precache would serve the fonts where the route cannot see them (WebKit).
  test.use({ serviceWorkers: 'block' })
  for (const screen of SCREENS) {
    test(screen.name, async ({ page, context, browser }) => {
      test.setTimeout(90_000)
      await context.route('**/*.woff2', (route) => route.abort())
      const shown = (await screen.reach(page, browser)) ?? page
      await expect(shown.locator('html')).toHaveAttribute('data-fonts', 'fallback')
      await expect(shown.locator('html')).toHaveCSS('font-kerning', 'none')
      await audit(shown, screen)
    })
  }
})

type Motion = { readonly on: string; readonly moves: string; readonly ms: number }

// Every animation that runs while `act` plays out: what it is on, what it moves, how long.
async function motionDuring(page: Page, act: () => Promise<void>): Promise<Motion[]> {
  await page.evaluate(() => {
    const seen = new Map<string, Motion>()
    ;(window as unknown as { motions: Map<string, Motion> }).motions = seen
    const until = performance.now() + 700
    const tick = () => {
      for (const a of document.getAnimations()) {
        const effect = a.effect as KeyframeEffect | null
        const target = effect?.target ?? null
        const moves =
          a instanceof CSSTransition
            ? a.transitionProperty
            : [...new Set((effect?.getKeyframes() ?? []).flatMap((k) => Object.keys(k)))].filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join(',')
        const on = target === null ? '?' : `${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ''}`
        seen.set(`${on} ${moves}`, { on, moves, ms: Number(effect?.getTiming().duration ?? 0) })
      }
      if (performance.now() < until) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await act()
  await page.waitForTimeout(800)
  return page.evaluate(() => [...(window as unknown as { motions: Map<string, Motion> }).motions.values()])
}

// What reduced motion allows (DESIGN §3 Motion): a crossfade of at most 120ms. Colour fades on
// release (120ms) are a press, not movement, and stay.
const CROSSFADE = /^(?:opacity|color|background-color|border(?:-(?:top|right|bottom|left))?-color|outline-color|fill)$/
const offReduced = (motions: Motion[]) => motions.filter((m) => !m.moves.split(',').every((p) => CROSSFADE.test(p.trim())) || m.ms > 120)

test.describe('under reduced motion (DESIGN §3 Motion)', () => {
  const moments: { name: string; reach: (page: Page) => Promise<void>; act: (page: Page) => Promise<void> }[] = [
    { name: 'the add form opens with its keypad', reach: (page) => seed(page, LISBON).then(() => undefined), act: (page) => page.getByRole('button', { name: 'Add', exact: true }).click() },
    { name: 'a sheet opens', reach: addForm, act: (page) => page.locator('main li button', { hasText: /^When/ }).click() },
    {
      name: 'a sheet closes',
      reach: async (page) => {
        await formRow(page, /^When/)
      },
      act: (page) => page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click(),
    },
    { name: 'the description puts the keypad away', reach: addForm, act: (page) => page.getByLabel('What was it for?').click() },
    {
      name: 'the amount brings it back',
      reach: async (page) => {
        await addForm(page)
        await page.getByLabel('What was it for?').click()
      },
      act: (page) => page.locator('[data-amount]').click(),
    },
    {
      name: 'the summary row opens',
      reach: (page) => seed(page, FOUR_DEBTS).then(() => undefined),
      act: (page) => page.locator('main [aria-expanded="false"]').first().click(),
    },
  ]
  for (const moment of moments) {
    test(`${moment.name}: nothing moves; anything that fades takes at most 120ms`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await moment.reach(page)
      expect(offReduced(await motionDuring(page, () => moment.act(page)))).toEqual([])
    })
  }

  // So the recorder is known to see motion: without the preference, the same moments move.
  test('without it, the sheet slides and the keypad slides, as recorded', async ({ page }) => {
    await seed(page, LISBON)
    const opening = await motionDuring(page, () => page.getByRole('button', { name: 'Add', exact: true }).click())
    expect(opening.map((m) => m.moves)).toContain('translate')
    const sheet = await motionDuring(page, () => page.locator('main li button', { hasText: /^When/ }).click())
    expect(offReduced(sheet).map((m) => `${m.on} ${m.moves} ${m.ms}`)).toEqual(expect.arrayContaining(['dialog translate 260']))
  })

  test('the amount caret is steady, and the sheet and keypad come to rest', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await addForm(page)
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    await page.locator('main li button', { hasText: /^When/ }).click()
    await settled(page.getByRole('dialog'))
  })
})

// 11-long-text: names give way first, with an ellipsis; amounts are never cut and never wrap;
// sentences wrap (DESIGN §3 Long content).
const ANNA = 'Anna-Katharina Oyelaran-Whitfield'
// Lines an element shows, against a one-line copy of itself.
const lineCount = (el: Element) => {
  const one = el.cloneNode(false) as HTMLElement
  one.textContent = 'A'
  el.parentElement?.append(one)
  const line = one.getBoundingClientRect().height
  one.remove()
  return Math.round(el.getBoundingClientRect().height / line)
}
const LONG = {
  name: 'The very long weekend away with everyone from the old flat, their partners and the dog',
  you: 'Aleks R.',
  others: [ANNA, 'Theo Bartholomew-Fitzgerald', 'Maya O.'],
  spends: [
    { amountMinor: 256900, paidBy: ANNA, among: ['Aleks R.', ANNA], description: 'The villa above the bay, with the boat and the cleaning at the end' },
    { amountMinor: 1003, paidBy: 'Aleks R.', description: 'Bread' },
  ],
}

test.describe('long content (11-long-text, DESIGN §3 Long content)', () => {
  const screens: { name: string; reach: (page: Page, id: string) => Promise<void> }[] = [
    { name: 'balance', reach: async () => {} },
    {
      name: 'group list',
      reach: async (page) => {
        await go(page, '/')
        await page.getByLabel(QUESTION).fill(ANNA)
        await page.getByRole('button', { name: `Continue as ${ANNA}` }).click()
        await expect(page.locator('h1')).toHaveText('Groups')
      },
    },
    {
      name: 'settle up',
      reach: async (page, id) => {
        await go(page, `/g/${id}/settle`)
        await expect(page.getByRole('button', { name: /^I’ve sent/ })).toBeVisible()
      },
    },
    {
      name: 'every position',
      reach: async (page, id) => {
        await go(page, `/g/${id}/settle/positions`)
        await expect(page.locator('main')).toContainText('Anna')
      },
    },
    {
      name: 'expense detail',
      reach: async (page) => {
        await page.getByRole('link', { name: /The villa/ }).click()
        await expect(page.locator('h1')).toContainText('The villa')
      },
    },
    { name: 'history', reach: (page, id) => go(page, `/g/${id}/history`) },
    { name: 'people', reach: (page, id) => go(page, `/g/${id}/people`) },
    {
      name: 'a person’s sheet',
      reach: async (page, id) => {
        await go(page, `/g/${id}/people`)
        await page.locator('main li').filter({ hasText: ANNA }).getByRole('button').first().click()
        await settled(page.getByRole('dialog', { name: ANNA }))
      },
    },
    {
      name: 'add expense, a cent left over',
      reach: async (page) => {
        await page.getByRole('button', { name: 'Add', exact: true }).click()
        await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
        for (const key of ['1', '0', '0', '0', '0', 'Decimal point', '0', '1']) await page.locator('[data-keypad]').getByRole('button', { name: key, exact: true }).click()
      },
    },
    {
      name: 'add expense, Paid by',
      reach: async (page) => {
        await page.getByRole('button', { name: 'Add', exact: true }).click()
        await page.locator('main li button', { hasText: /^Paid by/ }).click()
        await settled(page.getByRole('dialog'))
      },
    },
  ]
  for (const screen of screens) {
    test(screen.name, async ({ page }) => {
      const id = await seed(page, LONG)
      await screen.reach(page, id)
      await expectLongContentHolds(page)
      await expectScreenAssertions(page)
    })
  }

  test('the group name takes two lines, then an ellipsis', async ({ page }) => {
    await seed(page, LONG)
    const title = page.locator('h1')
    const lines = await title.evaluate(lineCount)
    expect(lines).toBe(2)
    expect(await title.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  })

  test('the leftover-cents sentence wraps, never cut', async ({ page }) => {
    await seed(page, LONG)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    for (const key of ['1', '0', '0', 'Decimal point', '0', '2']) await page.locator('[data-keypad]').getByRole('button', { name: key, exact: true }).click()
    const line = page.locator('p', { hasText: 'The extra' })
    await expect(line).toContainText('shares, one cent each.')
    const lines = await line.evaluate(lineCount)
    expect(lines).toBeGreaterThan(1)
    await expectLongContentHolds(page)
  })

  test('above 99,999.99 the hero steps down from Display to Move, grouped with commas', async ({ page }) => {
    await seed(page, { name: 'Boat', you: 'Aleks R.', others: [ANNA], spends: [{ amountMinor: 25_000_000, paidBy: ANNA, among: ['Aleks R.', ANNA], description: 'The boat' }] })
    const hero = page.locator('main').getByText('125,000.00', { exact: true }).first()
    await expect(hero).toHaveClass(/type-move/)
    await seed(page, { name: 'Bread', you: 'Aleks R.', others: [ANNA], spends: [{ amountMinor: 9_999_998, paidBy: ANNA, among: ['Aleks R.', ANNA], description: 'Bread' }] })
    await expect(page.locator('main').getByText('49,999.99', { exact: true }).first()).toHaveClass(/type-display/)
  })
})

// 11-interaction-states (DESIGN §3 States, Motion): each kind of control at rest, under the
// pointer and pressed. A state is a fill swap between tokens: no scale, no opacity, and the
// pressed fill is there at once (0ms in); only the release fades.
const hex = (h: string) => `rgb(${Number.parseInt(h.slice(1, 3), 16)}, ${Number.parseInt(h.slice(3, 5), 16)}, ${Number.parseInt(h.slice(5, 7), 16)})`
const FIELD = hex('#F2F4EF')
const SELECTED = hex('#DFE6D9')
const KEY_PRESSED = hex('#D6DDD1')
const [MOVE, MOVE_PRESSED, MOVE_HOVER] = TERRACOTTA

async function fill(target: Locator) {
  return target.evaluate((el) => {
    const s = getComputedStyle(el)
    return { bg: s.backgroundColor, scale: s.scale, transform: s.transform, opacity: s.opacity }
  })
}

test.describe('interaction states (11-interaction-states, DESIGN §3 States)', () => {
  test.use(desktop(1440))
  const kinds: { kind: string; reach: (page: Page) => Promise<void>; target: (page: Page) => Locator; rest: string; hover: string; pressed: string }[] = [
    { kind: 'money move', reach: (p) => seed(p, ONE_DEBT).then(() => undefined), target: (p) => p.getByRole('button', { name: 'Pay Theo 18.00' }), rest: MOVE ?? '', hover: MOVE_HOVER ?? '', pressed: MOVE_PRESSED ?? '' },
    { kind: 'confirm', reach: (p) => seed(p, LISBON).then(() => undefined), target: (p) => p.getByRole('button', { name: 'Add', exact: true }), rest: SURFACE, hover: FIELD, pressed: SELECTED },
    { kind: 'secondary', reach: (p) => seed(p, ONE_DEBT).then(() => undefined), target: (p) => p.getByRole('button', { name: 'Add', exact: true }), rest: SURFACE, hover: FIELD, pressed: SELECTED },
    { kind: 'row', reach: (p) => seed(p, LISBON).then(() => undefined), target: (p) => p.getByRole('link', { name: /Taxi to Alfama/ }), rest: 'rgba(0, 0, 0, 0)', hover: FIELD, pressed: SELECTED },
    { kind: 'keypad key', reach: addForm, target: (p) => p.locator('[data-keypad]').getByRole('button', { name: '5', exact: true }), rest: PAGE, hover: SELECTED, pressed: KEY_PRESSED },
  ]
  for (const k of kinds) {
    test(`${k.kind}: rest, hover and pressed are token fills; pressed at once; nothing scales or dims`, async ({ page }) => {
      await k.reach(page)
      const target = k.target(page)
      await page.mouse.move(0, 0)
      await expect.poll(async () => (await fill(target)).bg).toBe(k.rest)
      await target.hover()
      await expect.poll(async () => (await fill(target)).bg).toBe(k.hover)
      await page.mouse.down()
      // The next frame after touch-down, not after a transition.
      const pressed = await target.evaluate((el) => new Promise<string>((done) => requestAnimationFrame(() => done(getComputedStyle(el).backgroundColor))))
      const still = await fill(target)
      await page.mouse.move(0, 0)
      await page.mouse.up()
      // Released, it fades back over 120ms: the next frame is still on its way.
      const released = await target.evaluate((el) => new Promise<string>((done) => requestAnimationFrame(() => done(getComputedStyle(el).backgroundColor))))
      expect(pressed, 'the pressed fill, at once (DESIGN §3 Motion)').toBe(k.pressed)
      expect(released, 'the release fades (DESIGN §3 Motion)').not.toBe(k.rest)
      expect([still.scale, still.transform, still.opacity]).toEqual(['none', 'none', '1'])
    })
  }

  test('an inactive command: --inactive fill, --placeholder words, aria-disabled and still focusable; pointer and press change nothing', async ({ page }) => {
    await addForm(page)
    const command = page.getByRole('button', { name: 'Type an amount' })
    await expect(command).toHaveAttribute('aria-disabled', 'true')
    // Playwright counts aria-disabled as disabled; the property is what keeps it focusable.
    expect(await command.evaluate((el) => (el as HTMLButtonElement).disabled)).toBe(false)
    await expect(command).toHaveCSS('background-color', INACTIVE)
    await expect(command).toHaveCSS('color', PLACEHOLDER)
    await command.hover()
    await page.mouse.down()
    expect((await fill(command)).bg).toBe(INACTIVE)
    await page.mouse.up()
    await command.focus()
    await expect(command).toBeFocused()
  })

  test('a field: --line at rest, --key-pressed under the pointer, 1.5px --ink while typing', async ({ page }) => {
    await addForm(page)
    const box = page.locator('[data-field]').filter({ has: page.getByLabel('What was it for?') })
    await page.mouse.move(0, 0)
    await box.hover()
    await expect(box).toHaveCSS('border-top-color', KEY_PRESSED)
    await page.getByLabel('What was it for?').focus()
    await expect(box).toHaveCSS('border-top-color', INK)
  })
})

// Every control and the live region sit in a landmark: the main column, the breadcrumb, or
// an open sheet. Moving by landmarks never skips the next move.
async function expectEverythingInALandmark(page: Page) {
  const outside = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('a[href], button, input, textarea, [role="status"]')]
      .filter((el) => el.getClientRects().length > 0 && el.closest('[aria-hidden="true"]') === null)
      .filter((el) => el.closest('main, nav, dialog') === null)
      .map((el) => el.getAttribute('aria-label') ?? (el.textContent?.trim() || el.tagName)),
  )
  expect(outside, 'controls outside every landmark').toEqual([])
}

// The three core screens as a screen reader meets them: landmarks, headings, every control
// named, initials beside a name hidden, the figures read whole, the inactive command still
// there, the sync footer the one live region. A person's VoiceOver pass is noted separately.
test.describe('the accessibility tree of the three core screens', () => {
  test('group list', async ({ page }) => {
    await named(page)
    await seed(page, SQUARE_FOR_ME)
    await seed(page, ONE_DEBT)
    await go(page, '/')
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - main:
        - heading "Groups" [level=1]
        - link "New group"
        - heading "Needs you" [level=2]
        - list:
          - listitem:
            - link "Lisbon, March You pay Theo 18.00"
        - heading "Ticking along" [level=2]
        - list:
          - listitem:
            - link "Porto Inés pays you 103.90"
        - status
    `)
    await expectEverythingInALandmark(page)
  })

  test('balance', async ({ page }) => {
    await seed(page, ONE_DEBT)
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - main:
        - navigation:
          - link "Groups"
        - heading "Lisbon, March" [level=1]
        - link "You and three friends"
        - heading "Overall, you owe" [level=2]
        - img "18.00 euros"
        - heading "You owe" [level=2]
        - list:
          - listitem:
            - img "Theo B., you pay Theo 18.00"
        - heading "Recent" [level=2]
        - link "See all"
        - list:
          - listitem:
            - link "Taxi to Alfama Theo paid 36.00"
        - button "Add"
        - button "Pay Theo 18.00"
        - status: Up to date
    `)
    await expectEverythingInALandmark(page)
  })

  test('the plan and an expense: each figure and each row is one item', async ({ page }) => {
    const id = await seed(page, SKI_HOUSE)
    await go(page, `/g/${id}/settle`)
    await expect(page.getByRole('region', { name: 'Your move' }).getByRole('img', { name: '22.20 euros', exact: true })).toBeVisible()
    const others = page.getByRole('listitem').filter({ hasText: ' pays ' }).getByRole('img')
    await expect(others.first()).toHaveAccessibleName(/^\S+ pays \S+ [\d,]+\.\d\d$/)
    await seed(page, ONE_DEBT)
    await page.getByRole('link', { name: /Taxi to Alfama/ }).click()
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - heading "Taxi to Alfama" [level=1]
      - img "36.00 euros"
      - list:
        - listitem:
          - img /When, .+/
        - listitem:
          - img "Paid by, Theo"
        - listitem:
          - img /Split, Equally/
        - listitem:
          - img "Your share, 18.00"
    `)
  })

  test('add expense', async ({ page }) => {
    await addForm(page)
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - main:
        - button "Cancel"
        - heading "New expense" [level=1]
        - button "Currency, EUR"
        - button "Amount, 0.00 euros"
        - textbox "What was it for?"
        - list:
          - listitem:
            - button "When Today"
          - listitem:
            - button "Paid by You"
          - listitem:
            - button /Split Equally, all/
        - button "Type an amount" [disabled]
        - status
        - button "1"
        - button "Decimal point"
        - button "0"
        - button "Delete"
    `)
    await expectEverythingInALandmark(page)
  })
})
