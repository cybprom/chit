// Opening a row and arrivals (DESIGN §3 Motion 5 and 6, ADR-0025): a name grows into its
// screen's title and back, and a row from another phone opens at its own place in Recent.
import { type Browser, expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { motionDuring, offReduced, played, slowed } from './motion.ts'
import { LISBON, seed, SQUARE, twoPhones } from './seed.ts'
import { boxOf, tap, tapNow } from './touch.ts'

const SLOW = 60
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const near = (is: number, should: number, what = '') => expect(Math.abs(is - should), `${what} ${is} is not ${should}`).toBeLessThanOrEqual(1)
const row = (page: Page, name: string) => page.locator('main li').filter({ hasText: name })
const named = (page: Page, name: string) => row(page, name).locator('[data-name]')
const finish = (page: Page) =>
  page.evaluate(() => {
    for (const a of document.getAnimations()) if (!(a instanceof CSSTransition)) a.finish()
  })
const captured = (page: Page) =>
  page.evaluate(() => [...new Set(document.getAnimations().flatMap((a) => (a.effect as KeyframeEffect).pseudoElement?.match(/^::view-transition-group\((.*)\)$/)?.[1] ?? []))].sort())
const over = (page: Page) => expect.poll(() => captured(page)).toEqual([])
const screens = async (page: Page) => (await played(page)).filter((p) => p.kind === 'screen')

type Part = { x: number; y: number; width: number; height: number; clip: string; now: number[]; old: number }
// Where a captured part is, `at` from 0 to 1 of the way; `now` is the new words' matrix, `old` how much of the old is seen.
const look = (page: Page, name: string, at: number): Promise<Part> =>
  page.evaluate(([name, at]) => {
    for (const a of document.getAnimations()) {
      if (a instanceof CSSTransition) continue
      a.pause()
      a.currentTime = Number(a.effect?.getTiming().duration) * at
    }
    const style = (part: string) => getComputedStyle(document.documentElement, `::view-transition-${part}(${name})`)
    const m = new DOMMatrixReadOnly(style('new').transform)
    const group = style('group')
    const at0 = new DOMMatrixReadOnly(group.transform)
    return { x: at0.e, y: at0.f, width: Number.parseFloat(group.width), height: Number.parseFloat(group.height), clip: group.clipPath, now: [m.a, m.b, m.c, m.d, m.e, m.f], old: Number(style('old').opacity) }
  }, [name, at] as const)
const at = (part: Part, box: { x: number; y: number; width: number; height: number }) => {
  for (const side of ['x', 'y', 'width', 'height'] as const) near(part[side], box[side], side)
}

// First run named and the group list on screen.
async function groupsList(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Groups' }).first().click()
  await page.getByRole('textbox').fill('Aleks')
  await button(page, 'Continue as Aleks').click()
  await expect(page.locator('h1')).toHaveText('Groups')
}

// A seeded balance at rest, then everything slow.
async function balance(page: Page, group: Parameters<typeof seed>[1] = LISBON): Promise<string> {
  // Tall enough for every row, so a click never scrolls to one first.
  await page.setViewportSize({ width: 412, height: 915 })
  const id = await seed(page, group)
  await finish(page)
  await played(page)
  return id
}

test.describe('opening a row', () => {
  test('a group’s name grows into the title, and the back link and the browser’s back reverse it', async ({ page }) => {
    await slowed(page, SLOW)
    await balance(page)
    await groupsList(page)
    const from = await boxOf(named(page, 'Lisbon, March'))
    await row(page, 'Lisbon, March').getByRole('link').click()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect.poll(() => captured(page), 'only the name').toEqual(['name'])
    const title = await boxOf(page.locator('h1'))
    at(await look(page, 'name', 0), from)
    at(await look(page, 'name', 1), title)
    await finish(page)
    await over(page)
    expect(await page.evaluate(() => document.querySelectorAll('[style*="view-transition"]').length)).toBe(0)

    for (const back of [() => page.getByRole('link', { name: 'Groups' }).first().click(), () => page.goBack()]) {
      await back()
      await expect(page.locator('h1')).toHaveText('Groups')
      await expect.poll(() => captured(page)).toEqual(['name'])
      at(await look(page, 'name', 0), title)
      at(await look(page, 'name', 1), from)
      await finish(page)
      await over(page)
      await row(page, 'Lisbon, March').getByRole('link').click()
      await expect.poll(() => captured(page)).toEqual(['name'])
      await finish(page)
      await over(page)
    }
  })

  test('an expense’s name and amount grow into its detail, and back', async ({ page }) => {
    await slowed(page, SLOW)
    await balance(page)
    const from = { name: await boxOf(named(page, 'Cleaning')), amount: await boxOf(row(page, 'Cleaning').locator('[data-amount]')) }
    await row(page, 'Cleaning').getByRole('link').click()
    await expect(page.locator('h1')).toHaveText('Cleaning')
    await expect.poll(() => captured(page)).toEqual(['amount', 'name'])
    const to = { name: await boxOf(page.locator('h1')), amount: await boxOf(page.locator('[data-figure]')) }
    for (const part of ['name', 'amount'] as const) {
      at(await look(page, part, 0), from[part])
      at(await look(page, part, 1), to[part])
    }
    // The figure is as long as the one it grows from, so no digit is seen to move at the start.
    const { now, old } = await look(page, 'amount', 0)
    near((now[0] ?? 0) * to.amount.width, from.amount.width)
    expect(old, 'never two figures').toBe(0)
    await finish(page)
    await over(page)
    await page.getByRole('link', { name: 'Lisbon, March' }).first().click()
    await expect.poll(() => captured(page)).toEqual(['amount', 'name'])
    for (const part of ['name', 'amount'] as const) at(await look(page, part, 1), from[part])
  })

  const LONG = 'Anna-Katharina and Bartholomew’s unreasonably long weekend in the Alentejo, with everyone'
  test('a long name keeps its shape: never stretched, its first line held, the rest uncovered', async ({ page }) => {
    await slowed(page, SLOW)
    await balance(page, { ...LISBON, name: LONG, spends: [{ amountMinor: 12488050, paidBy: 'Aleks R.', description: LONG }] })
    const check = async (parts: string[], grows: boolean) => {
      await expect.poll(() => captured(page)).toEqual(parts)
      for (const name of parts) {
        for (const t of [0, 0.1, 0.3, 0.6, 1]) {
          const { now: [a, b, c, d], old } = await look(page, name, t)
          expect([b, c]).toEqual([0, 0])
          expect(Math.abs((a ?? 0) - (d ?? 1)), 'as wide as it is tall').toBeLessThan(0.001)
          expect(old, 'never two sets of words').toBe(0)
        }
        const [first, last] = [await look(page, name, 0), await look(page, name, 1)]
        expect((first.now[0] ?? 1) < 1).toBe(grows)
        expect(last.now.map((x) => Math.round(x * 1000) / 1000)).toEqual([1, 0, 0, 1, 0, 0])
      }
      await finish(page)
      await over(page)
    }
    const lines = (target: Locator) => target.evaluate((el) => el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).fontSize))
    expect(await lines(named(page, LONG))).toBeLessThan(1.6)
    // How far down its box the first line starts.
    const down = (target: Locator) =>
      target.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return (range.getClientRects()[0]?.top ?? 0) - el.getBoundingClientRect().top
      })
    const inRow = await down(named(page, LONG))
    await row(page, LONG).getByRole('link').click()
    await expect(button(page, 'Edit')).toBeVisible()
    expect(await lines(page.locator('h1')), 'the title wraps').toBeGreaterThan(2)
    await expect.poll(() => captured(page)).toEqual(['amount', 'name'])
    const { now } = await look(page, 'name', 0)
    const held = (now[5] ?? 0) + (await down(page.locator('h1'))) * (now[0] ?? 1)
    expect(Math.abs(held - inRow), 'the first line starts where it was').toBeLessThan(0.1)
    await check(['amount', 'name'], true)
    await page.goBack()
    await check(['amount', 'name'], false)
    await groupsList(page)
    await over(page)
    await row(page, LONG).getByRole('link').click()
    await check(['name'], true)
  })

  test('a name half under the actions is drawn no further than the scroller shows it', async ({ page }) => {
    await slowed(page, SLOW)
    await balance(page)
    await page.setViewportSize({ width: 412, height: 520 })
    const name = named(page, 'Cleaning')
    const hidden = async (by: number) =>
      name.evaluate(async (el, by) => {
        const scroller = el.closest('[data-scroller]')
        if (scroller === null) return 0
        const under = () => el.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom
        scroller.scrollTop += under() - by
        return under()
      }, by)
    const under = await hidden(8)
    near(under, 8)
    await name.evaluate((el) => el.closest('a')?.click())
    await expect.poll(() => captured(page)).toEqual(['amount', 'name'])
    near(Number(/^inset\(\S+ \S+ ([\d.]+)px/.exec((await look(page, 'name', 0)).clip)?.[1]), under, 'cut at the bottom')
  })

  test('a tap in the middle does its job, two quick taps land on the second screen, and a mouse works too', async ({ page }) => {
    await slowed(page, SLOW)
    await balance(page)
    await groupsList(page)
    const group = row(page, 'Lisbon, March').getByRole('link')
    const back = page.getByRole('link', { name: 'Groups' }).first()
    await tapNow(page, group)
    await expect.poll(() => captured(page)).toEqual(['name'])
    const theLink = await back.evaluate((el) => {
      const b = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    })
    expect(theLink, 'live under the motion').toBe(true)
    await tapNow(page, button(page, 'Add'))
    await expect(page.locator('[data-keypad]')).toBeVisible()
    await over(page)
    await page.goBack()
    await tapNow(page, back)
    await expect(page.locator('h1')).toHaveText('Groups')
    await finish(page)
    await over(page)

    // Two taps as fast as they can be given: the group, then an expense in it.
    await tapNow(page, group)
    await tapNow(page, row(page, 'Cleaning').getByRole('link'))
    await expect(page.locator('h1')).toHaveText('Cleaning')
    await expect(button(page, 'Edit')).toBeVisible()

    // Going back, the name lands inside a link, which a mouse must still find.
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect.poll(() => captured(page)).toEqual(['amount', 'name'])
    const box = await boxOf(named(page, 'Cleaning'))
    await page.mouse.click(box.x + 20, box.y + box.height / 2)
    await expect(page.locator('h1')).toHaveText('Cleaning')
  })

  test('two rows tapped in one frame: the second opens, and nothing is left running', async ({ page }) => {
    await slowed(page, SLOW)
    await balance(page)
    await page.evaluate(() => {
      const links = [...document.querySelectorAll<HTMLElement>('main li a')]
      links[0]?.click()
      links[1]?.click()
    })
    await expect(page.locator('h1')).toHaveText('Cleaning')
    await page.waitForTimeout(200)
    await expect(page.locator('h1')).toHaveText('Cleaning')
    expect(await captured(page)).toEqual([])
    expect(await page.evaluate(() => document.querySelectorAll('[style*="view-transition"]').length)).toBe(0)
  })

  test('nothing runs when the phone has drawn its own back-swipe', async ({ page }) => {
    await page.addInitScript(() =>
      addEventListener('popstate', (event) => {
        if ((window as unknown as { swiped?: boolean }).swiped === true) Object.defineProperty(event, 'hasUAVisualTransition', { value: true })
      }, { capture: true }),
    )
    await slowed(page, SLOW)
    await balance(page)
    await row(page, 'Cleaning').getByRole('link').click()
    await expect.poll(() => captured(page)).toEqual(['amount', 'name'])
    await played(page)
    // In the middle of ours, which ends with it.
    await page.evaluate(() => {
      ;(window as unknown as { swiped: boolean }).swiped = true
    })
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await over(page)
    await page.waitForTimeout(200)
    expect(await screens(page)).toEqual([])
  })

  test('nothing runs on opening an address, on reload, between other screens, or back to a row that has gone', async ({ page }) => {
    await slowed(page, SLOW)
    const id = await balance(page)
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await page.getByRole('link', { name: 'See all' }).click()
    await expect(page.locator('h1')).toHaveText('History')
    await page.getByRole('link', { name: /Cleaning/ }).click()
    await expect(page.locator('h1')).toHaveText('Cleaning')
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('History')
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await page.waitForTimeout(200)
    expect(await screens(page)).toEqual([])

    await row(page, 'Cleaning').getByRole('link').click()
    await expect(page.locator('h1')).toHaveText('Cleaning')
    await button(page, 'Remove').click()
    await expect(button(page, 'Put it back')).toBeVisible()
    await played(page)
    await page.getByRole('link', { name: 'Lisbon, March' }).first().click()
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect(row(page, 'Cleaning')).toHaveCount(0)
    await page.waitForTimeout(200)
    expect(await captured(page)).toEqual([])
    expect(await screens(page)).toEqual([])
    expect(page.url()).toContain(id)
  })

  test('back to a row that is folded away: it cuts', async ({ page }) => {
    await slowed(page, SLOW)
    await balance(page, SQUARE)
    await groupsList(page)
    await page.getByRole('button', { expanded: false }).click()
    await played(page)
    await expect(page.locator('[data-expand] > div')).toHaveCSS('opacity', '1')
    await tap(page, row(page, 'Porto').getByRole('link'))
    await expect(page.locator('h1')).toHaveText('Porto')
    await expect.poll(() => captured(page)).toEqual(['name'])
    await finish(page)
    await over(page)
    await played(page)
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('Groups')
    await page.waitForTimeout(200)
    expect(await screens(page)).toEqual([])
  })

  test('reduced motion: it cuts', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await slowed(page, 1)
    await balance(page)
    const motions = await motionDuring(page, async () => {
      await row(page, 'Cleaning').getByRole('link').click()
      await expect(page.locator('h1')).toHaveText('Cleaning')
      await page.goBack()
      await expect(page.locator('h1')).toHaveText('Lisbon, March')
    })
    expect(offReduced(motions)).toEqual([])
    expect(await played(page)).toEqual([])
  })
})

