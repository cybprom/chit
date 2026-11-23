// Seeds groups through the dev console hook (window.tally), as a person at the console would.
import { type BrowserContext, expect, type Page, type WebSocketRoute } from '@playwright/test'

export const ACTION = 'rgb(242, 194, 48)'

type Spend = { amountMinor: number; paidBy: string; among?: string[]; description?: string }

export async function ready(page: Page) {
  await page.goto('/')
  await page.waitForFunction(() => window.tally !== undefined)
}

export async function seed(page: Page, group: { name: string; you: string; others: string[]; spends: Spend[] }): Promise<string> {
  await ready(page)
  const id = await page.evaluate(async ({ name, you, others, spends }) => {
    const tally = window.tally
    if (tally === undefined) throw new Error('no dev hook')
    const created = await tally.create(name, 'EUR', you)
    for (const other of others) await tally.member(other)
    for (const spend of spends) await tally.spend(spend)
    return created
  }, group)
  await expect(page.locator('h1')).toHaveText(group.name)
  return id
}

// 05-balance-four-people's figures: I owe Theo 18.00; Inés owes me 103.90 and Maya 42.50.
export const LISBON = {
  name: 'Lisbon, March',
  you: 'Aleks R.',
  others: ['Maya O.', 'Inés R.', 'Theo B.'],
  spends: [
    { amountMinor: 20780, paidBy: 'Aleks R.', among: ['Aleks R.', 'Inés R.'], description: 'Groceries' },
    { amountMinor: 8500, paidBy: 'Aleks R.', among: ['Aleks R.', 'Maya O.'], description: 'Cleaning' },
    { amountMinor: 3600, paidBy: 'Theo B.', among: ['Aleks R.', 'Theo B.'], description: 'Taxi to Alfama' },
  ],
}

// Only owed to me: nothing is my move.
export const SQUARE_FOR_ME = {
  name: 'Porto',
  you: 'Aleks R.',
  others: ['Inés R.'],
  spends: [{ amountMinor: 20780, paidBy: 'Aleks R.', description: 'Groceries' }],
}

// 05-balance-nine-people: four I owe (one summary row), three who owe me, Hanna settled.
export const SKI_HOUSE = {
  name: 'Ski house, Jan',
  you: 'Aleks R.',
  others: ['Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Jonas K.', 'Sam W.', 'Nkem A.', 'Hanna L.'],
  spends: [
    { amountMinor: 3600, paidBy: 'Theo B.', among: ['Aleks R.', 'Theo B.'], description: 'Lift passes' },
    { amountMinor: 12840, paidBy: 'Priya S.', among: ['Aleks R.', 'Priya S.'], description: 'Groceries' },
    { amountMinor: 2000, paidBy: 'Jonas K.', among: ['Aleks R.', 'Jonas K.'], description: 'Fuel' },
    { amountMinor: 1000, paidBy: 'Nkem A.', among: ['Aleks R.', 'Nkem A.'], description: 'Firewood' },
    { amountMinor: 7000, paidBy: 'Aleks R.', among: ['Aleks R.', 'Inés R.'], description: 'Fondue night' },
    { amountMinor: 3000, paidBy: 'Aleks R.', among: ['Aleks R.', 'Maya O.'], description: 'Sled hire' },
    { amountMinor: 946, paidBy: 'Aleks R.', among: ['Aleks R.', 'Sam W.'], description: 'Coffee' },
  ],
}

// Four who owe me: the compact owed-to-you list (06-add-expense-saved-2).
export const FLAT = {
  name: 'Flat 4B',
  you: 'Aleks R.',
  others: ['Inés R.', 'Maya O.', 'Jonas K.', 'Sam W.'],
  spends: [{ amountMinor: 20000, paidBy: 'Aleks R.', description: 'Rent deposit' }],
}

// No expenses yet (05-balance-no-expenses).
export const EMPTY = { name: 'Ski house, Jan', you: 'Aleks R.', others: ['Theo B.', 'Priya S.'], spends: [] }

// Nobody owes anybody (DESIGN §10.17).
export const SQUARE = {
  name: 'Porto',
  you: 'Aleks R.',
  others: ['Theo B.'],
  spends: [
    { amountMinor: 3600, paidBy: 'Aleks R.', description: 'Taxi' },
    { amountMinor: 3600, paidBy: 'Theo B.', description: 'Dinner' },
  ],
}

// The dark design's checks, for the tests still marked fixme until their screens are
// rebuilt (ADR-0020). New tests use assertions.ts.
// Pixels within a small distance of --action in a screenshot of the whole page.
export async function actionPixels(page: Page): Promise<number> {
  const png = (await page.screenshot({ fullPage: true })).toString('base64')
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('no canvas')
    context.drawImage(image, 0, 0)
    const { data: px } = context.getImageData(0, 0, image.width, image.height)
    let count = 0
    for (let i = 0; i < px.length; i += 4) {
      const d = Math.abs((px[i] ?? 0) - 242) + Math.abs((px[i + 1] ?? 0) - 194) + Math.abs((px[i + 2] ?? 0) - 48)
      if (d <= 24) count += 1
    }
    return count
  }, png)
}

// Every element painted --action, as text, fill or border, with its nearest row or button.
export async function actionElements(page: Page) {
  return page.evaluate((action) => {
    return [...document.querySelectorAll('body *')]
      .filter((el) => {
        const s = getComputedStyle(el)
        const borders = [s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor].filter(
          (_, i) => Number.parseFloat([s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth][i] ?? '0') > 0,
        )
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')
        return s.backgroundColor === action || (hasText && s.color === action) || borders.includes(action)
      })
      .map((el) => {
        const owner = el.closest('li, button')
        return { owner: owner?.tagName ?? '', ownerText: owner?.textContent ?? '', index: owner?.tagName === 'LI' ? [...(owner.parentElement?.children ?? [])].indexOf(owner) : -1 }
      })
  }, ACTION)
}

// The link to the sync server, cut and restored. setOffline leaves an open WebSocket
// alone, so the socket is closed here; the driver, transport and server stay real.
export async function link(context: BrowserContext) {
  let up = true
  const open = new Set<WebSocketRoute>()
  await context.routeWebSocket(/:8787\/g\//, async (ws) => {
    if (!up) return ws.close({ code: 1001 })
    const server = ws.connectToServer()
    open.add(ws)
    ws.onClose(() => {
      open.delete(ws)
      server.close()
    })
  })
  return {
    async cut() {
      up = false
      for (const ws of [...open]) await ws.close({ code: 1001 })
    },
    restore() {
      up = true
    },
  }
}
