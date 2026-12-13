import { expect, type Page } from '@playwright/test'
import { test } from './fixtures.ts'
import { expectFiguresFace } from './figures.ts'
import { tabToNext } from './touch.ts'

const PAGE = 'rgb(232, 236, 227)'
const INK = 'rgb(29, 41, 32)'
const TERRACOTTA = 'rgb(169, 75, 37)'
const FACES = ['Bricolage Grotesque', 'Roboto Flex']

// DESIGN §8: every figure role, at the weights used, with tabular-nums on and off. Words-face
// digits appear only in running text, where width does not matter (assertion 25).
const FIGURES = ['entry', 'display', 'move', 'share', 'keypad', 'row-figure-move', 'row-figure', 'figure-button']
const WEIGHTS = ['400', '500', '600']

type Case = { role: string; weight: string; numeric: string }
type Measured = Case & { size: string; digits: number[]; ones: number; eights: number; family: string }

async function settleFonts(page: Page) {
  return page.evaluate(async () => {
    await Promise.allSettled([...document.fonts].map((face) => face.load()))
    return [...document.fonts].map((face) => `${face.family.replaceAll('"', '')} ${face.status}`)
  })
}

// Widths of each digit run, and of 1111.11 against 8888.88, for every case.
async function measure(page: Page, cases: Case[]): Promise<Measured[]> {
  return page.evaluate((cases) => {
    const width = (c: { role: string; weight: string; numeric: string }, text: string) => {
      const span = document.createElement('span')
      span.className = `type-${c.role}`
      span.style.whiteSpace = 'pre'
      span.style.fontWeight = c.weight
      span.style.fontVariantNumeric = c.numeric
      span.textContent = text
      document.body.append(span)
      const s = getComputedStyle(span)
      const out = { w: span.getBoundingClientRect().width, size: s.fontSize, family: s.fontFamily.split(',')[0] ?? '' }
      span.remove()
      return out
    }
    return cases.map((c) => {
      const ones = width(c, '1111.11')
      return {
        ...c,
        size: ones.size,
        family: ones.family,
        digits: [...'0123456789'].map((d) => width(c, d.repeat(8)).w),
        ones: ones.w,
        eights: width(c, '8888.88').w,
      }
    })
  }, cases)
}

const uneven = (m: Measured) => Math.max(...m.digits) - Math.min(...m.digits) >= 0.01 || Math.abs(m.ones - m.eights) >= 0.01
const describe = (m: Measured) =>
  `type-${m.role} ${m.size}/${m.weight} ${m.numeric} in ${m.family}: digits ${m.digits.map((w) => w.toFixed(2)).join(' ')}; 1111.11 ${m.ones.toFixed(2)}, 8888.88 ${m.eights.toFixed(2)}`

const figureCases = (numerics: string[]) => FIGURES.flatMap((role) => WEIGHTS.flatMap((weight) => numerics.map((numeric) => ({ role, weight, numeric }))))

function report(label: string, measured: Measured[]) {
  if (process.env.DIGITS_REPORT) console.log(`${label}\n${measured.map(describe).join('\n')}`)
}

// The webfont, not a fallback, drew the glyphs: its width differs from the fallback stack's.
async function drawnInWebfonts(page: Page) {
  return page.evaluate((faces) => {
    const fallback = '"Helvetica Neue", Helvetica, Arial, sans-serif'
    const width = (family: string) => {
      const span = document.createElement('span')
      span.style.font = `500 48px ${family}`
      span.style.whiteSpace = 'pre'
      span.textContent = '1111.11 Ski house'
      document.body.append(span)
      const w = span.getBoundingClientRect().width
      span.remove()
      return w
    }
    return faces.map((face) => `${face} ${width(`"${face}", ${fallback}`) !== width(fallback) ? 'drawn' : 'not drawn'}`)
  }, FACES)
}

test('outside any route nothing renders but --page', async ({ page }) => {
  await page.goto('/nowhere')
  await expect(page.locator('#root')).toBeEmpty()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe(PAGE)
})