test.describe('arrivals', () => {
  const footer = (page: Page) => page.locator('[data-sync-footer]')
  const recent = (page: Page) => page.locator('section', { has: page.getByRole('heading', { name: 'Recent' }) }).locator('ul')
  const rows = (page: Page) => recent(page).locator('[data-name]')
  const spend = (page: Page, description: string, amountMinor = 1000) =>
    page.evaluate(([description, amountMinor]) => window.chit?.spend({ amountMinor, paidBy: 'Theo B.', description }), [description, amountMinor] as const)
  const change = (page: Page, description: string, amountMinor: number) => page.evaluate(([d, n]) => window.chit?.change(d, n), [description, amountMinor] as const)
  const synced = { timeout: 45_000 }

  // Aleks's phone, slowed, with `shared` in Recent, at rest and up to date.
  async function phones(browser: Browser, shared: readonly string[], times = SLOW) {
    const p = await twoPhones(browser)
    await slowed(p.a, times)
    await p.a.reload()
    await p.a.waitForFunction(() => window.chit !== undefined)
    for (const what of shared) await spend(p.a, what)
    // The last three, newest first: a count alone is met before the last one has crossed.
    for (const page of [p.a, p.t]) await expect(rows(page)).toHaveText([...shared].reverse().slice(0, 3), synced)
    await expect(footer(p.a)).toHaveText('Up to date', synced)
    await finish(p.a)
    await played(p.a)
    return p
  }
  // Every opening at `at` of its way: the list's box, and each row's place and the part of it that shows.
  const hold = (page: Page, at: number) =>
    recent(page).evaluate((list, at) => {
      for (const a of list.getAnimations({ subtree: true })) {
        if (a instanceof CSSTransition) continue
        a.pause()
        a.currentTime = Number(a.effect?.getTiming().duration) * at
      }
      const box = list.getBoundingClientRect()
      return {
        height: box.height,
        rows: [...list.children].map((row) => {
          const r = row.getBoundingClientRect()
          const cut = Number(/^inset\(([\d.]+)px/.exec(getComputedStyle(row).clipPath)?.[1] ?? 0)
          return { top: r.top - box.top + cut, shown: r.height - cut, full: r.height }
        }),
      }
    }, at)
  const opened = async (page: Page) => (await played(page)).filter((p) => p.kind === 'row').map((p) => p.now)

  test('a row from another phone opens its height at the top, and pushes the rest down', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await phones(browser, ['Boat', 'Bread'])
    await spend(t, 'Taxi')
    await expect(rows(a)).toHaveText(['Taxi', 'Bread', 'Boat'], synced)
    expect((await played(a)).filter((p) => p.kind === 'row' || p.kind === 'list').map((p) => p.kind).sort()).toEqual(['list', 'row'])
    const [start, middle, end] = [await hold(a, 0), await hold(a, 0.2), await hold(a, 1)]
    const h = end.rows[0]?.full ?? 0
    expect(h).toBeGreaterThan(40)
    near(start.rows[0]?.shown ?? -1, 0)
    near(start.rows[1]?.top ?? -1, 0, 'the row below starts where it was')
    near(end.height - start.height, h, 'the list grows by the row')
    for (const { rows, height } of [start, middle, end]) {
      near(rows[1]?.top ?? -1, rows[0]?.shown ?? 0, 'no gap and no overlap')
      near(rows[2]?.top ?? -1, (rows[1]?.top ?? 0) + (rows[1]?.full ?? 0))
      near(height, (rows[2]?.top ?? 0) + (rows[2]?.full ?? 0))
    }
    expect(middle.rows[0]?.shown).toBeGreaterThan(h * 0.3)
    expect(middle.rows[0]?.shown).toBeLessThan(h * 0.8)
    await finish(a)
    await expect.poll(() => recent(a).evaluate((list) => list.getAnimations({ subtree: true }).length)).toBe(0)
    await close()
  })

  test('one added offline opens in the middle and pushes the last out; an older one does not appear', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, t, aNet, tNet, close } = await phones(browser, ['Boat', 'Bread'])
    await aNet.cut()
    await tNet.cut()
    // Each change moves a phone's causal clock on by one: Theo's is added between Aleks's two.
    await spend(a, 'Milk')
    await change(a, 'Milk', 1100)
    await spend(a, 'Eggs')
    await change(t, 'Boat', 1200)
    await spend(t, 'Taxi')
    await expect(rows(a)).toHaveText(['Eggs', 'Milk', 'Bread'])
    await finish(a)
    const before = await hold(a, 1)
    await played(a)
    aNet.restore()
    tNet.restore()
    await expect(rows(a)).toHaveText(['Eggs', 'Taxi', 'Milk'], synced)
    expect(await opened(a)).toEqual([expect.stringContaining('Taxi')])
    const [start, end] = [await hold(a, 0), await hold(a, 1)]
    near(start.height, before.height, 'as tall as it was')
    near(end.height, before.height)
    near(start.rows[0]?.top ?? -1, 0)
    near(start.rows[2]?.top ?? -1, before.rows[1]?.top ?? 0, 'Milk starts where it was')
    await finish(a)

    await tNet.cut()
    await spend(t, 'Late')
    await finish(a)
    await played(a)
    // One more than Recent shows: the first could tie with Late, and a tie falls either way.
    for (const what of ['Zero', 'One', 'Two', 'Three']) {
      await spend(a, what)
      await change(a, what, 1300)
    }
    await finish(a)
    await played(a)
    const total = a.locator('main section').first().locator('[role]')
    const was = await total.textContent()
    tNet.restore()
    await expect(total).not.toHaveText(was ?? '', synced)
    await expect(rows(a)).toHaveText(['Three', 'Two', 'One'])
    expect(await opened(a)).toEqual([])
    await close()
  })

  test('what arrives together moves together, the first of all included; nothing plays for what came while another screen showed', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, t, tNet, close } = await phones(browser, [])
    await tNet.cut()
    await spend(t, 'Taxi')
    await spend(t, 'Bread')
    tNet.restore()
    await expect(rows(a)).toHaveText(['Bread', 'Taxi'], synced)
    expect(await opened(a)).toHaveLength(2)
    const times = await recent(a).evaluate((list) => list.getAnimations({ subtree: true }).map((x) => x.startTime))
    expect(times).toHaveLength(3)
    expect(new Set(times).size, 'one start').toBe(1)
    const start = await hold(a, 0)
    near(start.height, 0)
    await finish(a)

    await a.getByRole('link', { name: 'See all' }).click()
    await expect(a.locator('h1')).toHaveText('History')
    await spend(t, 'Boat')
    await expect(a.locator('main')).toContainText('Boat', synced)
    await played(a)
    await a.goBack()
    await expect(rows(a)).toHaveText(['Boat', 'Bread', 'Taxi'])
    await a.waitForTimeout(200)
    expect(await opened(a)).toEqual([])
    await a.reload()
    await expect(rows(a)).toHaveText(['Boat', 'Bread', 'Taxi'])
    await a.waitForTimeout(200)
    expect(await opened(a)).toEqual([])
    await close()
  })

  test('another that arrives in the middle goes on from what is showing', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await phones(browser, ['Boat'])
    await spend(t, 'Taxi')
    await expect(rows(a)).toHaveText(['Taxi', 'Boat'], synced)
    const middle = await hold(a, 0.2)
    await spend(t, 'Bread')
    await expect(rows(a)).toHaveText(['Bread', 'Taxi', 'Boat'], synced)
    const next = await recent(a).evaluate((list) => {
      for (const x of list.getAnimations({ subtree: true })) x.pause()
      const own = list.getAnimations()[0]
      if (own) own.currentTime = 0
      return list.getBoundingClientRect().height
    })
    near(next, middle.height, 'the list')
    await finish(a)
    const end = await hold(a, 1)
    near(end.height, end.rows.reduce((sum, x) => sum + x.full, 0))
    await close()
  })

  // The finger itself: Playwright can only tap, so its events are given one at a time.
  const finger = (target: Locator, type: 'touchstart' | 'touchend' | 'touchcancel') =>
    target.evaluate((el, type) => void el.dispatchEvent(Object.defineProperty(new Event(type, { bubbles: true, cancelable: true }), 'touches', { value: type === 'touchstart' ? [{}] : [] })), type)

  test('no row moves from under a finger: an arrival waits for it to lift, and one on its way stops', async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, t, close } = await phones(browser, ['Boat', 'Bread'])
    const bread = row(a, 'Bread')
    const total = a.locator('main section').first().locator('[role]')
    const [was, before] = [await total.textContent(), await boxOf(bread)]
    await finger(bread, 'touchstart')
    await spend(t, 'Taxi')
    // In the ledger, so only the finger holds it back.
    const holds = () => a.evaluate(() => window.chit?.expenses().then((all) => all.map((e) => e.description)))
    await expect.poll(holds, synced).toContain('Taxi')
    await a.waitForTimeout(300)
    await expect(rows(a)).toHaveText(['Bread', 'Boat'])
    expect(await boxOf(bread)).toEqual(before)
    await expect(total, 'the total and its rows agree').toHaveText(was ?? '')
    await finger(bread, 'touchend')
    await expect(rows(a)).toHaveText(['Taxi', 'Bread', 'Boat'])
    expect(await opened(a)).toHaveLength(1)

    await finger(bread, 'touchstart')
    const held = await boxOf(bread)
    expect(held.y, 'still on its way').toBeLessThan(before.y + before.height)
    await a.waitForTimeout(500)
    expect(await boxOf(bread)).toEqual(held)
    await finger(bread, 'touchcancel')
    await expect.poll(async () => (await boxOf(bread)).y).toBeGreaterThan(held.y)
    await close()
  })

  test('a finger that scrolls is still down: the arrival waits for it all the same', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright has no moving finger for WebKit')
    test.setTimeout(120_000)
    const { a, t, close } = await phones(browser, ['Boat', 'Bread'])
    await a.setViewportSize({ width: 412, height: 520 })
    const { x, y } = await boxOf(a.locator('main section').first())
    const cdp = await a.context().newCDPSession(a)
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: x + 50, y: at, id: 1 }] })
    await send('touchStart', y + 60)
    for (let by = 10; by <= 80; by += 10) await send('touchMove', y + 60 - by)
    await expect.poll(() => a.locator('[data-scroller]').evaluate((el) => el.scrollTop), 'it scrolls').toBeGreaterThan(0)
    await spend(t, 'Taxi')
    await expect.poll(() => a.evaluate(() => window.chit?.expenses().then((all) => all.length)), synced).toBe(3)
    await a.waitForTimeout(300)
    await expect(rows(a)).toHaveText(['Bread', 'Boat'])
    await send('touchEnd')
    await expect(rows(a)).toHaveText(['Taxi', 'Bread', 'Boat'])
    await close()
  })

  test('a tap in the middle opens the row it is on', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await phones(browser, ['Boat', 'Bread'])
    await spend(t, 'Taxi')
    await expect(rows(a)).toHaveCount(3, synced)
    await tapNow(a, row(a, 'Bread').getByRole('link'))
    await expect(a.locator('h1')).toHaveText('Bread')
    await close()
  })

  test('my own new row fades in on the balance it lands on, 180ms, once', async ({ page }) => {
    await slowed(page, 1)
    await balance(page)
    await page.evaluate(() => {
      const spans: unknown[] = []
      ;(window as unknown as { spans: unknown[] }).spans = spans
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, options) {
        if (this.matches('main li')) spans.push([(options as KeyframeAnimationOptions).duration, JSON.stringify(frames)])
        return animate.call(this, frames, options)
      }
    })
    await tap(page, button(page, 'Add'))
    await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
    for (const key of '10') await tap(page, button(page, key))
    await tap(page, button(page, 'Add 10.00'))
    await expect(rows(page).first()).toHaveText('You paid')
    expect((await played(page)).filter((p) => p.kind === 'row' || p.kind === 'list').map((p) => [p.kind, p.now])).toEqual([['row', expect.stringContaining('10.00')]])
    expect(await page.evaluate(() => (window as unknown as { spans: unknown[] }).spans)).toEqual([[180, '[{"opacity":0},{"opacity":1}]']])
    await page.getByRole('link', { name: 'See all' }).click()
    await expect(page.locator('h1')).toHaveText('History')
    await page.goBack()
    await expect(rows(page).first()).toHaveText('You paid')
    await page.waitForTimeout(200)
    expect(await opened(page)).toEqual([])
  })

  test('an older row that moves up into a gap has not arrived', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await phones(browser, ['Boat', 'Bread', 'Milk', 'Eggs'])
    await t.evaluate(() => window.chit?.remove('Eggs'))
    await expect(rows(a)).toHaveText(['Milk', 'Bread', 'Boat'], synced)
    await a.waitForTimeout(200)
    expect(await opened(a)).toEqual([])
    await close()
  })

  test('reduced motion: the row fades in, 120ms, and nothing opens', async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, t, close } = await phones(browser, ['Boat', 'Bread'], 1)
    await a.emulateMedia({ reducedMotion: 'reduce' })
    await spend(t, 'Warm up')
    await expect(rows(a)).toHaveCount(3, synced)
    await played(a)
    const motions = await motionDuring(a, async () => {
      await spend(t, 'Taxi')
      await expect(rows(a).first()).toHaveText('Taxi', { timeout: 600 })
    })
    expect(offReduced(motions)).toEqual([])
    expect(motions.filter((m) => m.on === 'li')).toEqual([{ on: 'li', moves: 'opacity', ms: 120 }])
    await close()
  })
})
