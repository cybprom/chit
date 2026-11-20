// Bundles the convergence runs, replicas syncing through the in-memory hub and a BigInt
// probe, runs them under Hermes, then under Node, and fails unless both print the same
// report, digests included. HERMES=/path/to/hermes.
// Lowered to ES2016 and run with -Xes6-class: the last standalone Hermes CLI (v0.13.0)
// parses neither private fields nor async functions, which Metro lowers in an app.
// -Xmicrotask-queue runs promise jobs as microtasks, as React Native's Hermes does;
// without it the CLI interleaves them with timers. -block-scoping gives each loop
// iteration its own let/const, which Babel does for Metro; esbuild cannot lower it, and
// without it every closure in a loop sees the last value.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { build } from 'esbuild'

const hermes = process.env.HERMES
if (!hermes) {
  console.error('Set HERMES to a Hermes CLI binary (github.com/facebook/hermes/releases, v0.13.0).')
  process.exit(1)
}
const dir = new URL('../node_modules/.cache/', import.meta.url).pathname
mkdirSync(dir, { recursive: true })
const outfile = `${dir}hermes-check.js`
await build({ entryPoints: ['packages/chit/test/hermes.ts'], bundle: true, format: 'iife', target: 'es2016', outfile, logLevel: 'error' })

const underHermes = execFileSync(hermes, ['-w', '-Xes6-class', '-Xmicrotask-queue', '-block-scoping', outfile], { encoding: 'utf8' })
const underNode = execFileSync(process.execPath, [outfile], { encoding: 'utf8' })
console.log(`hermes:\n${underHermes}\nnode:\n${underNode}`)
// Both must reach the last line: an async failure need not set the exit code.
if (underHermes !== underNode || !underHermes.includes('sync runs converged')) {
  console.error('Hermes and Node disagree.')
  process.exit(1)
}
