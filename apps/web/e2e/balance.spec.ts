// The balance screen (05-balance-*) on live data, against DESIGN §5.
import { expect, type Page, test } from '@playwright/test'
import { darkCards, expectFocusRings, expectScreenAssertions, INK, moveElements, movePixels } from './assertions.ts'
import { EMPTY, FLAT, FOUR_DEBTS, LISBON, link, ONE_DEBT, ready, SKI_HOUSE, SQUARE, SQUARE_FOR_ME, seed } from './seed.ts'

const footer = '[data-sync-footer]'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const section = (page: Page, label: string) => page.locator('section', { has: page.getByRole('heading', { name: label, exact: true }) })

test.describe('the action rule (assertions 01–05)', () => {
  for (const [state, group, command] of [
    ['money only owed to me', SQUARE_FOR_ME, 'Add'],
    ['owing someone directly while owed overall (DESIGN §10.34)', LISBON, 'Add'],
    ['no expenses yet', EMPTY, 'Add the first expense'],
    ['everyone square', SQUARE, 'Add an expense'],
  ] as const) {
    test(`${state}: no money move, zero terracotta, Add alone and outlined`, async ({ page }) => {
      await seed(page, group)
      await expect(page.getByRole('button')).toHaveText([command])
      await expect(button(page, command)).toHaveCSS('border-top-color', INK)
      expect(await movePixels(page)).toBe(0)
      expect(await moveElements(page)).toEqual([])
    })
  }

  test('one debt: one washed row, and the button that pays it in the same words (01, 02, 04, 05)', async ({ page }) => {
    await seed(page, ONE_DEBT)
    await expect(button(page, 'Pay Theo 18.00')).toBeVisible()
    // The pixel count sees fill when there is some: a row and a button's worth.
    expect(await movePixels(page)).toBeGreaterThan(10_000)
    const painted = await moveElements(page)
    expect(painted.map((p) => p.tag).sort()).toEqual(['BUTTON', 'LI'])
    const row = painted.find((p) => p.fill === 'wash')?.text ?? ''
    expect(row).toBe('TTheo B.You owe Theo18.00')
    expect(painted.find((p) => p.fill === 'terracotta')?.text).toBe('Pay Theo 18.00')
    // Owed to me is never washed (05).
    expect(painted.some((p) => p.text.includes('Owes you'))).toBe(false)
    await expect(section(page, 'You owe')).toContainText('Your move')
  })

  test('two debts: one region of two rows; the button counts and sums them', async ({ page }) => {
    await seed(page, {
      ...ONE_DEBT,
      others: [...ONE_DEBT.others, 'Priya S.'],
      spends: [...ONE_DEBT.spends, { amountMinor: 12840, paidBy: 'Priya S.', among: ['Aleks R.', 'Priya S.'], description: 'Boat' }],
    })
    await expect(button(page, 'Settle 2 balances 82.20')).toBeVisible()
    const washed = (await moveElements(page)).filter((p) => p.fill === 'wash').map((p) => p.text)
    expect(washed).toEqual(['PPriya S.You owe Priya64.20', 'TTheo B.You owe Theo18.00'])
    await expect(section(page, 'You owe')).toContainText('Your two moves')
  })

  test('four debts: one summary row carries the wash; opened, the rows behind it stay neutral (03)', async ({ page }) => {
    await seed(page, FOUR_DEBTS)
    await expect(button(page, 'Settle 4 balances 97.20')).toBeVisible()
    const debts = section(page, 'Your debts')
    await expect(debts).toContainText('4 people')
    const washedText = async () => (await moveElements(page)).filter((p) => p.fill === 'wash').map((p) => p.text)
    expect(await washedText()).toEqual(['Settle 4 balancesYou owe each of them97.20'])

    const toggle = page.getByRole('button', { name: 'Show all 4: Priya, Theo, Jonas, Nkem' })
    const rows = debts.locator('[data-expand]')
    // Closed: no height, and out of the accessibility tree and the tab order.
    const closed = async () => {
      await expect.poll(async () => (await rows.boundingBox())?.height).toBe(0)
      await expect(rows.locator('[inert]')).toHaveCount(1)
    }
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await closed()
    await toggle.click()
    await expect(page.getByRole('button', { name: 'Fold into one row' })).toHaveAttribute('aria-expanded', 'true')
    for (const line of ['You owe Priya', 'You owe Theo', 'You owe Jonas', 'You owe Nkem']) await expect(debts.getByText(line)).toBeVisible()
    expect(await washedText()).toEqual(['Settle 4 balancesYou owe each of them97.20'])
    await page.getByRole('button', { name: 'Fold into one row' }).click()
    await closed()
  })

  test('the plan’s payment: one washed summary row for every balance it replaces; the rows behind it are direct and plain (DESIGN §10.34)', async ({ page }) => {
    await seed(page, SKI_HOUSE)
    await expect(button(page, 'Settle 5 balances 22.20')).toBeVisible()
    const debts = section(page, 'Your debts')
    await expect(debts).toContainText('5 people')
    const painted = async () => (await moveElements(page)).map((p) => [p.fill, p.text])
    expect(await painted()).toEqual([
      ['wash', 'Settle 5 balancesOne payment of 22.20 to Nkem clears all five22.20'],
      ['terracotta', 'Settle 5 balances 22.20'],
    ])
    // The people who owe me are behind the summary, not a second list.
    await expect(section(page, 'Owe you')).toHaveCount(0)
    await page.getByRole('button', { name: 'Show all 5: Priya, Theo, Inés, Maya, Jonas' }).click()
    await expect(debts.locator('[data-expand] li')).toHaveText([
      'PPriya S.You owe Priya64.20',
      'TTheo B.You owe Theo18.00',
      'IInés R.Owes you35.00',
      'MMaya O.Owes you15.00',
      'JJonas K.Owes you10.00',
    ])
    expect(await painted()).toHaveLength(2)
    await expect(page.getByRole('button', { name: 'Fold into one payment' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('the button and the summary row open the plan', async ({ page }) => {
    const id = await seed(page, SKI_HOUSE)
    await button(page, 'Settle 5 balances 22.20').click()
    await expect(page).toHaveURL(new RegExp(`/g/${id}/settle$`))
    await expect(page.locator('h1')).toHaveText('Settle up')
    await page.goBack()
    await page.getByRole('link', { name: /^Settle 5 balances/ }).click()
    await expect(page).toHaveURL(new RegExp(`/g/${id}/settle$`))
    await page.goBack()
    await seed(page, ONE_DEBT)
    await button(page, 'Pay Theo 18.00').click()
    await expect(page.locator('h1')).toHaveText('Settle up')
  })
})

test.describe('summary row motion (DESIGN §3 Motion)', () => {
  const timing = (page: Page) =>
    page.locator('[data-expand]').evaluate((track) => {
      const rows = getComputedStyle(track.firstElementChild as Element)
      const t = getComputedStyle(track)
      return { height: t.transitionProperty === 'none' ? 'cut' : t.transitionDuration, fade: rows.transitionDuration, after: rows.transitionDelay, opacity: rows.opacity }
    })

  test('opening: height 220ms, then the rows fade in over 150ms; they rest at opacity 1', async ({ page }) => {
    await seed(page, SKI_HOUSE)
    await page.getByRole('button', { name: /^Show all/ }).click()
    expect(await timing(page)).toMatchObject({ height: '0.22s', fade: '0.15s', after: '0.22s' })
    await expect.poll(async () => (await timing(page)).opacity).toBe('1')
  })

  test('reduced motion: the height cuts and the rows crossfade in 120ms', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await seed(page, SKI_HOUSE)
    await page.getByRole('button', { name: /^Show all/ }).click()
    expect(await timing(page)).toMatchObject({ height: 'cut', fade: '0.12s', after: '0s' })
    await expect.poll(async () => (await timing(page)).opacity).toBe('1')
  })
})

test.describe('every other assertion that reads off the screen, in each state', () => {
  for (const [state, group] of [
    ['one debt', ONE_DEBT],
    ['owing directly, owed overall', LISBON],
    ['four debts', FOUR_DEBTS],
    ['the plan’s payment, settled line', SKI_HOUSE],
    ['four who owe me, compact', FLAT],
    ['no expenses yet', EMPTY],
    ['everyone square', SQUARE],
  ] as const) {
    test(`${state}: 06, 08–11, 13–15, 20, 23, 25; no dark card (07)`, async ({ page }) => {
      await seed(page, group)
      await expect(page.locator(footer)).toBeVisible()
      await expectScreenAssertions(page)
      expect(await darkCards(page)).toEqual([])
    })
  }

  test('summary opened: the same checks hold on the rows it shows', async ({ page }) => {
    await seed(page, SKI_HOUSE)
    await page.getByRole('button', { name: /^Show all/ }).click()
    await expect(page.getByText('You owe Theo')).toBeVisible()
    await expectScreenAssertions(page)
  })
})

test.describe('keyboard focus (assertion 12)', () => {
  // See all and each Recent row open a screen, so they are controls too (07-expense-1, 05-history-1),
  // and so is the people line, which opens People (04-invite-1).
  test('one debt: back, People, See all, the Recent rows, Add, the money move', async ({ page }) => {
    await seed(page, ONE_DEBT)
    expect(await expectFocusRings(page, 8)).toEqual([
      'Groups',
      'MITYou and three friends',
      'See all',
      'TTaxi to AlfamaTheo paid36.00',
      'MCleaningMaya paid85.00',
      'IGroceriesInés paid207.80',
      'Add',
      'Pay Theo 18.00',
    ])
  })

  test('the plan’s payment: the summary row, which opens the plan, and its toggle are controls too', async ({ page }) => {
    await seed(page, SKI_HOUSE)
    expect(await expectFocusRings(page, 10)).toEqual([
      'Groups',
      'TPIM+4You and eight friends',
      'Settle 5 balancesOne payment of 22.20 to Nkem clears all five22.20',
      'Show all 5: Priya, Theo, Inés, Maya, Jonas',
      'See all',
      'NFirewoodNkem paid44.40',
      'YFuelYou paid20.00',
      'YSled hireYou paid30.00',
      'Add',
      'Settle 5 balances 22.20',
    ])
  })
})

test.describe('what the frames draw', () => {
  test('direction is a word on every row and in the hero (assertion 08)', async ({ page }) => {
    await seed(page, LISBON)
    await expect(page.locator('main section').first()).toHaveText('Overall, you’re owed€128.40')
    await expect(section(page, 'You owe').locator('li')).toHaveText(['TTheo B.You owe Theo18.00'])
    await expect(section(page, 'Owe you').locator('li')).toHaveText(['IInés R.Owes you103.90', 'MMaya O.Owes you42.50'])
  })

  test('Recent: the last three, who paid, newest first', async ({ page }) => {
    await seed(page, LISBON)
    await expect(section(page, 'Recent').locator('li')).toHaveText(['TTaxi to AlfamaTheo paid36.00', 'YCleaningYou paid85.00', 'YGroceriesYou paid207.80'])
  })

  test('the people with nothing between us fold into one line', async ({ page }) => {
    await seed(page, SKI_HOUSE)
    await expect(page.getByText('Sam, Nkem and Hanna: settled, nothing between you')).toBeVisible()
    await expect(page.locator('main section').first()).toHaveText('Overall, you owe€22.20')
  })

  test('four who owe me: one line each, the count beside the label', async ({ page }) => {
    await seed(page, FLAT)
    const owed = section(page, 'Owe you')
    await expect(owed).toContainText('4 people')
    await expect(owed.locator('li')).toHaveCount(4)
    for (const text of await owed.locator('li').allTextContents()) expect(text).toMatch(/^.+owes you40\.00$/)
  })

  test('no expenses yet: the empty state, no hero, Add the first expense', async ({ page }) => {
    await seed(page, EMPTY)
    await expect(page.getByRole('heading', { name: 'No expenses yet' })).toBeVisible()
    await expect(page.getByText('Add the first one. Everyone sees it on their own phone once they’re online.')).toBeVisible()
    await expect(page.getByText(/^Overall/)).toHaveCount(0)
    await button(page, 'Add the first expense').click()
    await expect(page).toHaveURL(/\/g\/[0-9a-f]+\/add$/)
  })

  test('everyone square: 0.00 and nothing owed either way', async ({ page }) => {
    await seed(page, SQUARE)
    await expect(page.locator('main section').first()).toHaveText('Everyone is square€0.00Nothing owed either way.')
  })

  for (const [members, circles, more, words] of [
    [4, 3, 0, 'You and three friends'],
    [5, 4, 0, 'You and four friends'],
    [6, 4, 1, 'You and five friends'],
    [9, 4, 4, 'You and eight friends'],
  ] as const) {
    test(`header, ${members} members: ${circles} circles${more ? ` and +${more}` : ''}, 30px, 12px initials`, async ({ page }) => {
      const names = ['Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Jonas K.', 'Sam W.', 'Nkem A.', 'Hanna L.']
      await seed(page, { name: 'Ski house, Jan', you: 'Aleks R.', others: names.slice(0, members - 1), spends: [] })
      const header = page.locator('header')
      await expect(header.getByText(words)).toBeVisible()
      const stack = header.locator('[data-initials]')
      await expect(stack).toHaveCount(circles)
      const order = await page.evaluate(async () => (await window.tally?.members())?.filter((m) => m.name !== 'Aleks R.').map((m) => m.name.slice(0, 1)) ?? [])
      await expect(stack).toHaveText(order.slice(0, circles))
      if (more > 0) await expect(header.getByText(`+${more}`, { exact: true })).toBeVisible()
      else await expect(header.getByText(/^\+\d/)).toHaveCount(0)
      for (const circle of await header.locator('[aria-hidden] > span').all()) {
        const box = await circle.boundingBox()
        expect([box?.width, box?.height]).toEqual([30, 30])
        await expect(circle).toHaveCSS('font-size', '12px')
      }
    })
  }

  test('a long name: Add becomes a plus, the name truncates, the amount stays whole (DESIGN §3 Long content)', async ({ page }) => {
    await seed(page, {
      name: 'Lisbon, March',
      you: 'Aleks R.',
      others: ['Anna-Katharina-Oyelaran-Whitfield'],
      spends: [{ amountMinor: 256900, paidBy: 'Anna-Katharina-Oyelaran-Whitfield', description: 'Villa' }],
    })
    const add = page.getByRole('button', { name: 'Add', exact: true })
    expect(await add.boundingBox()).toMatchObject({ width: 56, height: 56 })
    const move = page.getByRole('button', { name: /^Pay Anna/ })
    await expect(move).toContainText('1,284.50')
    const [words, figure] = await move.locator('span').evaluateAll((els) => els.slice(0, 2).map((el) => ({ cut: el.scrollWidth > el.clientWidth, text: el.textContent })))
    expect(words?.cut).toBe(true)
    expect(figure).toEqual({ cut: false, text: '1,284.50' })
  })
})

test.describe('sync footer from real sync (states 01, 02, 04)', () => {
  test('saved on this phone, held offline, then up to date; hollow until up to date', async ({ page, context }) => {
    const network = await link(context)
    await seed(page, LISBON)
    const dot = page.locator(`${footer} circle`)
    await expect(page.locator(footer)).toHaveText('Up to date')
    await expect(dot).toHaveAttribute('fill', 'currentColor')
    await network.cut()
    await expect(page.locator(footer)).toHaveText('Saved on this phone')
    await expect(dot).toHaveAttribute('fill', 'none')
    await page.evaluate(() => window.tally?.spend({ amountMinor: 1100, paidBy: 'Maya O.', description: 'Tram' }))
    await expect(page.locator(footer)).toHaveText('1 held offline')
    await expect(page.locator(`${footer} .type-figure-plain`)).toHaveText('1')
    network.restore()
    // Reconnecting waits out the backoff (ADR-0013): up to 30 s.
    await expect(page.locator(footer)).toHaveText('Up to date', { timeout: 45_000 })
  })
})

// Two phones in one group, through the real server.
async function twoPhones(browser: import('@playwright/test').Browser) {
  const aleks = await browser.newContext()
  const theo = await browser.newContext()
  const a = await aleks.newPage()
  const t = await theo.newPage()
  const aNet = await link(aleks)
  const tNet = await link(theo)
  await seed(a, { name: 'Lisbon, March', you: 'Aleks R.', others: ['Theo B.'], spends: [] })
  await expect(a.locator(footer)).toHaveText('Up to date')
  const invite = await a.evaluate(() => window.tally?.invite('Theo B.'))
  if (invite === undefined) throw new Error('no invite')
  // The server learns the invite from the record before anyone can redeem it (ADR-0019).
  await expect(a.locator(footer)).toHaveText('Up to date')
  await ready(t)
  expect(await t.evaluate((url) => window.tally?.join(url), invite)).toBe('joined')
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  return { a, t, aNet, tNet, close: async () => Promise.all([aleks.close(), theo.close()]) }
}

test('two profiles: an expense added offline on one arrives on the other after reconnecting', async ({ browser }) => {
  test.setTimeout(120_000)
  const { a, t, aNet, close } = await twoPhones(browser)
  await expect(t.getByText('No expenses yet')).toBeVisible()

  await aNet.cut()
  await expect(a.locator(footer)).toHaveText('Saved on this phone')
  await a.evaluate(() => window.tally?.spend({ amountMinor: 3600, paidBy: 'Aleks R.', description: 'Taxi to Alfama' }))
  await expect(a.locator(footer)).toHaveText('1 held offline')
  await expect(a.locator('main section').first()).toContainText('18.00')
  // Theo has not heard: still no expenses.
  await expect(t.getByText('No expenses yet')).toBeVisible()

  aNet.restore()
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: 45_000 })
  await expect(button(t, 'Pay Aleks 18.00')).toBeVisible()
  await expect(section(t, 'You owe').locator('li')).toHaveText(['AAleks R.You owe Aleks18.00'])
  await expect(t.locator('main section').first()).toContainText('Overall, you owe')
  await close()
})

test('two profiles: an expense changed on one and removed on the other, offline, is contested (assertion 07)', async ({ browser }) => {
  test.setTimeout(180_000)
  const { a, t, aNet, tNet, close } = await twoPhones(browser)
  await a.evaluate(() => window.tally?.spend({ amountMinor: 12000, paidBy: 'Aleks R.', description: 'Boat ticket' }))
  await expect(button(t, 'Pay Aleks 60.00')).toBeVisible({ timeout: 45_000 })

  await aNet.cut()
  await tNet.cut()
  await a.evaluate(() => window.tally?.change('Boat ticket', 15000))
  await t.evaluate(() => window.tally?.remove('Boat ticket'))
  aNet.restore()
  tNet.restore()

  // The sides are in dot order, the same on both phones; which comes first depends on the replica ids.
  const told = async (phone: Page, aleks: string, theo: string) => {
    const text = (await phone.locator('[data-attend] p').textContent()) ?? ''
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
    const tail = ', both offline. Balances below count it as 120.00 until someone chooses.'
    expect([`${cap(aleks)} and ${theo}${tail}`, `${cap(theo)} and ${aleks}${tail}`]).toContain(text)
  }
  for (const [phone, aleks, theo] of [
    [a, 'you changed it to 150.00', 'Theo removed it'],
    [t, 'Aleks changed it to 150.00', 'you removed it'],
  ] as const) {
    const card = phone.locator('[data-attend]')
    await expect(card).toBeVisible({ timeout: 45_000 })
    await expect(card.getByRole('heading')).toHaveText('Boat ticket has two versions')
    // Interim: the last state both had seen, 120.00 (ADR-0016).
    await told(phone, aleks, theo)
    expect(await darkCards(phone)).toEqual(['attend'])
    await expect(card.locator('.type-figure-inline')).toHaveText(['150.00', '120.00'])
    await expectScreenAssertions(phone)
  }
  // The dark card's ring is --page; the money move is still the only terracotta.
  expect(await expectFocusRings(t, 6)).toEqual(['Groups', 'AYou and one friend', 'Choose a version', 'See all', 'ABoat ticketAleks paid120.00', 'Add'])
  expect((await moveElements(t)).map((p) => p.text)).toEqual(['AAleks R.You owe Aleks60.00', 'Pay Aleks 60.00'])

  // On the list the group is the dark card and nothing else, though Theo owes there (DESIGN §10.19).
  // Joining answered first run's question (ADR-0007), so the list opens at once.
  await t.getByRole('link', { name: 'Groups' }).click()
  await expect(t.locator('h1')).toHaveText('Groups')
  const listed = t.locator('[data-attend]')
  await expect(listed.getByRole('heading')).toHaveText('Lisbon, March: Boat ticket has two versions')
  await expect(listed.locator('p')).toContainText(', both offline. It needs someone to choose.')
  expect(await darkCards(t)).toEqual(['attend'])
  expect(await moveElements(t)).toEqual([])
  await expect(t.locator('main li')).toHaveCount(0)
  await expectScreenAssertions(t)
  // One contested expense: the list's button opens its decision screen (owner, 2026-12-07).
  await t.getByRole('button', { name: 'Choose a version' }).click()
  await expect(t.locator('h1')).toHaveText('Two versions of Boat ticket need your decision')

  // 08-conflict-2-decision: the dark card heads it (07); the versions side by side at equal
  // size, from the same parts; confirm buttons of equal weight naming what each keeps; no
  // terracotta anywhere, as choosing is not a money move (01, 02, DESIGN §4).
  expect(await darkCards(t)).toEqual(['attend'])
  expect(await moveElements(t)).toEqual([])
  expect(await movePixels(t)).toBe(0)
  await expect(t.getByRole('region', { name: 'Before' })).toHaveText('Before Boat ticket · 120.00 · paid by AleksSplit between Aleks and you')
  const versions = t.locator('[data-version]')
  await expect(versions).toHaveCount(2)
  const boxes = await versions.evaluateAll((els) => els.map((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height, el.className]))
  expect(boxes[0]).toEqual(boxes[1])
  expect((await versions.allTextContents()).sort()).toEqual(['AAlekschanged it120.00 → 150.00Your share75.00', 'YYouremoved it120.00 → removedYour share0.00'])
  const keep = [button(t, 'Keep Aleks’s 150.00'), button(t, 'Keep my removal')]
  const looks = await Promise.all(keep.map((b) => b.evaluate((el) => [el.className, el.getBoundingClientRect().width, el.getBoundingClientRect().height])))
  expect(looks[0]).toEqual(looks[1])
  await expect(t.getByText('Everyone in the group will see the version you keep.')).toBeVisible()
  await expectScreenAssertions(t)

  // Its detail (07-expense-2): the dark card, no Edit or Remove (ADR-0016), and what happened
  // told by what each had seen, with no clock (assertions 07, 15).
  await a.getByRole('link', { name: /Boat ticket/ }).click()
  await expect(a.locator('h1')).toHaveText('Boat ticket')
  expect(await darkCards(a)).toEqual(['attend'])
  await expect(button(a, 'Edit')).toHaveCount(0)
  await expect(button(a, 'Remove')).toHaveCount(0)
  await expect(a.locator('[data-history] li p')).toHaveCount(3)
  expect((await a.locator('[data-history] li p').allTextContents()).sort()).toEqual([
    'Theo removed it, without seeing your change.',
    'You added this.',
    'You changed the amount from 120.00 to 150.00, without seeing Theo’s change.',
  ])
  await expectScreenAssertions(a)

  // Theo keeps Aleks's version: his phone lands on the expense, decided, with no dark card
  // (08-conflict-3-resolved). Aleks's phone, on the same expense, loses its dark card too.
  await keep[0]?.click()
  await expect(t.locator('h1')).toHaveText('Boat ticket')
  await expect(t.locator('main')).toContainText('150.00')
  expect(await darkCards(t)).toEqual([])
  await expect(t.locator('[data-history] li p').last()).toHaveText('You chose Aleks’s version.')
  await expect(a.locator('[data-history] li p').last()).toHaveText('Theo chose your version.', { timeout: 45_000 })
  expect(await darkCards(a)).toEqual([])
  await expect(button(a, 'Edit')).toBeVisible()
  await expectScreenAssertions(a)

  // Gone everywhere: both balances and both group lists. Theo now owes Aleks 75.00.
  for (const phone of [a, t]) {
    await phone.getByRole('link', { name: 'Lisbon, March' }).click()
    await expect(phone.locator('h1')).toHaveText('Lisbon, March')
    expect(await darkCards(phone)).toEqual([])
    await phone.getByRole('link', { name: 'Groups' }).click()
    // Aleks's phone was seeded at the console, so the list asks first run's question first.
    if (phone === a) {
      await phone.getByRole('textbox').fill('Aleks')
      await button(phone, 'Continue as Aleks').click()
    }
    await expect(phone.locator('h1')).toHaveText('Groups')
    await expect(phone.locator('[data-attend]')).toHaveCount(0)
  }
  await expect(t.locator('main')).toContainText('75.00')
  await close()
})

test('two profiles: an amount and a description changed offline merge, and each balance says so once (08-merged-no-clash)', async ({ browser }) => {
  test.setTimeout(180_000)
  const { a, t, aNet, tNet, close } = await twoPhones(browser)
  await a.evaluate(() => window.tally?.spend({ amountMinor: 12000, paidBy: 'Aleks R.', description: 'Boat ticket' }))
  await expect(button(t, 'Pay Aleks 60.00')).toBeVisible({ timeout: 45_000 })

  await aNet.cut()
  await tNet.cut()
  await a.evaluate(() => window.tally?.change('Boat ticket', 15000))
  await t.evaluate(() => window.tally?.retitle('Boat ticket', 'Ferry to Belém'))
  aNet.restore()
  tNet.restore()

  const told = (phone: Page) => phone.locator('main a[href$="/merged"]')
  for (const phone of [a, t]) {
    await expect(told(phone)).toBeVisible({ timeout: 45_000 })
    await expect(told(phone)).toContainText('Two edits to Ferry to Belém, both kept')
    await expect(told(phone)).toContainText('both edited it while offline, but they changed different things, so nothing needed choosing.')
    // Not contested: no dark card (07). The card carries no signal colour.
    expect(await darkCards(phone)).toEqual([])
    expect(await told(phone).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
    await expectScreenAssertions(phone)
  }
  await expect(button(t, 'Pay Aleks 75.00')).toBeVisible()

  // The receipt: the decision screen's geometry, no dark card, no terracotta, no buttons.
  await told(t).click()
  await expect(t.locator('h1')).toHaveText('Two edits to Ferry to Belém, both kept')
  expect(await darkCards(t)).toEqual([])
  expect(await moveElements(t)).toEqual([])
  expect(await movePixels(t)).toBe(0)
  await expect(t.locator('main button')).toHaveCount(0)
  await expect(t.getByRole('region', { name: 'Before' })).toHaveText('Before Boat ticket · 120.00 · paid by AleksSplit between Aleks and you')
  const versions = t.locator('[data-version]')
  await expect(versions).toHaveCount(2)
  const boxes = await versions.evaluateAll((els) => els.map((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height]))
  expect(boxes[0]).toEqual(boxes[1])
  await expect(t.getByRole('region', { name: 'Now' })).toHaveText('NowFerry to Belém150.00Your share is 75.00')
  await expectScreenAssertions(t)

  // Told once: back on the balance, the card is gone.
  await t.getByRole('link', { name: 'Lisbon, March' }).click()
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  await expect(told(t)).toHaveCount(0)
  await close()
})

test('two profiles: what the balance says once survives a reload, neither lost nor repeated (DESIGN §10.42, 04-join-4)', async ({ browser }) => {
  test.setTimeout(180_000)
  const { a, t, aNet, tNet, close } = await twoPhones(browser)
  const joined = t.getByText(/^You joined as Theo B\./)
  await expect(joined).toBeVisible()
  await a.evaluate(() => window.tally?.spend({ amountMinor: 12000, paidBy: 'Aleks R.', description: 'Boat ticket' }))
  await expect(button(t, 'Pay Aleks 60.00')).toBeVisible({ timeout: 45_000 })

  await aNet.cut()
  await tNet.cut()
  await a.evaluate(() => window.tally?.change('Boat ticket', 15000))
  await t.evaluate(() => window.tally?.retitle('Boat ticket', 'Ferry to Belém'))
  // Theo waits on the group list, where nothing is told; the merge arrives there.
  await t.getByRole('link', { name: 'Groups' }).click()
  await expect(t.locator('h1')).toHaveText('Groups')
  aNet.restore()
  tNet.restore()
  await expect(t.locator('main')).toContainText('75.00', { timeout: 45_000 })

  // Not lost: after a reload, the balance still tells it. The joined note, said before, is not repeated.
  const told = t.locator('main a[href$="/merged"]')
  await t.reload()
  await t.getByRole('link', { name: /Lisbon, March/ }).click()
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  await expect(told).toContainText('Two edits to Ferry to Belém, both kept')
  await expect(joined).toHaveCount(0)

  // Not repeated: told once, across a reload too.
  await t.reload()
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  await expect(button(t, 'Pay Aleks 75.00')).toBeVisible()
  await expect(told).toHaveCount(0)
  await expect(joined).toHaveCount(0)
  await close()
})

test('three profiles: a phone that joins a group with a merge in its past is told nothing of it (DESIGN §10.42)', async ({ browser }) => {
  test.setTimeout(180_000)
  const { a, t, aNet, tNet, close } = await twoPhones(browser)
  await a.evaluate(() => window.tally?.spend({ amountMinor: 12000, paidBy: 'Aleks R.', description: 'Boat ticket' }))
  await expect(button(t, 'Pay Aleks 60.00')).toBeVisible({ timeout: 45_000 })
  await aNet.cut()
  await tNet.cut()
  await a.evaluate(() => window.tally?.change('Boat ticket', 15000))
  await t.evaluate(() => window.tally?.retitle('Boat ticket', 'Ferry to Belém'))
  aNet.restore()
  tNet.restore()
  await expect(a.locator('main a[href$="/merged"]')).toBeVisible({ timeout: 45_000 })
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: 45_000 })

  await a.evaluate(() => window.tally?.member('Maya O.'))
  const invite = await a.evaluate(() => window.tally?.invite('Maya O.'))
  if (invite === undefined) throw new Error('no invite')
  await expect(a.locator(footer)).toHaveText('Up to date', { timeout: 45_000 })
  const maya = await browser.newContext()
  const m = await maya.newPage()
  await ready(m)
  expect(await m.evaluate((url) => window.tally?.join(url), invite)).toBe('joined')
  await expect(m.locator('h1')).toHaveText('Lisbon, March')
  await expect(section(m, 'Recent').getByRole('link', { name: /Ferry to Belém/ })).toBeVisible({ timeout: 45_000 })
  await expect(m.locator('main a[href$="/merged"]')).toHaveCount(0)
  await m.reload()
  await expect(section(m, 'Recent').getByRole('link', { name: /Ferry to Belém/ })).toBeVisible()
  await expect(m.locator('main a[href$="/merged"]')).toHaveCount(0)
  await maya.close()
  await close()
})

test('a long owed-to-you list shows the five largest, then "N more" opens the rest in place (DESIGN §3 Lists)', async ({ page }) => {
  const others = ['Ana B.', 'Ben C.', 'Cleo D.', 'Dev E.', 'Eli F.', 'Fay G.', 'Gus H.']
  await seed(page, { name: 'Flat 9', you: 'Aleks R.', others, spends: others.map((who, i) => ({ amountMinor: 1000 * (i + 1) * 2, paidBy: 'Aleks R.', among: ['Aleks R.', who], description: `Thing ${i}` })) })
  const owed = section(page, 'Owe you')
  // The rows before the fold; the rest sit in the closed, inert expansion.
  const shown = owed.locator('ul').first().locator('li')
  await expect(shown).toHaveCount(5)
  await expect(shown.first()).toContainText('Gus H.')
  await expect(shown.last()).toContainText('Cleo D.')
  const more = owed.getByRole('button', { name: '2 more' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(owed.getByText('Ben C.')).toBeVisible()
  await expect(owed.getByText('Ana B.')).toBeVisible()
  // The fifth row keeps its hairline across the join (DESIGN §3 Lists).
  await expect(owed.locator('li').nth(4)).toHaveCSS('border-bottom-width', '1px')
  await expectScreenAssertions(page)
})
