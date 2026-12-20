// Storage per 1000 expenses in a real browser (ARCHITECTURE §11, ADR-0014): the built app on a
// persistent profile, offline, 1000 expenses added through the dev hook and one in four of them
// edited once. Measured before and after the writes: `navigator.storage.estimate()` and the
// IndexedDB folder on disk; after, the stored rows and the raw records as JSON.
// Run: pnpm bench:storage [--json]
import { type ChildProcess, execSync, spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from '@playwright/test'
import { commit, machine } from './about.ts'

export const STORAGE = { expenses: 1000, editEvery: 4, port: 4180 } as const

// The dev hook, as much of it as this uses.
type Hook = {
  create(name: string, currency: string, you: string): Promise<string>
  member(name: string): Promise<string>
  spend(input: { amountMinor: number; paidBy: string; description: string }): Promise<string>
  change(description: string, amountMinor: number): Promise<void>
}
declare global {
  interface Window {
    chit?: Hook
  }
}

export type Storage = { browser: string; agent: string; expenses: number; edits: number; records: number; estimate: number; disk: number | null; rows: number; json: number }

const sizeOf = (dir: string): number => {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    total += entry.isDirectory() ? sizeOf(path) : statSync(path).size
  }
  return total
}

// Every IndexedDB folder under the profile: Chromium keeps one LevelDB per origin, WebKit an
// IndexedDB tree per origin.
const indexedDbBytes = (profile: string): number | null => {
  const found: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const path = join(dir, entry.name)
      if (/indexeddb/i.test(entry.name)) found.push(path)
      else walk(path)
    }
  }
  walk(profile)
  return found.length === 0 ? null : found.reduce((sum, dir) => sum + sizeOf(dir), 0)
}

async function serve(): Promise<{ url: string; stop: () => void }> {
  const out = mkdtempSync(join(tmpdir(), 'chit-bench-app-'))
  const env = { ...process.env, VITE_DEV_HOOK: '1', VITE_SYNC_URL: 'ws://127.0.0.1:9/g/' }
  execSync(`pnpm --filter chit-web exec vite build --outDir ${out} --emptyOutDir`, { env, stdio: 'ignore' })
  const child: ChildProcess = spawn('pnpm', ['--filter', 'chit-web', 'exec', 'vite', 'preview', '--outDir', out, '--port', String(STORAGE.port), '--strictPort'], { env, stdio: 'ignore', detached: true })
  const url = `http://localhost:${STORAGE.port}`
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) break
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return {
    url,
    stop: () => {
      if (child.pid !== undefined) process.kill(-child.pid)
      rmSync(out, { recursive: true, force: true })
    },
  }
}

async function measure(name: 'chromium' | 'webkit', url: string): Promise<Storage> {
  const profile = mkdtempSync(join(tmpdir(), `chit-bench-${name}-`))
  const context = await (name === 'chromium' ? chromium : webkit).launchPersistentContext(profile)
  try {
    const page = context.pages()[0] ?? (await context.newPage())
    await page.goto(url)
    await page.waitForFunction(() => window.chit !== undefined)
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
    await page.evaluate(() => window.chit?.create('Lisbon, March', 'EUR', 'Aleks R.'))
    await page.waitForURL(/\/g\//)
    await page.waitForFunction(() => window.chit !== undefined)
    await page.evaluate(async () => {
      for (const name of ['Maya O.', 'Inés R.', 'Theo B.']) await window.chit?.member(name)
    })
    const before = { estimate: (await page.evaluate(() => navigator.storage.estimate())).usage ?? 0, disk: indexedDbBytes(profile) }
    const edits = await page.evaluate(
      async ({ expenses, editEvery }) => {
        const chit = window.chit
        if (chit === undefined) throw new Error('no dev hook')
        const people = ['Aleks R.', 'Maya O.', 'Inés R.', 'Theo B.']
        const words = ['Groceries', 'Taxi', 'Dinner at Ramiro', 'Fuel', 'Museum tickets', 'Coffee', 'Ferry to Belém', 'Pharmacy', 'Bakery', 'Tram passes']
        let edits = 0
        for (let i = 0; i < expenses; i++) {
          const description = `${words[i % words.length]} ${i + 1}`
          await chit.spend({ amountMinor: 100 + ((i * 7919) % 19_900), paidBy: people[i % people.length] ?? 'Aleks R.', description })
          if (i % editEvery === editEvery - 1) {
            await chit.change(description, 200 + ((i * 104729) % 19_800))
            edits += 1
          }
        }
        return edits
      },
      { expenses: STORAGE.expenses, editEvery: STORAGE.editEvery },
    )
    const stored = await page.evaluate(
      () =>
        new Promise<{ records: number; rows: number; json: number }>((resolve, reject) => {
          const open = indexedDB.open('chit')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const all = open.result.transaction('records').objectStore('records').getAll()
            all.onsuccess = () => {
              const rows = all.result as { record: unknown }[]
              const size = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length
              resolve({ records: rows.length, rows: size(rows), json: size(rows.map((r) => r.record)) })
            }
          }
        }),
    )
    const estimate = ((await page.evaluate(() => navigator.storage.estimate())).usage ?? 0) - before.estimate
    const agent = await page.evaluate(() => navigator.userAgent)
    await context.close()
    const after = indexedDbBytes(profile)
    const disk = after === null || before.disk === null ? null : after - before.disk
    return { browser: name, agent, expenses: STORAGE.expenses, edits, ...stored, estimate, disk }
  } finally {
    await context.close().catch(() => undefined)
    rmSync(profile, { recursive: true, force: true })
  }
}

export async function storage(): Promise<Storage[]> {
  const server = await serve()
  try {
    return [await measure('chromium', server.url), await measure('webkit', server.url)]
  } finally {
    server.stop()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = await storage()
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows))
  else {
    console.log(`${machine()}; commit ${commit()}`)
    for (const r of rows) console.log(JSON.stringify(r))
  }
}
