import { expect, type Page, test } from '@playwright/test'
import { tabToNext } from './touch.ts'

const TYPES = ['hero', 'entry', 'count', 'amount', 'amount-sm', 'title', 'figure', 'row', 'row-caps', 'body', 'list', 'button', 'button-sm', 'sentence', 'sentence-sm', 'meta', 'label', 'status']
const FOCUS = 'rgb(232, 227, 214)'
const FOCUS_ON_ACTION = 'rgb(15, 42, 40)'
const ACTION = 'rgb(242, 194, 48)'

async function settleFonts(page: Page) {
  return page.evaluate(async () => {
    await Promise.allSettled([...document.fonts].map((face) => face.load()))
    return [...document.fonts].map((face) => `${face.family} ${face.status}`)
  })
}

type Font = { familyName: string; isCustomFont: boolean }

// Width of each digit run per type token, and the fonts the platform actually drew
// each token's digits with (DevTools protocol), which a family name alone cannot tell.
async function measureDigits(page: Page) {
  const widths = await page.evaluate((types) => {
    const out: Record<string, number[]> = {}
    for (const t of types) {
      out[t] = [...'0123456789'].map((d) => {
        const span = document.createElement('span')
        span.className = `type-${t}`
        span.style.whiteSpace = 'pre'
        span.textContent = d.repeat(8)
        document.body.append(span)
        const width = span.getBoundingClientRect().width
        span.remove()
        return width
      })
      const probe = document.createElement('span')
      probe.className = `type-${t}`
      probe.dataset.digitProbe = t
      probe.textContent = '0123456789'
      document.body.append(probe)
    }
    return out
  }, TYPES)

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument')
  const fonts: Record<string, Font[]> = {}
  for (const t of TYPES) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-digit-probe="${t}"]` })
    fonts[t] = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts
  }
  return { widths, fonts }
}

function expectUniform({ widths, fonts }: Awaited<ReturnType<typeof measureDigits>>) {
  const failures = Object.entries(widths)
    .filter(([, list]) => Math.max(...list) - Math.min(...list) >= 0.01)
    .map(([t, list]) => `type-${t} drawn in ${(fonts[t] ?? []).map((f) => f.familyName).join(' + ')}: ${list.join(', ')}`)
  expect(failures).toEqual([])
}

test('outside any route nothing renders but --field', async ({ page }) => {
  await page.goto('/nowhere')
  await expect(page.locator('#root')).toBeEmpty()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(15, 42, 40)')
})

test('the specimen prints a value for every token', async ({ page }) => {
  await page.goto('/specimen')
  const tokens = page.locator('[data-token]')
  await expect(tokens.first()).toBeVisible()
  // 13 fills, 6 inks, 2 on-colours, 19 type, 13 spacing, 3 size, 5 motion, 5 focus.
  await expect(tokens).toHaveCount(66)
  for (const text of await tokens.allTextContents()) {
    expect(text.trim().split(' ').length, text).toBeGreaterThan(1)
  }
})

test('digits are uniform in the real faces (assertion 09)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'reads the fonts used per glyph over CDP, which only Chromium has')
  await page.goto('/specimen')
  expect(await settleFonts(page)).toEqual(['Archivo loaded', 'Spline Sans Mono loaded'])
  await expect(page.locator('html')).not.toHaveAttribute('data-fonts')
  const measured = await measureDigits(page)
  const local = Object.values(measured.fonts).flat().filter((f) => !f.isCustomFont)
  expect(local, 'digits drawn in an installed font, not the shipped woff2').toEqual([])
  expectUniform(measured)
})

test('digits stay uniform with webfonts blocked (DESIGN failure mode 2)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'reads the fonts used per glyph over CDP, which only Chromium has')
  await page.route('**/*.woff2', (route) => route.abort())
  await page.goto('/specimen')
  expect(await settleFonts(page)).toEqual(['Archivo error', 'Spline Sans Mono error'])
  // Arial and Liberation Sans kern 1 against 1; the fallback turns kerning off (DESIGN §8).
  await expect(page.locator('html')).toHaveAttribute('data-fonts', 'fallback')
  expect(await page.evaluate(() => getComputedStyle(document.body).fontKerning)).toBe('none')
  const measured = await measureDigits(page)
  // A machine with Archivo or Spline Sans Mono installed draws them anyway; the fallback
  // cannot be observed there, so say so rather than pass.
  const installed = [...new Set(Object.values(measured.fonts).flat().map((f) => f.familyName))].filter((name) =>
    /^(Archivo|Spline Sans Mono)/.test(name),
  )
  test.skip(installed.length > 0, `installed locally, fallback not observable: ${installed.join(', ')}`)
  expectUniform(measured)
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

test('keyboard focus is a 2px --focus outline on every control (assertion 12)', async ({ page }) => {
  await page.goto('/specimen')
  await expect(page.locator('[data-focus-specimen]')).toBeVisible()
  const controls = page.locator('button, input')
  const count = await controls.count()
  expect(count).toBe(12)
  const seen: string[] = []
  for (let i = 0; i < count; i++) {
    await tabToNext(page)
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      const s = getComputedStyle(el)
      // The surface the ring is drawn on: the control itself when inset, else what is behind it.
      let surface: Element | null = Number.parseFloat(s.outlineOffset) < 0 ? el : el.parentElement
      let behind = 'rgba(0, 0, 0, 0)'
      while (surface && behind === 'rgba(0, 0, 0, 0)') {
        behind = getComputedStyle(surface).backgroundColor
        surface = surface.parentElement
      }
      if (behind === 'rgba(0, 0, 0, 0)') behind = getComputedStyle(document.documentElement).backgroundColor
      return {
        text: el.textContent?.trim() || el.tagName,
        inset: el.className.includes('focus-ring-in') || el.className.includes('focus-on-action'),
        onAction: el.className.includes('focus-on-action'),
        style: s.outlineStyle,
        width: s.outlineWidth,
        color: s.outlineColor,
        offset: s.outlineOffset,
        behind,
      }
    })
    seen.push(ring.text)
    // A text field shows focus as its line, not a ring (DESIGN §3); checked below.
    if (ring.text === 'INPUT') {
      expect(ring.style).toBe('none')
      continue
    }
    expect(ring.style, ring.text).toBe('solid')
    expect(ring.width, ring.text).toBe('2px')
    expect(ring.color, ring.text).not.toBe(ACTION)
    expect(ring.color, ring.text).toBe(ring.onAction ? FOCUS_ON_ACTION : FOCUS)
    expect(ring.offset, ring.text).toBe(ring.inset ? '-2px' : '2px')
    expect(ring.color, `${ring.text}: ring drawn on its own colour`).not.toBe(ring.behind)
  }
  expect(seen).toEqual(['MO', 'BACK TO GROUP', 'TYPE A NAME', 'PAY THEO 18.00', 'MO', 'IR', 'TB', 'THEO B.18.00', '1', '2', '3', 'INPUT'])
  const line = await page.locator('#specimen-name + span').evaluate((el) => [getComputedStyle(el).borderBottomWidth, getComputedStyle(el).borderBottomColor])
  expect(line).toEqual(['2px', FOCUS])
})

test('pointer focus on a button draws no ring', async ({ page }) => {
  await page.goto('/specimen')
  const button = page.getByRole('button', { name: 'BACK TO GROUP' })
  await button.click()
  expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
})
