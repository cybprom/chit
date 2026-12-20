// `pnpm bench`: every benchmark the writeup cites, run here and written to bench/RESULTS.md
// with the machine, browsers, seeds and commit beside the numbers (ARCHITECTURE §11).
// `--no-storm` skips the 20-run local storm (minutes); its section then says so.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { commit, machine } from './about.ts'
import { PAYLOAD, payload } from './payload.ts'
import { STORAGE, storage } from './storage.ts'
import { VERSIONS, versions } from './versions.ts'

const storm = !process.argv.includes('--no-storm')
const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`
const mib = (n: number) => `${(n / 2 ** 20).toFixed(2)} MiB`
const step = (what: string) => console.log(`bench: ${what}`)
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 2 ** 20 }).trim()

const started = new Date()
const about = { machine: machine(), commit: commit() }

step('payload after 5, 30, 120 minutes offline')
const payloads = []
for (const minutes of PAYLOAD.minutes) payloads.push(await payload(minutes))

step('storage per 1000 expenses, Chromium and WebKit')
const stores = await storage()

step('fold at 1k and 10k records')
const folds = run('pnpm', ['exec', 'tsx', 'bench/fold.ts'])

step(`fold with one expense of ${VERSIONS.counts.join(', ')} versions`)
const deep = []
for (const count of VERSIONS.counts) deep.push(await versions(count))

let storms = ''
if (storm) {
  step('reconnect storm, local wrangler dev, 20 runs')
  storms = run('node', ['bench/storm.ts', '--runs', '20'])
}

const md = `# Benchmarks

Written by \`pnpm bench\` (\`bench/run.ts\`); every number below is from that run unless it says
otherwise. Report what was measured: nothing here is tuned for the number.

- **Machine:** ${about.machine}
- **Commit:** ${about.commit}
- **Run:** ${started.toISOString().slice(0, 16).replace('T', ' ')} UTC
- **Browsers:** ${stores.map((s) => `${s.browser}: \`${s.agent}\``).join('; ')}

## Sync payload after N minutes offline

\`bench/payload.ts\`. Two phones of two members share a group through the core's in-memory relay
(\`MemoryHub\`: the same session protocol as the server, without the authentication frames) on a
manual clock. Phone A goes offline; both write ${PAYLOAD.perMinute} record a minute each, three in
four a new expense and one in four an edit of an earlier one of their own; then A reconnects.
Counted by the \`Metrics\` hooks on A: frames, bytes and records each way until both hold the
same set. Seed ${PAYLOAD.seed}.

| offline | written by A / B | in: frames, bytes, records | out: frames, bytes, records | bytes a record, in / out |
|---|---|---|---|---|
${payloads.map((p) => `| ${p.minutes} min | ${p.written.a} / ${p.written.b} | ${p.in.frames}, ${kib(p.in.bytes)}, ${p.in.records} | ${p.out.frames}, ${kib(p.out.bytes)}, ${p.out.records} | ${Math.round(p.in.bytes / p.in.records)} / ${Math.round(p.out.bytes / p.out.records)} |`).join('\n')}

## Storage per 1000 expenses

\`bench/storage.ts\`. The built app on a persistent browser profile, offline, ${STORAGE.expenses}
expenses added through the dev hook (four members, equal split) and one in ${STORAGE.editEvery} of
them edited once. Measured before and after the writes: \`navigator.storage.estimate()\` and the
IndexedDB folder on disk. After: the stored rows (record and index fields) and the raw records,
each as JSON.

| browser | records | estimate | IndexedDB on disk | rows as JSON | records as JSON | on disk a record |
|---|---|---|---|---|---|---|
${stores.map((s) => `| ${s.browser} | ${s.records} | ${mib(s.estimate)} | ${s.disk === null ? 'not found' : mib(s.disk)} | ${mib(s.rows)} | ${mib(s.json)} | ${s.disk === null ? '–' : `${Math.round(s.disk / s.records)} B`} |`).join('\n')}

## Fold time at 1k and 10k records

\`bench/fold.ts\`: the seeded workload the convergence suite uses, folded in full; median of 21
runs at 1k, 7 at 10k, after three warm-ups. Also simplification at the exact limit (ADR-0005).

\`\`\`
${folds}
\`\`\`

## Fold time with one expense of many versions

\`bench/versions.ts\`. One phone adds an expense and edits it, one edit at a time, until it has N
versions; the whole set is folded. Median of ${VERSIONS.runs} after one warm-up. The fold is
quadratic to cubic in versions per expense (ADR-0016), and every write refolds the group.

| versions | records | fold | records as JSON |
|---|---|---|---|
${deep.map((d) => `| ${d.versions} | ${d.records} | ${d.ms.toFixed(1)} ms | ${kib(d.json)} |`).join('\n')}

Two runs on the same machine differed by up to a fifth at 400 versions (288 and 350 ms), so read
these to one significant figure. Baseline, 2026-11-17, the dev laptop, best of three in vitest:
2.0, 8.6, 53.7 and 375.8 ms at 50, 100, 200 and 400 versions.

## Convergence for 30 simultaneous reconnects

\`bench/storm.ts\` (ADR-0013): 30 phones join one group, go offline, write 60 expenses each, then
connect at random moments within one second; time until every phone holds every record written
before the storm. A 31st phone stays live and writes every 250 ms. Each phone is a worker thread
with its own replica, driver and WebSocket.

### Local, \`wrangler dev\`, full phones

${storm ? `\`\`\`\n${storms}\n\`\`\`` : 'Not run: `pnpm bench --no-storm`.'}

### Deployed

Not re-run by \`pnpm bench\`: it runs from GitHub Actions against the benchmarks' Worker
(\`.github/workflows/bench-deployed.yml\`), within the free plan's daily SQLite allowance. The last
complete run, from ADR-0013: 20 runs on 2026-12-11 and 2026-12-12, relay commits 15fc0db and
a0e7ce7, ubuntu-latest (2 vCPU AMD EPYC), bare phones: converge median **2322 ms**, p95
**2654 ms**; 526 frames in and 496 out across all phones; 91.0 MiB in, 3.6 MiB out.

## Candidates, not done

What these numbers point at. None was attempted here: measuring came first.

- **Memoise each expense's history.** The fold is about cubic in versions per expense (see above),
  and every write refolds the group, so an expense edited hundreds of times makes every write slow.
- **Fold incrementally.** Every write refolds the whole group; at 10k records that is the full fold
  time per write.
- **Shrink \`deps\`.** Each record carries a vector with an entry per phone that has written. In the
  storm's 30-phone group a phone downloads about 1.5 KiB a record, against about 400 B in the
  four-phone fold workload (ADR-0013).
- **Compress the socket.** Frames are plain JSON; the payload above is mostly repeated keys.
- **Store less per row.** Each IndexedDB row holds the record and its index fields; on disk a
  record costs two to two and a half times its JSON.
`

writeFileSync(new URL('RESULTS.md', import.meta.url), md)
step(`wrote bench/RESULTS.md in ${Math.round((Date.now() - started.getTime()) / 1000)} s`)
