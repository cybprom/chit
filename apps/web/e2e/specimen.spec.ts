import { expect, type Page, test } from '@playwright/test'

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

// Width of each digit run per type token; uniform figures give one width per token.
async function digitWidths(page: Page) {
  return page.evaluate((types) => {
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
    }
    return out
  }, TYPES)
}

function expectUniform(widths: Record<string, number[]>) {
  for (const [t, list] of Object.entries(widths)) {
    const spread = Math.max(...list) - Math.min(...list)
    expect(spread, `type-${t}: ${list.join(', ')}`).toBeLessThan(0.01)
  }
}

test('outside /specimen nothing renders but --field', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#root')).toBeEmpty()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(15, 42, 40)')
})

test('the specimen prints a value for every token', async ({ page }) => {
  await page.goto('/specimen')
  const tokens = page.locator('[data-token]')
  await expect(tokens.first()).toBeVisible()
  // 13 fills, 6 inks, 2 on-colours, 18 type, 13 spacing, 2 size, 5 motion, 5 focus.
  await expect(tokens).toHaveCount(64)
  for (const text of await tokens.allTextContents()) {
    expect(text.trim().split(' ').length, text).toBeGreaterThan(1)
  }
})

test('digits are uniform in the real faces (assertion 09)', async ({ page }) => {
  await page.goto('/specimen')
  expect(await settleFonts(page)).toEqual(['Archivo loaded', 'Spline Sans Mono loaded'])
  expectUniform(await digitWidths(page))
})

test('digits stay uniform with webfonts blocked (DESIGN failure mode 2)', async ({ page }) => {
  await page.route('**/*.woff2', (route) => route.abort())
  await page.goto('/specimen')
  expect(await settleFonts(page)).toEqual(['Archivo error', 'Spline Sans Mono error'])
  expectUniform(await digitWidths(page))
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
  expect(count).toBe(11)
  const seen: string[] = []
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab')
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
    expect(ring.style, ring.text).toBe('solid')
    expect(ring.width, ring.text).toBe('2px')
    expect(ring.color, ring.text).not.toBe(ACTION)
    expect(ring.color, ring.text).toBe(ring.onAction ? FOCUS_ON_ACTION : FOCUS)
    expect(ring.offset, ring.text).toBe(ring.inset ? '-2px' : '2px')
    expect(ring.color, `${ring.text}: ring drawn on its own colour`).not.toBe(ring.behind)
  }
  expect(seen).toEqual(['MO', 'BACK TO GROUP', 'PAY THEO 18.00', 'MO', 'IR', 'TB', 'THEO B.18.00', '1', '2', '3', 'INPUT'])
})

test('pointer focus on a button draws no ring', async ({ page }) => {
  await page.goto('/specimen')
  const button = page.getByRole('button', { name: 'BACK TO GROUP' })
  await button.click()
  expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
})
