// The installable app with no network (ADR-0011), and the sync footer's states 01–04 from the
// socket and session (DESIGN §3 Sync footer, §10.12; assertion 19).
import { type BrowserContext, expect, type Page, type WebSocketRoute } from '@playwright/test'
import { test } from './fixtures.ts'
import { expectFiguresFace } from './figures.ts'
import { LISBON, link, ready, seed } from './seed.ts'
import { tap, typeInto } from './touch.ts'
import { SYNC_SOCKETS } from './ports.ts'

const footer = '[data-sync-footer]'
const ME = 'Aleks R.'
// A network status message: the footer's own states, or anything that reports the link.
// Causal sentences ("changed it while offline") and first run's promise are not status.
const NETWORK_WORDS =
  /no signal|for signal|you(?:'|’)?re offline|you are offline|no connection|connecting|reconnect|network|internet|wi-?fi|\bsync|up to date|saved on this phone|held offline|catching up|try again|retry/i

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

// Every word on the page outside the footer.
const outsideFooter = (page: Page) =>
  page.locator('body').evaluate((body) => {
    const copy = body.cloneNode(true) as HTMLElement
    for (const el of copy.querySelectorAll('[data-sync-footer], script, style')) el.remove()
    return copy.textContent ?? ''
  })

// The worker has installed, which means its precache is complete.
const installed = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))

// After document.fonts settles: each face, and whether it loaded.
const faces = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all([...document.fonts].map((face) => face.loaded.catch(() => undefined)))
    return [...document.fonts].map((face) => `${face.family.replace(/"/g, '')}: ${face.status}`).sort()
  })

// First run, answered: the device knows its person's name.
async function named(page: Page) {
  await page.goto('/')
  await page.getByLabel('What should people call you?').fill(ME)
  await page.getByRole('button', { name: `Continue as ${ME}` }).click()
  // Stored, not just typed: a cold start reads it back.
  await expect(page.getByRole('heading', { name: 'No groups yet' })).toBeVisible()
  await page.waitForFunction(() => window.chit !== undefined)
}

// The one group's stored acknowledgement and the highest seq among its records: on a phone
// that wrote them all, held offline after a reload is the difference (ADR-0009, ADR-0014).
const storedAck = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ acked: number; top: number }>((resolve, reject) => {
        const open = indexedDB.open('chit')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction(['meta', 'records'])
          const keys = tx.objectStore('meta').getAllKeys()
          const records = tx.objectStore('records').getAll()
          tx.oncomplete = () => {
            const key = keys.result.map(String).find((k) => k.startsWith('acked:'))
            const get = open.result.transaction('meta').objectStore('meta').get(key ?? '')
            get.onsuccess = () => {
              const top = Math.max(0, ...records.result.map((r: { seq: number }) => r.seq))
              open.result.close()
              resolve({ acked: Number(get.result ?? 0), top })
            }
          }
        }
      }),
  )

async function coldStartOffline(context: BrowserContext, page: Page, path: string): Promise<Page> {
  await installed(page)
  await context.setOffline(true)
  for (const open of context.pages()) await open.close()
  const cold = await context.newPage()
  await cold.goto(path)
  return cold
}

