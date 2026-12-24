// Prints the e2e spec files for one CI shard: `node scripts/e2e-shard.ts 2/4`. Playwright's own
// --shard cuts the suite in file order, so the slow files bunched into one shard (6 to 11 min).
// Here each file goes, heaviest first, to the lightest shard, weighted by its measured time.
// A file not in the table weighs the median, so a new spec always runs somewhere.
import { readdirSync } from 'node:fs'

// Seconds of test time per file, all browser projects, from CI on 2026-12-16. Refresh when a
// shard drifts well above the others.
export const SECONDS: Readonly<Record<string, number>> = {
  'assertions.spec.ts': 304,
  'add-expense.spec.ts': 265,
  'offline.spec.ts': 226,
  'claim.spec.ts': 159,
  'invite.spec.ts': 141,
  'presence.spec.ts': 131,
  'reopen.spec.ts': 126,
  'balance.spec.ts': 120,
  'settle-plan.spec.ts': 57,
  'shell.spec.ts': 57,
  'one-tab.spec.ts': 53,
  'wide.spec.ts': 53,
  'storage.spec.ts': 51,
  'move.spec.ts': 25,
  'install.spec.ts': 23,
  'expense.spec.ts': 23,
  'specimen.spec.ts': 22,
  'currency.spec.ts': 22,
  'sheet-keyboard.spec.ts': 18,
  'plan.spec.ts': 16,
  'focus.spec.ts': 15,
  'recovery.spec.ts': 15,
  'csp.spec.ts': 1,
  // Skipped unless DEMO=1.
  'demo.spec.ts': 1,
}

export function shards(files: readonly string[], seconds: Readonly<Record<string, number>>, count: number): string[][] {
  const known = Object.values(seconds).sort((a, b) => a - b)
  const median = known[Math.floor(known.length / 2)] ?? 1
  const weight = (file: string) => seconds[file] ?? median
  const ordered = [...files].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : 1))
  const bins = Array.from({ length: count }, () => ({ files: [] as string[], total: 0 }))
  for (const file of ordered) {
    let lightest = bins[0]
    for (const bin of bins) if (lightest === undefined || bin.total < lightest.total) lightest = bin
    if (lightest === undefined) break
    lightest.files.push(file)
    lightest.total += weight(file)
  }
  return bins.map((bin) => bin.files.sort())
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [current, count] = (process.argv[2] ?? '').split('/').map(Number)
  if (current === undefined || count === undefined || !(current >= 1 && current <= count)) throw new Error('usage: e2e-shard.ts <current>/<count>')
  const files = readdirSync(new URL('../apps/web/e2e/', import.meta.url)).filter((f) => f.endsWith('.spec.ts'))
  const mine = shards(files, SECONDS, count)[current - 1] ?? []
  // An empty list would make Playwright run everything.
  if (mine.length === 0) throw new Error(`shard ${current}/${count} has no specs`)
  console.log(mine.map((f) => `e2e/${f}`).join(' '))
}
