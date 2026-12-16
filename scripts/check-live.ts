// Waits until an address serves the build in a folder, so what runs after a deploy never
// tests the one before it: index.html names every chunk by its hash.
// Usage: node scripts/check-live.ts <app url> <dist folder>
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Options = { get?: (url: string) => Promise<Response>; tries?: number; waitMs?: number }

export async function serves(app: string, html: string, { get = fetch, tries = 36, waitMs = 5000 }: Options = {}): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, waitMs))
    try {
      const response = await get(app)
      if (response.ok && (await response.text()) === html) return true
    } catch {
      // Unreachable for now: try again.
    }
  }
  return false
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [app, dist] = process.argv.slice(2)
  if (app === undefined || dist === undefined) throw new Error('usage: check-live.ts <app url> <dist folder>')
  if (!(await serves(app, readFileSync(join(dist, 'index.html'), 'utf8')))) {
    console.error(`${app} does not serve the build in ${dist}`)
    process.exit(1)
  }
  console.log(`${app} serves the build in ${dist}`)
}
