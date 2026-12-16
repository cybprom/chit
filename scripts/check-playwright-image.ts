// Fails if a workflow runs a Playwright image of another version than the installed
// @playwright/test: the image holds the browsers of its own version only.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function mismatches(workflows: string, installed: string): string[] {
  const images = [...workflows.matchAll(/mcr\.microsoft\.com\/playwright:([^\s'"#]+)/g)].map((match) => match[1] ?? '')
  if (images.length === 0) return ['no workflow names a Playwright image']
  return images.filter((tag) => tag.replace(/-[a-z]+$/, '') !== `v${installed}`).map((tag) => `the Playwright image is ${tag}, but @playwright/test is ${installed}`)
}

function main(): void {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const dir = join(root, '.github/workflows')
  const workflows = readdirSync(dir).map((file) => readFileSync(join(dir, file), 'utf8')).join('\n')
  const { version } = JSON.parse(readFileSync(join(root, 'apps/web/node_modules/@playwright/test/package.json'), 'utf8')) as { version: string }
  const found = mismatches(workflows, version)
  for (const line of found) console.error(line)
  if (found.length > 0) process.exit(1)
  console.log(`the CI Playwright image matches @playwright/test ${version}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
