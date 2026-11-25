// DESIGN §5 assertions that can be read off a rendered screen, as one set of checks every
// built screen runs on live data. Colours are DESIGN §1, as the browser computes them.
import { expect, type Page } from '@playwright/test'
import { expectFiguresFace } from './figures.ts'
import { tabToNext } from './touch.ts'

const rgb = (hex: string): string => {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

export const INK = rgb('#1D2920')
export const PAGE = rgb('#E8ECE3')
export const SURFACE = rgb('#FFFFFF')
export const TERRACOTTA = [rgb('#A94B25'), rgb('#8E3D1D'), rgb('#B65A33')]
export const WASH = rgb('#F7E7DD')
export const INACTIVE = rgb('#D9DFD3')
export const LINE = rgb('#E3E7DF')
export const SCRIM = rgb('#B6BDAF')
export const PERSON = ['#E4E0D8', '#F3DE9A', '#F6C3A6', '#F1C6CF', '#CFE0BE', '#C7DCEB', '#D9E6A6', '#BFE3D6', '#E6D7C3'].map(rgb)
export const PLACEHOLDER = rgb('#738177')

// Every colour the token system has (DESIGN §1); anything else is off-system (assertion 14).
const PALETTE = [
  '#E8ECE3', '#FFFFFF', '#F2F4EF', '#DFE6D9', '#D9DFD3', '#EEF1EA', '#D6DDD1', '#E9EDE5', '#E3E7DF', '#CBD3C6', '#B6BDAF',
  '#1D2920', '#4F5C54', '#738177', '#A94B25', '#8E3D1D', '#B65A33', '#F7E7DD', '#EBCFC0', '#F4F1E8', '#C3CDC4', '#1F1D1A',
].map(rgb)
const RADII = ['0px', '999px', '28px', '26px', '24px', '22px', '20px', '18px', '16px', '14px', '10px', '11px', '6px', '3px', '2px']

// Every element painted with terracotta or the wash, with the row or button it belongs to.
export async function moveElements(page: Page) {
  return page.evaluate(
    ({ terracotta, wash }) =>
      [...document.querySelectorAll('body *')]
        .filter((el) => {
          const bg = getComputedStyle(el).backgroundColor
          return terracotta.includes(bg) || bg === wash
        })
        .map((el) => ({
          tag: el.tagName,
          fill: terracotta.includes(getComputedStyle(el).backgroundColor) ? 'terracotta' : 'wash',
          text: el.textContent ?? '',
        })),
    { terracotta: TERRACOTTA, wash: WASH },
  )
}

// Pixels of terracotta or wash fill in a screenshot of the whole page (DESIGN §5, 01–05).
// Only solid fill counts: a pixel whose 3×3 neighbourhood all matches. Both colours are only
// ever fills (assertion 06), and antialiased edges elsewhere (text fringes on Linux, circle
// edges) land near the light wash one pixel at a time.
export async function movePixels(page: Page): Promise<number> {
  const png = (await page.screenshot({ fullPage: true })).toString('base64')
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    const { width, height } = image
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('no canvas')
    context.drawImage(image, 0, 0)
    const { data: px } = context.getImageData(0, 0, width, height)
    const near = (i: number, [r, g, b]: number[], within: number) =>
      Math.abs((px[i] ?? 0) - (r ?? 0)) + Math.abs((px[i + 1] ?? 0) - (g ?? 0)) + Math.abs((px[i + 2] ?? 0) - (b ?? 0)) <= within
    const fill = new Uint8Array(width * height)
    for (let p = 0; p < width * height; p++) fill[p] = near(p * 4, [169, 75, 37], 24) || near(p * 4, [247, 231, 221], 6) ? 1 : 0
    let count = 0
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        let solid = true
        for (let dy = -1; dy <= 1 && solid; dy++) for (let dx = -1; dx <= 1 && solid; dx++) solid = fill[(y + dy) * width + x + dx] === 1
        if (solid) count += 1
      }
    }
    return count
  }, png)
}

