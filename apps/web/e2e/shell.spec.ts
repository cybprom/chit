import { expect, type Page, test } from '@playwright/test'
import { expectFiguresFace } from './figures.ts'
import { ACTION, actionElements, actionPixels, link } from './seed.ts'
import { tabToNext } from './touch.ts'

const ME = 'Aleks R.'
const footer = '[data-sync-footer]'
const INK = 'rgb(232, 227, 214)'
const INK_DISABLED = 'rgb(140, 163, 156)'
const LINE_STRONG = 'rgb(42, 86, 82)'

// Screen 22, answered.
async function named(page: Page, name = ME) {
  await page.goto('/')
  await page.getByLabel('WHAT SHOULD PEOPLE CALL YOU?').fill(name)
  await page.getByRole('button', { name: 'START' }).click()
  await page.waitForFunction(() => window.tally !== undefined)
}

type Spend = { amountMinor: number; paidBy: string; among?: string[] }

// A group through the dev hook, then back to the list.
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
  await expect(page.locator('h1')).toHaveText('TALLY')
}

test.describe('first run asks one question (screen 22)', () => {
  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('one field, a command without the signal until there is a name, then the empty list', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('h1')).toHaveText('TALLY')
    await expect(page.locator('input')).toHaveCount(1)
    await expect(page.getByLabel('WHAT SHOULD PEOPLE CALL YOU?')).toBeFocused()
    await expect(page.getByRole('button')).toHaveText(['TYPE A NAME'])
    // Nothing to submit yet: no --action anywhere (DESIGN §10.36).
    expect(await actionPixels(page)).toBe(0)

    await page.getByLabel('WHAT SHOULD PEOPLE CALL YOU?').fill(ME)
    await expect(page.getByRole('button', { name: 'START' })).toHaveCSS('background-color', ACTION)
    await page.keyboard.press('Enter')

    // Screen 21, left: yellow, because making a group is the next action.
    await expect(page.getByText('Nothing here yet.')).toBeVisible()
    await expect(page.locator('header')).toContainText(ME)
    await expect(page.getByRole('button')).toHaveText(['MAKE A GROUP'])
    await expect(page.getByRole('button', { name: 'MAKE A GROUP' })).toHaveCSS('background-color', ACTION)
    await expect(page.locator(footer)).toHaveCount(0)
  })

  test('the answer stays on the device: a reload does not ask again', async ({ page }) => {
    await named(page)
    await expect(page.getByText('Nothing here yet.')).toBeVisible()
    await page.reload()
    await expect(page.getByText('Nothing here yet.')).toBeVisible()
    await expect(page.locator('input')).toHaveCount(0)
  })

  test('a deep link to create group asks first, then carries on to it', async ({ page }) => {
    await page.goto('/new')
    await page.getByLabel('WHAT SHOULD PEOPLE CALL YOU?').fill(ME)
    await page.getByRole('button', { name: 'START' }).click()
    await expect(page.getByText('NEW GROUP')).toBeVisible()
  })
})

