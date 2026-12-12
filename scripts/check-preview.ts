// Fails if a production web build carries the preview build's differences: storage-risk waits
// of minutes, and the /diagnostics page (apps/web/src/preview/). Builds production and preview
// and reads every emitted file; the preview build must carry the markers, or this check could
// never fail. `--dist <dir>` reads an existing production build instead, before a deploy.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MARKERS = ['tally-preview-build', '/diagnostics']

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]))

export const found = (dir: string): string[] => {
  const text = files(dir).map((file) => readFileSync(file, 'utf8')).join('\n')
  return MARKERS.filter((marker) => text.includes(marker))
}

function build(web: string, out: string, preview: boolean): void {
  const env = { ...process.env }
  delete env.VITE_PREVIEW
  if (preview) env.VITE_PREVIEW = '1'
  execFileSync('pnpm', ['exec', 'vite', 'build', '--outDir', out, '--emptyOutDir'], { cwd: web, env, stdio: 'pipe' })
}

function main(): void {
  const web = fileURLToPath(new URL('../apps/web/', import.meta.url))
  const at = process.argv.indexOf('--dist')
  if (at > 0) {
    const dist = join(web, process.argv[at + 1] ?? 'dist')
    const leaks = found(dist)
    for (const marker of leaks) console.error(`${dist} contains ${marker}: a preview build`)
    if (leaks.length > 0) process.exit(1)
    console.log(`${dist} has no preview-only code`)
    return
  }
  const root = mkdtempSync(join(tmpdir(), 'tally-web-'))
  try {
    build(web, join(root, 'production'), false)
    build(web, join(root, 'preview'), true)
    const leaks = found(join(root, 'production'))
    const missing = MARKERS.filter((marker) => !found(join(root, 'preview')).includes(marker))
    for (const marker of leaks) console.error(`the production web build contains ${marker}`)
    for (const marker of missing) console.error(`the preview build lacks ${marker}, so this check proves nothing`)
    if (leaks.length > 0 || missing.length > 0) process.exit(1)
    console.log('the production web build has no preview-only code')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