// 06: terracotta is a fill and nothing else: never text, a border, an outline or a caret.
export async function expectTerracottaOnlyAsFill(page: Page) {
  const offenders = await page.evaluate((terracotta) => {
    return [...document.querySelectorAll('body *')].flatMap((el) => {
      const s = getComputedStyle(el)
      const sides = ['Top', 'Right', 'Bottom', 'Left'] as const
      const borders = sides.filter((side) => Number.parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0).map((side) => s.getPropertyValue(`border-${side.toLowerCase()}-color`))
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')
      const bad = [hasText && terracotta.includes(s.color), borders.some((c) => terracotta.includes(c)), terracotta.includes(s.outlineColor), terracotta.includes(s.caretColor)]
      return bad.some(Boolean) ? [el.outerHTML.slice(0, 80)] : []
    })
  }, TERRACOTTA)
  expect(offenders, 'terracotta as text, border, outline or caret (assertion 06)').toEqual([])
}

// 07: --ink as a fill only on the dark card.
export async function darkCards(page: Page): Promise<string[]> {
  return page.evaluate((ink) => [...document.querySelectorAll('body *')].filter((el) => getComputedStyle(el).backgroundColor === ink).map((el) => (el.hasAttribute('data-attend') ? 'attend' : el.outerHTML.slice(0, 80))), INK)
}

// 08: no sign before a figure.
async function expectNoSigns(page: Page) {
  const signed = await page.evaluate(() => document.body.textContent?.match(/[+\-−]\s*\d+[.,]\d/g) ?? [])
  expect(signed, 'a figure printed with a sign (assertion 08)').toEqual([])
}

// 09: every element holding a digit is tabular.
async function expectTabular(page: Page) {
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && /\d/.test(n.textContent ?? '')))
      .filter((el) => !getComputedStyle(el).fontVariantNumeric.includes('tabular-nums'))
      .map((el) => el.outerHTML.slice(0, 80)),
  )
  expect(offenders, 'digits without tabular-nums (assertion 09)').toEqual([])
}

// 10: text with no digit in it is in the words face.
async function expectWordsFace(page: Page) {
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .map((el) => ({ el, text: [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim() }))
      .filter(({ text }) => /\p{L}{2}/u.test(text) && !/\d/.test(text) && !/^(?:Fr|[A-Z]{3})$/.test(text))
      // WebKit reports the family unquoted.
      .filter(({ el }) => !getComputedStyle(el).fontFamily.replaceAll('"', '').startsWith('Bricolage Grotesque,'))
      .map(({ text, el }) => `"${text}" in ${getComputedStyle(el).fontFamily}`),
  )
  expect(offenders, 'words outside Bricolage Grotesque (assertion 10)').toEqual([])
}

// 11: each text against the surface behind it: 4.5 at 16px and up, 5.5 below, 3 for
// placeholder and inactive labels.
async function expectContrast(page: Page) {
  const failures = await page.evaluate((placeholder) => {
    const channels = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number)
    const lum = (c: string) => {
      const [r = 0, g = 0, b = 0] = channels(c).map((v) => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const behind = (el: Element): string => {
      for (let at: Element | null = el; at !== null; at = at.parentElement) {
        const bg = getComputedStyle(at).backgroundColor
        const alpha = channels(bg)[3]
        if (bg !== 'rgba(0, 0, 0, 0)' && alpha !== 0) return bg
      }
      return getComputedStyle(document.documentElement).backgroundColor
    }
    return [...document.querySelectorAll('body *')]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== ''))
      .filter((el) => el.getClientRects().length > 0 && el.closest('[inert]') === null)
      .flatMap((el) => {
        const s = getComputedStyle(el)
        const [a, b] = [lum(s.color), lum(behind(el))]
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
        const floor = s.color === placeholder ? 3 : Number.parseFloat(s.fontSize) >= 16 ? 4.5 : 5.5
        return ratio + 0.005 < floor ? [`"${el.textContent?.trim().slice(0, 30)}" ${ratio.toFixed(2)} < ${floor}`] : []
      })
  }, PLACEHOLDER)
  expect(failures, 'text under its contrast floor (assertion 11)').toEqual([])
}

