// Fails if the app's old name appears in a tracked file, its text or its path: screens, the
// manifest, icons, docs and every deploy config. The core's tests and the spike are exempt:
// there a tally is a count, and nobody using the app sees it.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OLD = /Tally|TALLY|(?<![a-z])tally/
const EXEMPT = [/^packages\/chit\/test\//, /^packages\/chit\/src\/.*\.test\.ts$/, /^spike\//, /^scripts\/check-name(\.test)?\.ts$/]

export function oldNames(path: string, text: string): string[] {
  if (EXEMPT.some((exempt) => exempt.test(path))) return []
  return [
    ...(OLD.test(path) ? [`${path}: the file's name`] : []),
    ...text.split('\n').flatMap((line, i) => (OLD.test(line) ? [`${path}:${i + 1}: ${line.trim().slice(0, 120)}`] : [])),
  ]
}

function main(): void {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((path) => path !== '' && existsSync(join(root, path)))
  const found = files.flatMap((path) => {
    const bytes = readFileSync(join(root, path))
    return oldNames(path, bytes.includes(0) ? '' : bytes.toString('utf8'))
  })
  for (const line of found) console.error(line)
  if (found.length > 0) process.exit(1)
  console.log(`the app's old name is in none of ${files.length} files`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