test.describe('the installed app, with the network off (ADR-0011)', () => {
  test.skip(({ baseURL }) => baseURL === 'http://localhost:5174', 'the dev server registers no worker')

  test('a cold start with the network off renders the group list in the real fonts', async ({ page, context }) => {
    const network = await link(context)
    await named(page)
    const group = await seed(page, LISBON)
    await expect(page.locator(footer)).toHaveText('Up to date')
    // The footer reads the acknowledgement in memory; a cold start reads the stored one, written
    // after it. A person closes the app later than a test does.
    await expect.poll(() => storedAck(page).then(({ acked, top }) => top > 0 && acked === top)).toBe(true)
    await network.cut()
    const cold = await coldStartOffline(context, page, '/')

    await expect(cold.locator('h1')).toHaveText('Groups')
    await expect(cold.getByText(LISBON.name)).toBeVisible()
    expect(await faces(cold)).toEqual(['Bricolage Grotesque: loaded', 'Roboto Flex: loaded'])
    await expect(cold.locator('html')).not.toHaveAttribute('data-fonts', 'fallback')
    await expectFiguresFace(cold)
    await expect(cold.locator(footer)).toHaveText('Saved on this phone')

    // A deep link opens offline too: every navigation is answered with the shell.
    await cold.goto(`/g/${group}`)
    await expect(cold.locator('h1')).toHaveText(LISBON.name)
    expect(await faces(cold)).toEqual(['Bricolage Grotesque: loaded', 'Roboto Flex: loaded'])
  })

  test('every flow but joining completes with the network off, and nothing outside the footer speaks of the network (assertion 19)', async ({ page, context }) => {
    test.setTimeout(90_000)
    await link(context).then((network) => network.cut())
    await ready(page)
    const cold = await coldStartOffline(context, page, '/')

    await typeInto(cold, cold.getByLabel('What should people call you?'), ME)
    await tap(cold, button(cold, `Continue as ${ME}`))
    expect(await outsideFooter(cold)).not.toMatch(NETWORK_WORDS)
    await tap(cold, button(cold, 'Start a group'))
    await typeInto(cold, cold.getByLabel('Group name'), 'Lisbon, March')
    await typeInto(cold, cold.getByRole('textbox', { name: 'People', exact: true }), 'Maya O.')
    await tap(cold, button(cold, 'Add'))
    expect(await outsideFooter(cold)).not.toMatch(NETWORK_WORDS)
    await tap(cold, button(cold, 'Create Lisbon, March'))
    await expect(cold.locator('h1')).toHaveText('Lisbon, March')
    expect(await outsideFooter(cold)).not.toMatch(NETWORK_WORDS)

    await tap(cold, button(cold, 'Add the first expense'))
    await expect(cold.locator('[data-keypad]')).toHaveCSS('translate', 'none')
    await typeInto(cold, cold.getByLabel('What was it for?'), 'Dinner at Ramiro')
    await tap(cold, cold.locator('[data-amount]'))
    for (const key of '42') await tap(cold, button(cold, key))
    expect(await outsideFooter(cold)).not.toMatch(NETWORK_WORDS)
    await tap(cold, button(cold, 'Add 42.00'))
    await expect(cold.locator('h1')).toHaveText('Lisbon, March')
    await expect(cold.locator(footer)).toHaveText(/^\d+ held offline$/)
    expect(await outsideFooter(cold)).not.toMatch(NETWORK_WORDS)

    await tap(cold, cold.locator('section', { has: cold.getByRole('heading', { name: 'Recent' }) }).getByRole('link', { name: /Dinner at Ramiro/ }))
    await expect(cold.locator('h1')).toHaveText('Dinner at Ramiro')
    expect(await outsideFooter(cold)).not.toMatch(NETWORK_WORDS)
    await tap(cold, button(cold, 'Remove'))
    await expect(button(cold, 'Put it back')).toBeVisible()
    await tap(cold, button(cold, 'Put it back'))
    expect(await outsideFooter(cold)).not.toMatch(NETWORK_WORDS)

    await cold.goBack()
    await tap(cold, cold.getByRole('link', { name: 'See all' }))
    await expect(cold.locator('h1')).toHaveText('History')
    expect(await outsideFooter(cold)).not.toMatch(NETWORK_WORDS)
  })

  test('the app is installable: a manifest with the theme’s page colour and icons, and a worker controlling the page', async ({ page, context, browserName }) => {
    await ready(page)
    await installed(page)
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href
      return href === undefined ? undefined : ((await (await fetch(href)).json()) as { name: string; display: string; start_url: string; background_color: string; icons: { src: string; sizes: string; purpose: string }[] })
    })
    expect(manifest).toMatchObject({ name: 'Chit', display: 'standalone', start_url: '/', background_color: '#E8ECE3' })
    expect(manifest?.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable'])
    for (const icon of manifest?.icons ?? []) expect((await page.request.get(icon.src)).headers()['content-type']).toBe('image/png')
    await page.reload()
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
    // Chromium's own verdict on installability.
    if (browserName === 'chromium') {
      const cdp = await context.newCDPSession(page)
      const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
      expect(installabilityErrors).toEqual([])
    }
  })
})

