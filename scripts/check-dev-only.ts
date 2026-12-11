// Fails if the development-only reply delay or the benchmarks' delete reaches production: the deployed wrangler
// config, or the Worker bundle wrangler would deploy from it.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MARKERS = ['DEV_REPLY_DELAY_MS', 'dev-worker', 'WebSocket.prototype.send', 'BENCH_TOKEN', 'bench-worker', 'deleteAll']

export function leaks(source: string, text: string): string[] {
  return MARKERS.filter((marker) => text.includes(marker)).map((marker) => `${source} contains ${marker}`)
}

function main(): void {
  const server = fileURLToPath(new URL('../apps/server/', import.meta.url))
  const out = mkdtempSync(join(tmpdir(), 'tally-bundle-'))
  try {
    execFileSync('pnpm', ['exec', 'wrangler', 'deploy', '--dry-run', '--outdir', out], { cwd: server, stdio: 'pipe' })
    const found = [
      ...leaks('apps/server/wrangler.jsonc', readFileSync(join(server, 'wrangler.jsonc'), 'utf8')),
      ...readdirSync(out)
        .filter((file) => file.endsWith('.js'))
        .flatMap((file) => leaks(`the production Worker bundle (${file})`, readFileSync(join(out, file), 'utf8'))),
    ]
    for (const line of found) console.error(line)
    if (found.length > 0) process.exit(1)
    console.log('the production Worker and its config have no development-only code')
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
