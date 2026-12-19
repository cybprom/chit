// Seeds groups through the dev console hook (window.chit), as a person at the console would.
import { type Browser, type BrowserContext, expect, type Page, type WebSocketRoute } from '@playwright/test'
import { SYNC_SOCKETS } from './ports.ts'

type Spend = { amountMinor: number; paidBy: string; among?: string[]; description?: string; date?: string }

export async function ready(page: Page) {
  await page.goto('/')
  await page.waitForFunction(() => window.chit !== undefined)
}

export async function seed(page: Page, group: { name: string; you: string; others: string[]; spends: Spend[] }): Promise<string> {
  await ready(page)
  const id = await page.evaluate(async ({ name, you, others, spends }) => {
    const chit = window.chit
    if (chit === undefined) throw new Error('no dev hook')
    const created = await chit.create(name, 'EUR', you)
    for (const other of others) await chit.member(other)
    for (const spend of spends) await chit.spend(spend)
    return created
  }, group)
  await expect(page.locator('h1')).toHaveText(group.name)
  // The spends land while the balance shows, and what they bring fades in (DESIGN §3 Motion 16):
  // checks of the seeded screen start with it still, however slowed its motions are.
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (!(a instanceof CSSTransition) && a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) a.finish()
  })
  return id
}

// 05-balance-four-people's figures: I owe Theo 18.00; Inés owes me 103.90 and Maya 42.50.
// Owed overall, so the plan asks nothing of me (DESIGN §10.34).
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

// I owe Theo 18.00 and nothing else; Maya owes Inés 61.40. The plan pays my debt as it
// stands, so its row is my move.
export const ONE_DEBT = {
  name: 'Lisbon, March',
  you: 'Aleks R.',
  others: ['Maya O.', 'Inés R.', 'Theo B.'],
  spends: [
    { amountMinor: 20780, paidBy: 'Inés R.', among: ['Inés R.', 'Maya O.'], description: 'Groceries' },
    { amountMinor: 8500, paidBy: 'Maya O.', among: ['Maya O.', 'Inés R.'], description: 'Cleaning' },
    { amountMinor: 3600, paidBy: 'Theo B.', among: ['Aleks R.', 'Theo B.'], description: 'Taxi to Alfama' },
  ],
}

// Four I owe and nobody owes me: the plan pays them as they stand, behind one summary row.
export const FOUR_DEBTS = {
  name: 'Ski house, Jan',
  you: 'Aleks R.',
  others: ['Theo B.', 'Priya S.', 'Jonas K.', 'Nkem A.', 'Hanna L.'],
  spends: [
    { amountMinor: 3600, paidBy: 'Theo B.', among: ['Aleks R.', 'Theo B.'], description: 'Lift passes' },
    { amountMinor: 12840, paidBy: 'Priya S.', among: ['Aleks R.', 'Priya S.'], description: 'Groceries' },
    { amountMinor: 2000, paidBy: 'Jonas K.', among: ['Aleks R.', 'Jonas K.'], description: 'Fuel' },
    { amountMinor: 1000, paidBy: 'Nkem A.', among: ['Aleks R.', 'Nkem A.'], description: 'Firewood' },
  ],
}

// 05-balance-nine-people and 09-settle-1-action-view: I owe Theo 18.00 and Priya 64.20; Inés
// owes me 35.00, Maya 15.00, Jonas 10.00; Jonas owes Nkem 22.20. The plan has me pay Nkem
// 22.20, whom I share nothing with. Sam and Hanna are settled with me.
export const SKI_HOUSE = {
  name: 'Ski house, Jan',
  you: 'Aleks R.',
  others: ['Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Jonas K.', 'Sam W.', 'Nkem A.', 'Hanna L.'],
  spends: [
    { amountMinor: 3600, paidBy: 'Theo B.', among: ['Aleks R.', 'Theo B.'], description: 'Lift passes' },
    { amountMinor: 12840, paidBy: 'Priya S.', among: ['Aleks R.', 'Priya S.'], description: 'Groceries' },
    { amountMinor: 7000, paidBy: 'Aleks R.', among: ['Aleks R.', 'Inés R.'], description: 'Fondue night' },
    { amountMinor: 3000, paidBy: 'Aleks R.', among: ['Aleks R.', 'Maya O.'], description: 'Sled hire' },
    { amountMinor: 2000, paidBy: 'Aleks R.', among: ['Aleks R.', 'Jonas K.'], description: 'Fuel' },
    { amountMinor: 4440, paidBy: 'Nkem A.', among: ['Nkem A.', 'Jonas K.'], description: 'Firewood' },
  ],
}

// 09-settle-nothing-to-simplify: I owe Maya 12.40 and Jonas owes Maya 8.00.
export const FLAT_4B = {
  name: 'Flat 4B',
  you: 'Aleks R.',
  others: ['Maya O.', 'Jonas K.'],
  spends: [
    { amountMinor: 2480, paidBy: 'Maya O.', among: ['Aleks R.', 'Maya O.'], description: 'Cleaning' },
    { amountMinor: 1600, paidBy: 'Maya O.', among: ['Jonas K.', 'Maya O.'], description: 'Bin bags' },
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
// Silenced, every socket stays open and nothing crosses it either way: a dead link that
// still looks open, or a tab killed without a close, as each side sees the other.
export async function link(context: BrowserContext) {
  let up = true
  let silent = false
  let refused = 0
  const open = new Set<WebSocketRoute>()
  await context.routeWebSocket(SYNC_SOCKETS, async (ws) => {
    if (!up) {
      refused += 1
      return ws.close({ code: 1001 })
    }
    const server = ws.connectToServer()
    ws.onMessage((message) => {
      if (!silent) server.send(message)
    })
    server.onMessage((message) => {
      if (!silent) ws.send(message)
    })
    open.add(ws)
    ws.onClose(() => {
      open.delete(ws)
      server.close()
    })
  })
  return {
    silence(on: boolean) {
      silent = on
    },
    async cut() {
      up = false
      for (const ws of [...open]) await ws.close({ code: 1001 })
    },
    restore() {
      up = true
    },
    // Attempts turned away while cut: each one doubles the driver's backoff window.
    refused: () => refused,
  }
}

// Aleks creates Lisbon, March and invites Theo; Theo joins on a second profile. Both online.
export async function twoPhones(browser: Browser) {
  const aleks = await browser.newContext()
  const theo = await browser.newContext()
  const a = await aleks.newPage()
  const t = await theo.newPage()
  const aNet = await link(aleks)
  const tNet = await link(theo)
  await seed(a, { name: 'Lisbon, March', you: 'Aleks R.', others: ['Theo B.'], spends: [] })
  await expect(a.locator('[data-sync-footer]')).toHaveText('Up to date')
  const invite = await a.evaluate(() => window.chit?.invite('Theo B.'))
  if (invite === undefined) throw new Error('no invite')
  // The server learns the invite from the record before anyone can redeem it (ADR-0019).
  await expect(a.locator('[data-sync-footer]')).toHaveText('Up to date')
  await ready(t)
  expect(await t.evaluate((url) => window.chit?.join(url), invite)).toBe('joined')
  await expect(t.locator('h1')).toHaveText('Lisbon, March')
  return { a, t, aNet, tNet, close: async () => Promise.all([aleks.close(), theo.close()]) }
}
