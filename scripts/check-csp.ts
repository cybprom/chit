// Checks that a deployed web app sends its Content Security Policy as a header, on the shell
// and on a client route the SPA fallback serves, and in the page as a meta tag.
// Usage: node scripts/check-csp.ts <app url> <the VITE_SYNC_URL it was built with>
import { policy } from '../apps/web/src/build/csp.ts'

export const expected = (syncUrl: string): string => `${policy(syncUrl)}; frame-ancestors 'none'`

export async function check(app: string, syncUrl: string, get: (url: string) => Promise<Response> = fetch): Promise<string[]> {
  const problems: string[] = []
  for (const path of ['/', '/g/0123456789abcdef0123456789abcdef']) {
    const response = await get(new URL(path, app).toString())
    const header = response.headers.get('content-security-policy')
    if (header !== expected(syncUrl)) problems.push(`${path}: header is ${JSON.stringify(header)}`)
    const html = await response.text()
    if (!html.includes(`http-equiv="Content-Security-Policy" content="${policy(syncUrl).replaceAll("'", '&#39;')}"`)) problems.push(`${path}: no meta policy`)
  }
  return problems
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [app, syncUrl] = process.argv.slice(2)
  if (app === undefined || syncUrl === undefined) throw new Error('usage: check-csp.ts <app url> <sync url>')
  const problems = await check(app, syncUrl)
  for (const p of problems) console.error(p)
  if (problems.length > 0) process.exit(1)
  console.log(`${app}: Content Security Policy header and meta tag present`)
}
