// Two phones on a deployed app, through the screens only: one creates a group and invites,
// the other joins by the link, and each sees the other's expense. Leaves one small group on
// the relay, as production has no way to delete one.
// Run: PLAYWRIGHT_CHANNEL=chrome node e2e/live.ts https://app.example.dev
import { chromium, devices, expect, type Page } from '@playwright/test'

const app = process.argv[2]
if (app === undefined) throw new Error('usage: live.ts <app url>')
const GROUP = 'Deploy check'
const slow = { timeout: 30_000 }
const footer = '[data-sync-footer]'
const refused: string[] = []

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {})
const phone = async (): Promise<Page> => {
  const context = await browser.newContext({ ...devices['Pixel 7'] })
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) refused.push(message.text())
  })
  return page
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const spend = async (page: Page, open: string, what: string, digits: string) => {
  await button(page, open).tap()
  await expect(page.locator('[data-keypad]')).toHaveCSS('translate', 'none')
  await page.getByLabel('What was it for?').fill(what)
  await page.locator('[data-amount]').tap()
  for (const key of digits) await button(page, key).tap()
  await button(page, `Add ${digits}.00`).tap()
  await expect(page.locator('h1')).toHaveText(GROUP)
}

try {
  const ada = await phone()
  await ada.goto(app)
  await ada.getByLabel('What should people call you?').fill('Ada')
  await button(ada, 'Continue as Ada').tap()
  await button(ada, 'Start a group').tap()
  await ada.getByLabel('Group name').fill(GROUP)
  await ada.getByRole('textbox', { name: 'People', exact: true }).fill('Theo')
  await button(ada, 'Add').tap()
  await button(ada, `Create ${GROUP}`).tap()
  await expect(ada.locator('h1')).toHaveText(GROUP)
  await spend(ada, 'Add the first expense', 'Dinner', '42')
  const group = ada.url()

  await ada.getByRole('link', { name: /^You and / }).tap()
  await button(ada, 'Invite Theo').tap()
  const invite = (await ada.locator('[data-invite-link]').textContent()) ?? ''
  expect(invite.startsWith(`${new URL(app).origin}/j#`), 'the invite is a link to this address').toBe(true)
  await ada.goto(group)
  await expect(ada.locator(footer)).toHaveText('Up to date', slow)

  const theo = await phone()
  await theo.goto(invite)
  await button(theo, /^Join as /).tap()
  await expect(theo.locator('h1')).toHaveText(GROUP, slow)
  await expect(theo.locator('main')).toContainText('Dinner', slow)
  await spend(theo, 'Add', 'Taxi', '10')
  await expect(ada.locator('main')).toContainText('Taxi', slow)
  expect(refused, 'the Content Security Policy blocked nothing').toEqual([])
  console.log(`${app}: two phones joined and hold each other's expense`)
} finally {
  await browser.close()
}