test('the specimen prints a value for every token and every type role', async ({ page }) => {
  await page.goto('/specimen')
  const tokens = page.locator('[data-token]')
  await expect(tokens.first()).toBeVisible()
  // 11 surfaces, 3 text, 6 terracotta, 2 cream, 9 people + initials ink,
  // 24 spacing, 14 radii, 8 durations, 3 eases.
  await expect(tokens).toHaveCount(81)
  for (const text of await tokens.allTextContents()) {
    expect(text.trim().split(' ').length, text).toBeGreaterThan(1)
  }
  // 11 figure roles, 12 word roles, the inline figure and the plain figure.
  await expect(page.locator('[data-type]')).toHaveCount(25)
  await expect(page.locator('[data-states] > div')).toHaveCount(7)
})

test.describe('digit widths (DESIGN §8, assertion 09)', () => {
  test('with the webfonts loaded, every figure role at 400–600, tabular-nums on and off', async ({ page, browserName }) => {
    await page.goto('/specimen')
    await expect(page.locator('[data-states]')).toBeVisible()
    expect(await settleFonts(page)).toEqual(FACES.map((f) => `${f} loaded`))
    await expect(page.locator('html')).not.toHaveAttribute('data-fonts')
    expect(await drawnInWebfonts(page)).toEqual(FACES.map((f) => `${f} drawn`))
    if (browserName === 'chromium') {
      // Over CDP, Chromium names the font each glyph came from.
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('DOM.enable')
      await cdp.send('CSS.enable')
      const { root } = await cdp.send('DOM.getDocument')
      for (const selector of ['.type-display', '.type-body']) {
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
        expect(fonts.filter((f) => !f.isCustomFont), `${selector} drawn in an installed font`).toEqual([])
      }
    }
    const measured = await measure(page, figureCases(['tabular-nums', 'normal']))
    report(`${browserName}, webfonts, Roboto Flex`, measured)
    expect(measured.filter(uneven).map(describe)).toEqual([])
  })

  test('with the webfonts blocked, every figure role still sets uniform digits in the fallback', async ({ page, browserName }) => {
    await page.route('**/*.woff2', (route) => route.abort())
    await page.goto('/specimen')
    expect(await settleFonts(page)).toEqual(FACES.map((f) => `${f} error`))
    // Arial and Liberation Sans kern 1 against 1; the fallback turns kerning off (DESIGN §8).
    await expect(page.locator('html')).toHaveAttribute('data-fonts', 'fallback')
    expect(await page.evaluate(() => getComputedStyle(document.body).fontKerning)).toBe('none')
    // A machine with either face installed draws it anyway; the fallback is not observable there.
    const installed = (await drawnInWebfonts(page)).filter((f) => !f.endsWith(' not drawn'))
    test.skip(installed.length > 0, `installed locally, fallback not observable: ${installed.join(', ')}`)
    const measured = await measure(page, figureCases(['tabular-nums', 'normal']))
    report(`${browserName}, fallback`, measured)
    expect(measured.filter(uneven).map(describe)).toEqual([])
  })
})

test('every element holding a digit is tabular-nums (assertion 09)', async ({ page }) => {
  await page.goto('/specimen')
  await expect(page.locator('[data-token]').first()).toBeVisible()
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && /\d/.test(n.textContent ?? '')))
      .filter((el) => !getComputedStyle(el).fontVariantNumeric.includes('tabular-nums'))
      .map((el) => el.outerHTML.slice(0, 80)),
  )
  expect(offenders).toEqual([])
})

test('every digit-only element is set in Roboto Flex (assertion 25)', async ({ page }) => {
  await page.goto('/specimen')
  await expect(page.locator('[data-states]')).toBeVisible()
  await expectFiguresFace(page)
})

