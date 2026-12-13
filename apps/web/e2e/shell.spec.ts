// First run, the group list and create group (01-, 02-, 03-*) on live data, against DESIGN §5.
import { expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { expectFocusRings, expectScreenAssertions, INACTIVE, INK, LINE, moveElements, movePixels, PLACEHOLDER, SURFACE } from './assertions.ts'
import { expectFiguresFace } from './figures.ts'
import { link } from './seed.ts'
import { tap, typeInto } from './touch.ts'

const ME = 'Aleks R.'
const QUESTION = 'What should people call you?'
const footer = '[data-sync-footer]'
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const section = (page: Page, label: string) => page.locator('section', { has: page.getByRole('heading', { name: label, exact: true }) })
const box = (page: Page, label: string) => page.getByLabel(label, { exact: true }).locator('xpath=ancestor::*[@data-field][1]')
const addField = (page: Page) => page.getByRole('textbox', { name: 'People', exact: true })

// A fold (Expand) closed: no height, out of the accessibility tree and the tab order.
async function folded(within: Locator, closed = true) {
  const rows = within.locator('[data-expand]')
  if (closed) await expect.poll(async () => (await rows.boundingBox())?.height).toBe(0)
  else await expect.poll(async () => (await rows.boundingBox())?.height ?? 0).toBeGreaterThan(0)
  await expect(rows.locator('[inert]')).toHaveCount(closed ? 1 : 0)
}

// 01, answered.
async function named(page: Page, name = ME) {
  await page.goto('/')
  await page.getByLabel(QUESTION).fill(name)
  await page.getByRole('button', { name: `Continue as ${name}` }).click()
  await page.waitForFunction(() => window.tally !== undefined)
}

type Spend = { amountMinor: number; paidBy: string; among?: string[] }

// A group through the dev hook; it opens on the group.
async function group(page: Page, name: string, others: string[], spends: Spend[]): Promise<string> {
  const id = await page.evaluate(
    async ({ name, me, others, spends }) => {
      const tally = window.tally
      if (tally === undefined) throw new Error('no dev hook')
      const created = await tally.create(name, 'EUR', me)
      for (const other of others) await tally.member(other)
      for (const spend of spends) await tally.spend(spend)
      return created
    },
    { name, me: ME, others, spends },
  )
  await expect(page.locator('h1')).toHaveText(name)
  return id
}

const home = async (page: Page) => {
  await page.evaluate(() => {
    history.pushState(null, '', '/')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.locator('h1')).toHaveText('Groups')
}

test.describe('first run asks one question (01-first-run-name-*)', () => {
  test('one field, named by the question; the command says what is missing, then continues as the name', async ({ page, browserName }) => {
    // On an iPhone browser a quiet card offers installing first (DESIGN §10.45), on both screens.
    const first = browserName === 'webkit' ? [/^On iPhone\? Add Tally to your Home Screen first/] : []
    await page.goto('/')
    await expect(page.locator('h1')).toHaveText(QUESTION)
    await expect(page.locator('input')).toHaveCount(1)
    await expect(page.getByLabel(QUESTION)).toBeFocused()
    // Inactive: says what is missing, can still be focused and read (DESIGN §3 States).
    const inactive = button(page, 'Type a name to continue')
    await expect(page.getByRole('button')).toHaveText([...first, 'Type a name to continue'])
    await expect(inactive).toHaveAttribute('aria-disabled', 'true')
    await expect(inactive).not.toHaveAttribute('disabled')
    await expect(inactive).toHaveCSS('background-color', INACTIVE)
    await expect(inactive).toHaveCSS('color', PLACEHOLDER)
    await expect(inactive).toHaveCSS('border-top-width', '0px')
    expect(await movePixels(page)).toBe(0)
    await expectScreenAssertions(page)

    await page.getByLabel(QUESTION).fill(ME)
    // Confirm, never a money move: --surface with a 1.5px --ink outline (DESIGN §3 States, §4).
    const ready = button(page, `Continue as ${ME}`)
    await expect(ready).not.toHaveAttribute('aria-disabled')
    await expect(ready).toHaveCSS('background-color', SURFACE)
    await expect(ready).toHaveCSS('border-top-color', INK)
    expect(await movePixels(page)).toBe(0)
    await page.keyboard.press('Enter')

    // 02-groups-empty: no terracotta, Start a group, and the footer.
    await expect(page.getByRole('heading', { name: 'No groups yet' })).toBeVisible()
    await expect(page.getByRole('button')).toHaveText([...first, 'Start a group'])
    await expect(button(page, 'Start a group')).toHaveCSS('border-top-color', INK)
    await expect(page.locator(footer)).toHaveText('Saved on this phone')
    expect(await movePixels(page)).toBe(0)
    await expectScreenAssertions(page)
  })

  test('the answer stays on the device: a reload does not ask again', async ({ page }) => {
    await named(page)
    await expect(page.getByText('No groups yet')).toBeVisible()
    await page.reload()
    await expect(page.getByText('No groups yet')).toBeVisible()
    await expect(page.locator('input')).toHaveCount(0)
  })

  test('a deep link to create group asks first, then carries on to it', async ({ page }) => {
    await page.goto('/new')
    await page.getByLabel(QUESTION).fill(ME)
    await page.getByRole('button', { name: `Continue as ${ME}` }).click()
    await expect(page.locator('h1')).toHaveText('New group')
  })

  test('a placeholder in --placeholder, never the only label; focus shows one indicator, the --ink border, and no ring (assertions 12, 24)', async ({ page }) => {
    await page.goto('/')
    const field = page.getByLabel(QUESTION)
    await expect(field).toHaveAttribute('placeholder', 'Your first name')
    expect(await field.evaluate((el) => getComputedStyle(el, '::placeholder').color)).toBe(PLACEHOLDER)
    // Focused on opening: the border turns --ink, and nothing draws a ring (DESIGN §3 Focus).
    await expect(field).toBeFocused()
    const around = box(page, QUESTION)
    // Colours, not widths: Chromium snaps a 1.5px border to device pixels.
    await expect(around).toHaveCSS('border-top-color', INK)
    await expect(around).toHaveCSS('outline-style', 'none')
    await expect(field).toHaveCSS('outline-style', 'none')
    await expect(field).toHaveCSS('caret-color', INK)
    await field.blur()
    await expect(around).toHaveCSS('border-top-color', LINE)
    await expect(around).toHaveCSS('outline-style', 'none')
  })
})

test.describe('create group (03-create-group-*)', () => {
  test('a group and its people, created offline, opens on the empty group (assertion 19)', async ({ page, context }) => {
    const sync = await link(context)
    await named(page)
    await sync.cut()
    await context.setOffline(true)

    await tap(page, button(page, 'Start a group'))
    await expect(page).toHaveURL(/\/new$/)
    await expect(page.locator('h1')).toHaveText('New group')
    await expect(page.locator(footer)).toHaveCount(0)
    await expect(page.getByLabel('Group name')).toBeFocused()
    // Each inactive command names what is missing, and the missing thing is on screen (assertion 24).
    await expect(button(page, 'Name the group and add someone')).toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByText('They don’t need Tally yet.', { exact: false })).toBeVisible()
    await typeInto(page, page.getByLabel('Group name'), 'Ski house, Jan')
    await expect(button(page, 'Add at least one person')).toHaveAttribute('aria-disabled', 'true')
    await expectScreenAssertions(page)

    await typeInto(page, addField(page), 'Nkem A.')
    await page.keyboard.press('Enter')
    await typeInto(page, addField(page), 'Theo B.')
    await tap(page, button(page, 'Add'))
    await expect(page.getByText('No phone yet')).toHaveCount(2)
    await expect(section(page, 'People').locator('li').first()).toContainText(`YouOthers see you as ${ME}`)
    await expect(section(page, 'People')).toContainText('3 so far')

    // The button repeats the name it will create (assertion 04); confirm style, no terracotta.
    const create = button(page, 'Create Ski house, Jan')
    await expect(create).toHaveCSS('border-top-color', INK)
    await expect(page.getByText('Works offline. Invite people whenever you like.')).toBeVisible()
    expect(await movePixels(page)).toBe(0)
    await expectScreenAssertions(page)
    await tap(page, create)

    await expect(page).toHaveURL(/\/g\/[0-9a-f]+$/)
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    expect(new Set(await page.locator('header [data-initials]').allTextContents())).toEqual(new Set(['N', 'T']))
    await expect(page.getByText('No expenses yet')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add the first expense' })).toBeVisible()
    await expect(page.locator(footer)).toContainText('held offline')

    // Back on the list, a group with nothing added ticks along, with no figure and no wash.
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('Groups')
    await expect(section(page, 'Ticking along').locator('li')).toHaveText([/^NTSki house, JanNothing added yet$|^TNSki house, JanNothing added yet$/])
    expect(await moveElements(page)).toEqual([])
  })

  test('Cancel goes back to the list without creating anything', async ({ page }) => {
    await named(page)
    await tap(page, button(page, 'Start a group'))
    await typeInto(page, page.getByLabel('Group name'), 'Not this one')
    await tap(page, button(page, 'Cancel'))
    await expect(page.getByText('No groups yet')).toBeVisible()
  })

  test('an added name edits in place; cleared and left, its row goes; a typed name not yet added still joins', async ({ page }) => {
    await named(page)
    await tap(page, button(page, 'Start a group'))
    await typeInto(page, page.getByLabel('Group name'), 'Ski house, Jan')
    for (const name of ['Nkem A.', 'Theo B.']) {
      await typeInto(page, addField(page), name)
      await page.keyboard.press('Enter')
    }
    await tap(page, button(page, 'Edit Nkem A.’s name'))
    const name = page.getByLabel('Name', { exact: true })
    await expect(name).toBeFocused()
    await expect(name).toHaveValue('Nkem A.')
    await expectScreenAssertions(page)
    await name.fill('')
    // Still there while the field has focus; gone once it is left empty.
    const rows = section(page, 'People').locator('li')
    await expect(rows).toHaveCount(3)
    await page.keyboard.press('Tab')
    await expect(rows).toHaveCount(2)
    await expect(page.getByText('No phone yet')).toHaveCount(1)
    await expect(button(page, 'Edit Nkem A.’s name')).toHaveCount(0)

    await tap(page, button(page, 'Edit Theo B.’s name'))
    await page.getByLabel('Name', { exact: true }).fill('Sam W.')
    await tap(page, button(page, 'Done'))
    await expect(button(page, 'Edit Sam W.’s name')).toBeVisible()
    await typeInto(page, addField(page), 'Priya N.')
    await tap(page, button(page, 'Create Ski house, Jan'))
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    expect(new Set(await page.locator('header [data-initials]').allTextContents())).toEqual(new Set(['S', 'P']))
    await expect(page.locator('header')).toContainText('You and two friends')
  })

  test('a person keeps their colour from the form to the group: colour follows the order they were added', async ({ page }) => {
    await named(page)
    await tap(page, button(page, 'Start a group'))
    await typeInto(page, page.getByLabel('Group name'), 'Ski house, Jan')
    const names = ['Theo B.', 'Priya S.', 'Inés R.']
    for (const name of names) {
      await typeInto(page, addField(page), name)
      await page.keyboard.press('Enter')
    }
    const fill = (circle: Locator) => circle.evaluate((el) => getComputedStyle(el).backgroundColor)
    const people = section(page, 'People').locator('li')
    const before = await Promise.all(names.map((n) => fill(people.filter({ hasText: n }).locator('[data-initials]'))))
    expect(new Set(before).size).toBe(3)
    await tap(page, button(page, 'Create Ski house, Jan'))
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    const header = page.locator('header [data-initials]')
    // In the header, as in the form, in the order they were added.
    await expect(header).toHaveText(['T', 'P', 'I'])
    expect(await Promise.all(['T', 'P', 'I'].map((_, i) => fill(header.nth(i))))).toEqual(before)
  })

  test('past three people the rest fold into "N more"; one just added stays in view', async ({ page }) => {
    await named(page)
    await tap(page, button(page, 'Start a group'))
    for (const name of ['Theo B.', 'Priya S.', 'Inés R.', 'Maya O.']) {
      await typeInto(page, addField(page), name)
      await page.keyboard.press('Enter')
    }
    const more = button(page, '1 more')
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await folded(section(page, 'People'), false)
    await expect(button(page, 'Edit Maya O.’s name')).toBeVisible()
    await tap(page, more)
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await folded(section(page, 'People'))
    await expect(section(page, 'People')).toContainText('5 so far')
  })

  test('every control: the ring 2px outside; a field, its --ink border and no ring (assertion 12)', async ({ page }) => {
    await named(page)
    await tap(page, button(page, 'Start a group'))
    await typeInto(page, addField(page), 'Nkem A.')
    await page.keyboard.press('Enter')
    // A click on the title moves the starting point of Tab to it, just past Cancel.
    await page.locator('h1').click()
    expect(await expectFocusRings(page, 5)).toEqual(['INPUT', 'Currency, EUR', 'Edit Nkem A.’s name', 'INPUT', 'Name the group'])
  })
})

test.describe('routes deep-link without the sync server (ADR-0011)', () => {
  test('a group link opens the group with the link to the server cut', async ({ page, context }) => {
    const sync = await link(context)
    await named(page)
    const id = await group(page, 'Lisbon, March', ['Theo B.'], [{ amountMinor: 3600, paidBy: 'Theo B.' }])
    await sync.cut()
    await page.goto(`/g/${id}`)
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await expect(page.getByRole('button', { name: 'Pay Theo 18.00' })).toBeVisible()
    await page.goto(`/g/${id}/`)
    await expect(page.locator('h1')).toHaveText('Lisbon, March')
    await page.goto('/')
    await expect(page.locator('main li')).toHaveCount(1)
  })

  test('with the browser offline, the list and a group are reached in the app', async ({ page, context }) => {
    const sync = await link(context)
    await named(page)
    await group(page, 'Porto', ['Inés R.'], [{ amountMinor: 2000, paidBy: ME }])
    await home(page)
    await sync.cut()
    await context.setOffline(true)
    await page.getByRole('link', { name: /Porto/ }).click()
    await expect(page.locator('h1')).toHaveText('Porto')
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('Groups')
  })

  test('an unknown path draws --page and nothing else (DESIGN §10.10)', async ({ page }) => {
    await page.goto('/nowhere')
    await expect(page.locator('#root')).toBeEmpty()
  })
})

test.describe('group list: the action and attend rules at group level (02-groups-*)', () => {
  test('owing is washed, with the count beside the label; owed and settled are not; rows open their group (01–05)', async ({ page }) => {
    await named(page)
    await group(page, 'Ski house, Jan', ['Nkem A.', 'Theo B.'], [{ amountMinor: 24660, paidBy: 'Nkem A.' }])
    await group(page, 'Flat 4', ['Jonas K.'], [{ amountMinor: 9220, paidBy: ME }])
    await group(
      page,
      'Kitchen fund',
      ['Theo B.'],
      [
        { amountMinor: 1000, paidBy: ME },
        { amountMinor: 1000, paidBy: 'Theo B.' },
      ],
    )
    await home(page)

    await expect(page.locator('main section h2')).toHaveText(['Needs you', 'Ticking along'])
    await expect(section(page, 'Needs you')).toContainText('1 group')
    // One washed row and nothing else: the list has no money-move control (01, 02).
    const painted = await moveElements(page)
    expect(painted.map((p) => [p.tag, p.fill])).toEqual([['A', 'wash']])
    expect(painted[0]?.text).toMatch(/Ski house, JanYou pay Nkem82\.20$/)
    await expect(section(page, 'Ticking along').locator('li')).toHaveText([/Flat 4Jonas pays you46\.10$/])

    const settled = button(page, '1 settled group')
    await expect(settled).toHaveAttribute('aria-expanded', 'false')
    await folded(page.locator('main'))
    await tap(page, settled)
    await folded(page.locator('main'), false)
    await expect(page.getByRole('link', { name: /Kitchen fund/ })).toContainText('Everyone is square')
    expect(await moveElements(page)).toHaveLength(1)
    await expectScreenAssertions(page)

    await tap(page, page.getByRole('link', { name: /Kitchen fund/ }))
    await expect(page.locator('h1')).toHaveText('Kitchen fund')
  })

  test('four groups where I owe: one washed summary row; opened, the rows are plain and still open their group (03)', async ({ page }) => {
    await named(page)
    for (const name of ['A', 'B', 'C', 'D']) await group(page, name, ['Nkem A.'], [{ amountMinor: 2000, paidBy: 'Nkem A.' }])
    await home(page)
    const washed = async () => (await moveElements(page)).map((p) => p.text)
    expect(await washed()).toEqual(['4 groups need youA, B, C and D40.00'])
    await folded(section(page, 'Needs you'))

    await tap(page, button(page, 'Show all 4'))
    await expect(button(page, 'Fold into one row')).toHaveAttribute('aria-expanded', 'true')
    // Expanded, only the summary row keeps the wash (DESIGN §10.20).
    expect(await washed()).toEqual(['4 groups need youTap a group to open it40.00'])
    await expect(section(page, 'Needs you').getByRole('link')).toHaveCount(4)
    await expectScreenAssertions(page)
    await tap(page, section(page, 'Needs you').getByRole('link', { name: /B/ }))
    await expect(page.locator('h1')).toHaveText('B')
  })

  test('rows and controls: 44px targets and the ring 2px outside (assertions 12, 20)', async ({ page }) => {
    await named(page)
    await group(page, 'Porto', ['Inés R.'], [{ amountMinor: 2000, paidBy: ME }])
    await group(page, 'Flat', ['Nkem A.'], [{ amountMinor: 2000, paidBy: 'Nkem A.' }])
    await home(page)
    await expectScreenAssertions(page)
    // Fresh, so Tab starts at the top.
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Groups')
    const seen = await expectFocusRings(page, 3)
    expect(seen[0]).toBe('New group')
    expect(seen[1]).toMatch(/Flat/)
    expect(seen[2]).toMatch(/Porto/)
  })

  test('every group shares one footer: up to date only when all are live', async ({ page, context }) => {
    const sync = await link(context)
    await named(page)
    await group(page, 'Porto', ['Inés R.'], [{ amountMinor: 2000, paidBy: ME }])
    await home(page)
    await expect(page.locator(footer)).toHaveText('Up to date')
    await sync.cut()
    await page.evaluate(() => window.tally?.create('Offline trip', 'EUR', 'Aleks R.'))
    await home(page)
    await expect(page.locator(footer)).toContainText('held offline')
  })

  test('every digit-only element is set in Roboto Flex (assertion 25)', async ({ page }) => {
    await named(page)
    await group(page, 'Ski house, Jan', ['Nkem A.', 'Theo B.'], [{ amountMinor: 24660, paidBy: 'Nkem A.' }])
    await group(page, 'Flat 4', ['Jonas K.'], [{ amountMinor: 9220, paidBy: ME }])
    await home(page)
    await expect(page.locator('main a').first()).toBeVisible()
    await expectFiguresFace(page)
  })
})

test('‹ Groups returns from a group to the list, with a 44px hit area (assertion 20)', async ({ page }) => {
  await named(page)
  await group(page, 'Porto', ['Inés R.'], [{ amountMinor: 2000, paidBy: ME }])
  const back = page.getByRole('link', { name: 'Groups' })
  expect((await back.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
  await expect(back.locator('svg')).toHaveCount(1)
  await back.click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('h1')).toHaveText('Groups')
  await expect(page.getByRole('link', { name: /Porto/ })).toBeVisible()
})
