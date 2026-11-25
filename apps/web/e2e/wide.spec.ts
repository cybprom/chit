// Above phone width (12-wide-balance-laptop, DESIGN §10.22): every screen, sheet and the footer
// sit in one centred column on a page background that runs to the window's edges.
import { expect, type Locator, type Page, test } from '@playwright/test'
import { PAGE, SCRIM } from './assertions.ts'
import { LISBON, seed } from './seed.ts'

const WIDTH = 1440
const COLUMN = 480
const HEIGHT = 900

test.use({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1, isMobile: false, hasTouch: false })

async function expectInColumn(target: Locator) {
  const box = await target.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  expect(box.x).toBeGreaterThanOrEqual((WIDTH - COLUMN) / 2)
  expect(box.x + box.width).toBeLessThanOrEqual((WIDTH + COLUMN) / 2)
}

async function expectCentredColumn(target: Locator) {
  const box = await target.boundingBox()
  expect(box).toMatchObject({ x: (WIDTH - COLUMN) / 2, width: COLUMN })
}

// Every pixel either side of the column is the one colour, so nothing but the root paints there.
async function expectBleed(page: Page, colour: string) {
  await expect(page.locator('html')).toHaveCSS('background-color', colour)
  const side = (WIDTH - COLUMN) / 2
  for (const x of [0, side + COLUMN]) {
    const png = (await page.screenshot({ clip: { x, y: 0, width: side, height: HEIGHT } })).toString('base64')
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

test('balance: one centred column, footer inside it, page colour to the edges', async ({ page }) => {
  await seed(page, LISBON)
  await expectCentredColumn(page.locator('main').locator('..'))
  await expectInColumn(page.locator('h1'))
  await expectInColumn(page.getByRole('button', { name: 'Pay Theo 18.00' }))
  await expectInColumn(page.locator('[data-sync-footer]'))
  await expectBleed(page, PAGE)
})

test('a sheet opens in the same column, its scrim to the edges', async ({ page }) => {
  await seed(page, LISBON)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const keypad = page.locator('[data-keypad]')
  await expect(keypad).toHaveCSS('translate', 'none')
  await expectInColumn(keypad)
  await page.locator('main li button', { hasText: /^When/ }).click()
  const sheet = page.getByRole('dialog', { name: 'When was it?' })
  await expect(sheet).toHaveCSS('translate', 'none')
  await expectCentredColumn(sheet)
  expect(await sheet.evaluate((el) => Math.round(el.getBoundingClientRect().bottom))).toBe(HEIGHT)
  await expectBleed(page, SCRIM)
})