// 13: no shadow; every radius a radius token.
async function expectShadowsAndRadii(page: Page) {
  const offenders = await page.evaluate((radii) =>
    [...document.querySelectorAll('body *')].flatMap((el) => {
      const s = getComputedStyle(el)
      const corners = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomLeftRadius, s.borderBottomRightRadius]
      const bad = s.boxShadow !== 'none' || s.textShadow !== 'none' || corners.some((c) => !radii.includes(c))
      return bad ? [`${el.outerHTML.slice(0, 80)} ${s.boxShadow} ${corners.join(' ')}`] : []
    }),
  RADII)
  expect(offenders, 'a shadow or an off-token radius (assertion 13)').toEqual([])
}

// 14 and 23: every colour drawn is a token; a person colour only fills an initials circle.
async function expectPalette(page: Page) {
  const offenders = await page.evaluate(
    ({ palette, person }) =>
      [...document.querySelectorAll('body *')].flatMap((el) => {
        if (el.closest('svg') !== null && el.tagName !== 'svg') return []
        const s = getComputedStyle(el)
        const seen: string[] = []
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')
        if (hasText || el.tagName === 'svg') seen.push(s.color)
        if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') seen.push(s.backgroundColor)
        for (const side of ['top', 'right', 'bottom', 'left']) {
          if (Number.parseFloat(s.getPropertyValue(`border-${side}-width`)) > 0) seen.push(s.getPropertyValue(`border-${side}-color`))
        }
        const offPalette = seen.filter((c) => !palette.includes(c) && !person.includes(c))
        // The one place a person colour may be: the fill of an initials circle.
        const fill = el.hasAttribute('data-initials') ? s.backgroundColor : null
        const personOff = seen.some((c) => person.includes(c) && c !== fill)
        return offPalette.length > 0 || personOff ? [`${el.outerHTML.slice(0, 80)} ${seen.join(' ')}`] : []
      }),
    { palette: PALETTE, person: PERSON },
  )
  expect(offenders, 'an off-token colour, or a person colour off an initials circle (assertions 14, 23)').toEqual([])
}

// 13, with DESIGN §3 Motion, Opacity: once motion ends nothing visible rests below opacity
// 1, except the screen behind an open sheet. Collapsed, inert content is not on screen.
async function expectNoResting(page: Page) {
  // An endless animation (the amount's blinking caret) never settles; it is not motion to wait out.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY))
  const dimmed = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => el.closest('[inert], .behind-sheet') === null && el.getClientRects().length > 0)
      .filter((el) => Number.parseFloat(getComputedStyle(el).opacity) < 1)
      .map((el) => `${el.outerHTML.slice(0, 80)} at ${getComputedStyle(el).opacity}`),
  )
  expect(dimmed, 'an element resting below opacity 1 (DESIGN §3 Motion, Opacity)').toEqual([])
}

// 15: no clock time anywhere.
async function expectNoClock(page: Page) {
  expect(await page.evaluate(() => document.body.textContent?.match(/\b\d{1,2}:\d{2}\b|\b(?:am|pm)\b/gi) ?? [])).toEqual([])
}