test.describe('create group with the network off (screen 19, assertion 19)', () => {
  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('a group and its people, created offline, opens on the empty group', async ({ page, context }) => {
    const sync = await link(context)
    await named(page)
    await sync.cut()
    await context.setOffline(true)

    await page.getByRole('button', { name: 'MAKE A GROUP' }).click()
    await expect(page).toHaveURL(/\/new$/)
    await expect(page.locator(footer)).toHaveText('SAVED ON THIS PHONE · NOTHING WAITING')
    await expect(page.getByRole('button', { name: 'NAME THE GROUP' })).toHaveAttribute('aria-disabled', 'true')

    await page.getByLabel('Group name').fill('Ski house, Jan')
    await page.getByLabel('Add someone').fill('Nkem A.')
    await page.keyboard.press('Enter')
    await page.getByLabel('Add someone').fill('Theo B.')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.getByText('NOT INVITED YET')).toHaveCount(2)
    await expect(page.locator('main li').first()).toContainText(`You${ME}`)

    // The button repeats the name it will create (assertion 04).
    const create = page.getByRole('button', { name: 'CREATE SKI HOUSE, JAN' })
    await expect(create).toHaveCSS('background-color', ACTION)
    await create.click()

    // Screen 21, middle: the group exists, with its people, and adding is the next action.
    await expect(page).toHaveURL(/\/g\/[0-9a-f]+$/)
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    // Member order is id order, which is random: the two others in either order, me last.
    await expect(page.locator('header li')).toHaveText([/^(NA|TB)$/, /^(NA|TB)$/, 'YO'])
    expect(new Set(await page.locator('header li').allTextContents())).toEqual(new Set(['NA', 'TB', 'YO']))
    await expect(page.getByText('Nobody’s spent anything yet.')).toBeVisible()
    await expect(page.getByRole('button')).toHaveText(['ADD THE FIRST ONE'])
    await expect(page.getByRole('button', { name: 'ADD THE FIRST ONE' })).toHaveCSS('background-color', ACTION)
    await expect(page.locator(footer)).toContainText('HELD OFFLINE')

    // Back on the list, a group with nothing added is not yellow (DESIGN §10.32).
    await page.goBack()
    await expect(page.locator('h1')).toHaveText('TALLY')
    await expect(page.getByText('TICKING ALONG')).toBeVisible()
    await expect(page.locator('main li')).toHaveText(['Ski house, JanNOTHING ADDED YET · 3 PEOPLE0.00'])
    expect(await actionElements(page)).toEqual([])
  })

  test('CLOSE goes back to the list without creating anything', async ({ page }) => {
    await named(page)
    await page.getByRole('button', { name: 'MAKE A GROUP' }).click()
    await page.getByLabel('Group name').fill('Not this one')
    await page.getByRole('button', { name: 'CLOSE' }).click()
    await expect(page.getByText('Nothing here yet.')).toBeVisible()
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
    await expect(page.getByRole('button', { name: 'PAY THEO 18.00' })).toBeVisible()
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
    await expect(page.locator('h1')).toHaveText('TALLY')
  })

  test('an unknown path draws --field and nothing else (DESIGN §10.8)', async ({ page }) => {
    await page.goto('/nowhere')
    await expect(page.locator('#root')).toBeEmpty()
  })
})