test('keyboard focus is a 2px --ink outline 2px outside every control; a field shows its --ink border instead (assertion 12)', async ({ page }) => {
  await page.goto('/specimen')
  await expect(page.locator('[data-states]')).toBeVisible()
  const controls = page.locator('button, input')
  const count = await controls.count()
  expect(count).toBe(15)
  const seen: string[] = []
  const invisible: string[] = []
  for (let i = 0; i < count; i++) {
    await tabToNext(page)
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      const s = getComputedStyle(el)
      let surface: Element | null = el.parentElement
      let behind = 'rgba(0, 0, 0, 0)'
      while (surface && behind === 'rgba(0, 0, 0, 0)') {
        behind = getComputedStyle(surface).backgroundColor
        surface = surface.parentElement
      }
      return {
        text: el.textContent?.trim() || el.tagName,
        border: s.borderTopColor,
        style: s.outlineStyle,
        width: s.outlineWidth,
        color: s.outlineColor,
        offset: s.outlineOffset,
        behind,
      }
    })
    seen.push(ring.text)
    if (ring.text === 'INPUT') {
      // One indicator on a text field: the border, no ring (DESIGN §3 Focus).
      expect(ring.style).toBe('none')
      expect(ring.border).toBe(INK)
      continue
    }
    expect(ring.style, ring.text).toBe('solid')
    expect(ring.width, ring.text).toBe('2px')
    expect(ring.color, ring.text).not.toBe(TERRACOTTA)
    // DESIGN §3 Focus: --page inside the dark card, --ink everywhere else.
    expect(ring.color, ring.text).toBe(ring.text === 'Decide' ? PAGE : INK)
    expect(ring.offset, ring.text).toBe('2px')
    if (ring.color === ring.behind) invisible.push(ring.text)
  }
  expect(seen).toEqual([
    'Pay Nkem 22.20', 'Decide',
    'Pay Theo', 'Pay Theo', 'Add', 'Add', 'Not yet', 'Not yet', 'Theo B.', 'Theo B.', 'Copy', 'Copy', '7', '7',
    'INPUT',
  ])
  // The ring never takes the colour it is drawn on, the dark card included.
  expect(invisible).toEqual([])
})

test('pointer focus on a button draws no ring', async ({ page }) => {
  await page.goto('/specimen')
  const button = page.getByRole('button', { name: 'Not yet' }).first()
  await button.click()
  expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
})

test('typing turns the field border 1.5px --ink (DESIGN §3 States)', async ({ page }) => {
  await page.goto('/specimen')
  const field = page.getByLabel('Amount')
  await field.fill('42.50')
  await expect(field).toHaveCSS('border-top-color', INK)
  const width = await field.evaluate((el) => Number.parseFloat(getComputedStyle(el).borderTopWidth))
  expect(width).toBeGreaterThanOrEqual(1)
  expect(width).toBeLessThanOrEqual(1.5)
})

test('the specimen shows every built sync footer state with sample data, at the token sizes (DESIGN §3 Sync footer)', async ({ page }) => {
  await page.goto('/specimen')
  const state = (n: string) => page.locator(`[data-specimen-sync^="${n}"] [data-sync-footer]`)
  await expect(state('01')).toHaveText('Saved on this phone')
  await expect(state('02')).toHaveText('3 held offline')
  await expect(state('03')).toHaveText('Catching up, 3 of 7')
  await expect(state('04')).toHaveText('Up to date')
  await expect(state('05')).toHaveText('IInés is adding something')
  for (const n of ['01', '02', '04']) expect(await state(n).locator('svg').boundingBox()).toMatchObject({ width: 7, height: 7 })
  expect(await state('03').locator('svg').boundingBox()).toMatchObject({ width: 48, height: 4 })
  // 05: the person's initials at 18px, then three static dots at full opacity (DESIGN §10.21).
  await expect(state('05').locator('[data-initials]')).toHaveCSS('width', '18px')
  const dots = state('05').locator('[aria-hidden="true"]').last().locator('span')
  await expect(dots).toHaveCount(3)
  for (const dot of await dots.all()) {
    await expect(dot).toHaveCSS('opacity', '1')
    expect(await dot.boundingBox()).toMatchObject({ width: 4, height: 4 })
  }
})