// 20: nothing under 12px; every control at least 44px each way.
async function expectFloorAndTargets(page: Page) {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== ''))
      .filter((el) => Number.parseFloat(getComputedStyle(el).fontSize) < 12)
      .map((el) => el.outerHTML.slice(0, 80)),
  )
  expect(small, 'text under 12px (assertion 20)').toEqual([])
  const targets = await page.evaluate(() =>
    [...document.querySelectorAll('button, a, input, [role="button"]')]
      .filter((el) => el.closest('[inert]') === null && el.getClientRects().length > 0)
      .map((el) => ({ el: el.outerHTML.slice(0, 60), box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.height < 44 || box.width < 44)
      .map(({ el, box }) => `${el} ${box.width}×${box.height}`),
  )
  expect(targets, 'a control under 44px (assertion 20)').toEqual([])
}

// 24: a placeholder is never a field's only label. A field with one is named by visible
// text, a <label> or aria-labelledby, and that name is not the placeholder.
async function expectPlaceholdersLabelled(page: Page) {
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].flatMap((el) => {
      const placeholder = el.getAttribute('placeholder')
      if (placeholder === null || placeholder === '') return []
      const shown = (n: Element | null): n is Element => n !== null && n.getClientRects().length > 0 && (n.textContent ?? '').trim() !== ''
      const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)
      const candidates: (Element | null)[] = [...(el.labels ?? []), ...ids.map((id) => document.getElementById(id))]
      const names = candidates.filter(shown).map((n) => (n.textContent ?? '').trim())
      return names.length > 0 && !names.includes(placeholder) ? [] : [el.outerHTML.slice(0, 80)]
    }),
  )
  expect(offenders, 'a field named only by its placeholder (assertion 24)').toEqual([])
}

// Every assertion that reads off the rendered screen as it stands: 06, 08–11, 13–15, 20,
// 23–25. The action rule (01–05) and the attend rule (07) depend on the screen's data, so
// each screen's own tests make them.
export async function expectScreenAssertions(page: Page) {
  await expectTerracottaOnlyAsFill(page)
  await expectNoSigns(page)
  await expectTabular(page)
  await expectWordsFace(page)
  await expectContrast(page)
  await expectShadowsAndRadii(page)
  await expectNoResting(page)
  await expectPalette(page)
  await expectNoClock(page)
  await expectFloorAndTargets(page)
  await expectPlaceholdersLabelled(page)
  await expectFiguresFace(page)
}

// 12: tab through every control; each shows a 2px ring 2px out, --ink, or --page inside the
// dark card, never terracotta and never the colour behind it. A text field instead shows
// its 1.5px --ink border and no outline (DESIGN §3 Focus). Returns the controls in order.
export async function expectFocusRings(page: Page, count: number): Promise<string[]> {
  const seen: string[] = []
  for (let i = 0; i < count; i++) {
    await tabToNext(page)
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      const s = getComputedStyle(el)
      const field = el.matches('input, textarea')
      const box = field ? (el.closest<HTMLElement>('[data-field]') ?? el) : el
      let behind = 'rgba(0, 0, 0, 0)'
      for (let at = el.parentElement; at !== null && behind === 'rgba(0, 0, 0, 0)'; at = at.parentElement) behind = getComputedStyle(at).backgroundColor
      return {
        text: el.getAttribute('aria-label') ?? (el.textContent?.trim() || el.tagName),
        field,
        border: getComputedStyle(box).borderTopColor,
        boxOutline: getComputedStyle(box).outlineStyle,
        onCard: el.closest('[data-attend]') !== null,
        style: s.outlineStyle,
        width: s.outlineWidth,
        color: s.outlineColor,
        offset: s.outlineOffset,
        behind,
      }
    })
    seen.push(ring.text)
    if (ring.field) {
      expect(ring.style, `${ring.text}: a field has no ring`).toBe('none')
      expect(ring.boxOutline, `${ring.text}: a field's box has no ring`).toBe('none')
      expect(ring.border, `${ring.text}: a focused field's border is --ink`).toBe(INK)
      continue
    }
    expect(ring.style, ring.text).toBe('solid')
    expect(ring.width, ring.text).toBe('2px')
    expect(ring.offset, ring.text).toBe('2px')
    expect(TERRACOTTA, ring.text).not.toContain(ring.color)
    expect(ring.color, ring.text).toBe(ring.onCard ? PAGE : INK)
    expect(ring.color, `${ring.text}: the ring is the colour behind it`).not.toBe(ring.behind)
  }
  return seen
}