test.describe('group list: yellow and clay at group level (screen 04, DESIGN §10.32–35)', () => {
  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('owing is yellow with its label; owed and settled are not; rows open their group', async ({ page }) => {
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

    const sections = page.locator('main section')
    await expect(sections.locator('h2')).toHaveText(['NEEDS YOU · 1', 'TICKING ALONG', 'SETTLED'])
    await expect(sections.nth(0).locator('h2')).toHaveCSS('color', ACTION)
    await expect(sections.nth(0).locator('li')).toHaveText(['Ski house, JanYOU OWE NKEM · 3 PEOPLE82.20'])
    await expect(sections.nth(1).locator('li')).toHaveText(['Flat 4OWED TO YOU · 2 PEOPLE46.10'])
    await expect(sections.nth(2).locator('li')).toHaveText(['Kitchen fundSETTLED'])

    // One content region, the label and its row; no yellow control (assertions 02, 05).
    const painted = await actionElements(page)
    expect(new Set(painted.map((p) => `${p.owner}:${p.index}`))).toEqual(new Set([':-1', 'LI:0']))
    expect(painted.some((p) => p.ownerText.includes('OWED TO YOU'))).toBe(false)
    await expect(page.getByRole('button')).toHaveText(['NEW GROUP'])

    await page.getByRole('link', { name: /Kitchen fund/ }).click()
    await expect(page.locator('h1')).toHaveText('Kitchen fund')
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('four groups where I owe: one summary row, the rows in ink and still links (DESIGN §10.34)', async ({ page }) => {
    await named(page)
    for (const name of ['A', 'B', 'C', 'D']) await group(page, name, ['Nkem A.'], [{ amountMinor: 2000, paidBy: 'Nkem A.' }])
    await home(page)
    const needs = page.locator('main section').first()
    await expect(needs.locator('li').first()).toHaveText('4 GROUPS NEED YOUYOU OWE — YOUR MOVE')
    await expect(needs.getByRole('link')).toHaveCount(4)
    const painted = await actionElements(page)
    expect(new Set(painted.map((p) => `${p.owner}:${p.index}`))).toEqual(new Set([':-1', 'LI:0']))
  })

  test('every group shares one footer: up to date only when all are live (DESIGN §10.39)', async ({ page, context }) => {
    const sync = await link(context)
    await named(page)
    await group(page, 'Porto', ['Inés R.'], [{ amountMinor: 2000, paidBy: ME }])
    await home(page)
    await expect(page.locator(footer)).toHaveText(/^EVERYONE’S UP TO DATE/)
    await sync.cut()
    await page.evaluate(() => window.tally?.create('Offline trip', 'EUR', 'Aleks R.'))
    await home(page)
    await expect(page.locator(footer)).toContainText('HELD OFFLINE')
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('rows and controls: 44px targets and the row focus ring inside (assertions 12, 20)', async ({ page }) => {
    await named(page)
    await group(page, 'Porto', ['Inés R.'], [{ amountMinor: 2000, paidBy: ME }])
    await home(page)
    const row = page.getByRole('link', { name: /Porto/ })
    const box = await row.boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    await tabToNext(page)
    await expect(row).toBeFocused()
    await expect(row).toHaveCSS('outline-style', 'solid')
    await expect(row).toHaveCSS('outline-offset', '-2px')
  })
})

test('group list: every digit-only element is set in Roboto Flex (assertion 25)', async ({ page }) => {
  await named(page)
  await group(page, 'Ski house, Jan', ['Nkem A.', 'Theo B.'], [{ amountMinor: 24660, paidBy: 'Nkem A.' }])
  await group(page, 'Flat 4', ['Jonas K.'], [{ amountMinor: 9220, paidBy: ME }])
  await home(page)
  await expect(page.locator('main a').first()).toBeVisible()
  await expectFiguresFace(page)
})

test.describe('everyone square (screen 21, right; DESIGN §10.40)', () => {
  test('the hero at 0.00, the sentence, ADD AN EXPENSE outlined, and no --action', async ({ page }) => {
    await named(page)
    await group(
      page,
      'Lisbon, March',
      ['Theo B.'],
      [
        { amountMinor: 3600, paidBy: ME },
        { amountMinor: 3600, paidBy: 'Theo B.' },
      ],
    )
    await expect(page.getByText('Everyone’s square')).toBeVisible()
    await expect(page.locator('main section').first()).toContainText('0.00')
    await expect(page.getByRole('button')).toHaveText(['ADD AN EXPENSE'])
    expect(await actionPixels(page)).toBe(0)
  })
})

// Owner decisions of 2026-11-21: DESIGN §3 FOCUS (fields), §10.9, §10.30, §10.41, §10.43.
test.describe('fields, inactive commands and the way back', () => {
  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('an empty field shows its placeholder in --ink-disabled at the field size', async ({ page }) => {
    await page.goto('/')
    const field = page.getByLabel('WHAT SHOULD PEOPLE CALL YOU?')
    await expect(field).toHaveValue('')
    await expect(field).toHaveAttribute('placeholder', 'Your name')
    const placeholder = await field.evaluate((el) => {
      const p = getComputedStyle(el, '::placeholder')
      return { color: p.color, size: p.fontSize, field: getComputedStyle(el).fontSize }
    })
    expect(placeholder).toEqual({ color: INK_DISABLED, size: '44px', field: '44px' })
    await named(page)
    await page.getByRole('button', { name: 'MAKE A GROUP' }).click()
    await expect(page.getByLabel('Group name')).toHaveAttribute('placeholder', 'Name the group')
    await expect(page.getByLabel('Group name')).toBeFocused()
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('a focused field draws no outline; its line beneath turns 2px --ink (assertion 12)', async ({ page }) => {
    await page.goto('/')
    const field = page.getByLabel('WHAT SHOULD PEOPLE CALL YOU?')
    await expect(field).toBeFocused()
    const line = (el: Element) => {
      const under = el.nextElementSibling
      if (under === null) throw new Error('no line')
      const s = getComputedStyle(under)
      return { outline: getComputedStyle(el).outlineStyle, width: s.borderBottomWidth, color: s.borderBottomColor, wide: under.getBoundingClientRect().width >= el.getBoundingClientRect().width }
    }
    expect(await field.evaluate(line)).toEqual({ outline: 'none', width: '2px', color: INK, wide: true })
    await field.blur()
    expect(await field.evaluate(line)).toMatchObject({ width: '1px' })
    await expect(field).toHaveCSS('caret-color', INK)
  })

  // The dark design's check; rewritten against assertions 01–25 when this screen is rebuilt (ADR-0020).
  test.fixme('the inactive command says what is missing and differs from enabled ones, yellow and outlined, in border and text', async ({ page }) => {
    await page.goto('/')
    const inactive = page.getByRole('button', { name: 'TYPE A NAME' })
    await expect(inactive).toHaveAttribute('aria-disabled', 'true')
    await expect(inactive).toHaveCSS('color', INK_DISABLED)
    await expect(inactive).toHaveCSS('border-top-color', LINE_STRONG)
    await expect(inactive).toHaveCSS('border-top-width', '1px')
    await page.getByLabel('WHAT SHOULD PEOPLE CALL YOU?').fill(ME)
    const enabled = page.getByRole('button', { name: 'START' })
    await expect(enabled).not.toHaveAttribute('aria-disabled', 'true')
    await expect(enabled).not.toHaveCSS('color', INK_DISABLED)
    await expect(enabled).not.toHaveCSS('border-top-color', LINE_STRONG)
    // An enabled outlined command: 1px --ink border and --ink text (DESIGN §10.9, 2026-11-22).
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'MAKE A GROUP' }).click()
    await page.getByRole('button', { name: 'CLOSE' }).click()
    await group(page, 'Porto', ['Inés R.'], [{ amountMinor: 2000, paidBy: ME }])
    await home(page)
    const outlined = page.getByRole('button', { name: 'NEW GROUP' })
    await expect(outlined).toHaveCSS('color', INK)
    await expect(outlined).toHaveCSS('border-top-color', INK)
    await expect(outlined).toHaveCSS('border-top-width', '1px')
    expect(INK).not.toBe(LINE_STRONG)
  })

  test('← ALL GROUPS returns from a group to the list, with a 44px hit area (DESIGN §10.43)', async ({ page }) => {
    await named(page)
    await group(page, 'Porto', ['Inés R.'], [{ amountMinor: 2000, paidBy: ME }])
    const back = page.getByRole('link', { name: 'ALL GROUPS' })
    expect((await back.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    await expect(back.locator('svg')).toHaveCount(1)
    await back.click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('h1')).toHaveText('TALLY')
    await expect(page.getByRole('link', { name: /Porto/ })).toBeVisible()
  })

  test('an added name stays editable; clearing it removes the row (DESIGN §10.41)', async ({ page }) => {
    await named(page)
    await page.getByRole('button', { name: 'MAKE A GROUP' }).click()
    await page.getByLabel('Group name').fill('Ski house, Jan')
    for (const name of ['Nkem A.', 'Theo B.']) {
      await page.getByLabel('Add someone').fill(name)
      await page.keyboard.press('Enter')
    }
    const names = page.getByLabel('Name', { exact: true })
    await expect(names).toHaveCount(2)
    await names.nth(0).fill('')
    // Still there while the field has focus; gone once it is left empty.
    await expect(names).toHaveCount(2)
    await page.keyboard.press('Tab')
    await expect(names).toHaveCount(1)
    await expect(page.getByText('NOT INVITED YET')).toHaveCount(1)
    await names.nth(0).fill('Sam W.')
    await page.getByLabel('Add someone').fill('Priya N.')
    await page.getByRole('button', { name: 'CREATE SKI HOUSE, JAN' }).click()
    await expect(page.locator('h1')).toHaveText('Ski house, Jan')
    expect(new Set(await page.locator('header li').allTextContents())).toEqual(new Set(['SW', 'PN', 'YO']))
  })
})