// A link to the sync server that can be cut, and that can hold the server's acks after the
// first, so a session stays catching up until they are let through. Driver, transport and
// server stay real.
async function slowLink(context: BrowserContext) {
  let up = true
  let holding = false
  const open = new Set<WebSocketRoute>()
  const held: (() => void)[] = []
  await context.routeWebSocket(SYNC_SOCKETS, (ws) => {
    if (!up) return ws.close({ code: 1001 })
    const server = ws.connectToServer()
    open.add(ws)
    let acks = 0
    ws.onMessage((message) => server.send(message))
    server.onMessage((message) => {
      let t: unknown
      try {
        t = typeof message === 'string' ? (JSON.parse(message) as { t?: unknown }).t : undefined
      } catch {}
      if (t === 'ack' && holding && acks++ > 0) held.push(() => ws.send(message))
      else ws.send(message)
    })
    ws.onClose(() => {
      open.delete(ws)
      server.close()
    })
    server.onClose(() => ws.close())
  })
  return {
    async cut() {
      up = false
      for (const ws of [...open]) await ws.close({ code: 1001 })
    },
    restore({ holdAcks }: { holdAcks: boolean }) {
      holding = holdAcks
      up = true
    },
    release() {
      holding = false
      for (const send of held.splice(0)) send()
    },
  }
}

