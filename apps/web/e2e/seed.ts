// Seeds groups through the dev console hook (window.tally), as a person at the console would.
import { type BrowserContext, expect, type Page, type WebSocketRoute } from '@playwright/test'
import { SYNC_SOCKETS } from './ports.ts'

type Spend = { amountMinor: number; paidBy: string; among?: string[]; description?: string; date?: string }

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

// The link to the sync server, cut and restored. setOffline leaves an open WebSocket
// alone, so the socket is closed here; the driver, transport and server stay real.
export async function link(context: BrowserContext) {
  let up = true
  const open = new Set<WebSocketRoute>()
  await context.routeWebSocket(SYNC_SOCKETS, async (ws) => {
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