test.describe('the sync footer from socket and session (DESIGN §3 Sync footer)', () => {
  test('03: catching up shows both counts and a bar filled to them; under reduced motion the bar steps and the words carry it', async ({ browser }) => {
    test.setTimeout(120_000)
    const aleks = await browser.newContext()
    const theo = await browser.newContext()
    const a = await aleks.newPage()
    const t = await theo.newPage()
    await t.emulateMedia({ reducedMotion: 'reduce' })
    const tNet = await slowLink(theo)
    await seed(a, { name: 'Lisbon, March', you: ME, others: ['Theo B.'], spends: [] })
    await expect(a.locator(footer)).toHaveText('Up to date')
    const invite = await a.evaluate(() => window.chit?.invite('Theo B.'))
    if (invite === undefined) throw new Error('no invite')
    await expect(a.locator(footer)).toHaveText('Up to date')
    await ready(t)
    expect(await t.evaluate((url) => window.chit?.join(url), invite)).toBe('joined')
    await expect(t.locator(footer)).toHaveText('Up to date')

    // Theo is cut off and writes one; Aleks writes two that reach the server.
    await tNet.cut()
    await expect(t.locator(footer)).toHaveText('Saved on this phone')
    await t.evaluate(() => window.chit?.spend({ amountMinor: 1100, paidBy: 'Theo B.', description: 'Tram' }))
    await expect(t.locator(footer)).toHaveText('1 held offline')
    await a.evaluate(() => window.chit?.spend({ amountMinor: 3600, paidBy: 'Aleks R.', description: 'Taxi' }))
    await a.evaluate(() => window.chit?.spend({ amountMinor: 2000, paidBy: 'Aleks R.', description: 'Fuel' }))
    await expect(a.locator(footer)).toHaveText('Up to date')

    // Back: Aleks's two arrive and are stored; the server's ack of Theo's is held.
    tNet.restore({ holdAcks: true })
    await expect(t.locator(footer)).toHaveText('Catching up, 2 of 3', { timeout: 45_000 })
    await expect(t.locator(`${footer} .type-figure-plain`)).toHaveText(['2', '3'])
    await expectFiguresFace(t)
    const bar = t.locator(`${footer} svg[data-catch-up]`)
    expect(await bar.boundingBox()).toMatchObject({ width: 48, height: 4 })
    await expect(bar).toHaveAttribute('aria-hidden', 'true')
    await expect(t.locator(`${footer} circle`)).toHaveCount(0)
    const [track, fill] = await bar.locator('g rect').evaluateAll((rects) =>
      rects.map((r) => ({ fill: getComputedStyle(r).fill, translate: getComputedStyle(r).translate, transition: getComputedStyle(r).transitionDuration })),
    )
    expect(track?.fill).toBe('rgb(203, 211, 198)')
    expect(fill).toEqual({ fill: 'rgb(79, 92, 84)', translate: '-16px', transition: '0s' })
    // A screen reader hears the words; the bar is decoration.
    await expect(t.getByRole('status')).toHaveText('Catching up, 2 of 3')

    tNet.release()
    await expect(t.locator(footer)).toHaveText('Up to date')
    await Promise.all([aleks.close(), theo.close()])
  })

  test('03 fills with motion when motion is allowed', async ({ page }) => {
    await seed(page, LISBON)
    // The bar's transition is a property of its class, read off a rendered bar.
    const duration = await page.evaluate(() => {
      const probe = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
      probe.setAttribute('class', 'catch-up-motion')
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.append(probe)
      document.body.append(svg)
      const style = getComputedStyle(probe)
      const out = `${style.transitionProperty} ${style.transitionDuration}`
      svg.remove()
      return out
    })
    expect(duration).toBe('translate 0.18s')
  })

  test('state never comes from navigator.onLine: a browser that says offline while the socket is live is up to date', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false })
      addEventListener('load', () => dispatchEvent(new Event('offline')))
    })
    await seed(page, LISBON)
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await expect(page.locator(footer)).toHaveText('Up to date')
  })

  test('and a browser that says online while the socket is cut is saved on this phone', async ({ page, context }) => {
    const network = await link(context)
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'onLine', { get: () => true })
    })
    await seed(page, LISBON)
    await expect(page.locator(footer)).toHaveText('Up to date')
    await network.cut()
    expect(await page.evaluate(() => navigator.onLine)).toBe(true)
    await expect(page.locator(footer)).toHaveText('Saved on this phone')
  })
})

// The browser's word that the network is back, or the tab shown again, is a hint to retry
// now instead of waiting out a backoff grown during the outage (ADR-0013 amendment).
test.describe('the network back after a long outage (ADR-0013)', () => {
  // Six refused attempts: the next waits up to 30 s without a hint.
  const outage = async (page: Page, context: BrowserContext) => {
    const network = await link(context)
    await seed(page, LISBON)
    await expect(page.locator(footer)).toHaveText('Up to date')
    await network.cut()
    await expect(page.locator(footer)).toHaveText('Saved on this phone')
    await expect.poll(network.refused, { timeout: 60_000 }).toBeGreaterThanOrEqual(6)
    return network
  }
  const hints = {
    online: () => dispatchEvent(new Event('online')),
    'returning to the tab': () => document.dispatchEvent(new Event('visibilitychange')),
    'the page restored from the back-forward cache': () => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  }

  for (const [hint, fire] of Object.entries(hints)) {
    test(`on ${hint}, the session is live within about a second`, async ({ page, context }) => {
      test.setTimeout(120_000)
      const network = await outage(page, context)
      network.restore()
      await page.evaluate(fire)
      await expect(page.locator(footer)).toHaveText('Up to date', { timeout: 1500 })
    })
  }

  test('the hint says nothing itself: with the socket still cut, the footer stays saved on this phone', async ({ page, context }) => {
    test.setTimeout(120_000)
    const network = await outage(page, context)
    const before = network.refused()
    await page.evaluate(hints.online)
    await expect.poll(network.refused, { timeout: 1500 }).toBeGreaterThan(before)
    await expect(page.locator(footer)).toHaveText('Saved on this phone')
  })
})
