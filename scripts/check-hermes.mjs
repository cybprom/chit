// Bundles the convergence runs and a BigInt probe and runs them under Hermes, then under
// Node, and fails unless both pass with the same views digest. HERMES=/path/to/hermes.
// Lowered to ES2016 and run with -Xes6-class: the last standalone Hermes CLI (v0.13.0)
// parses neither private fields nor async functions, which Metro lowers in an app.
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

const first = (text) => text.split('\n')[0]
const underHermes = execFileSync(hermes, ['-w', '-Xes6-class', outfile], { encoding: 'utf8' })
const underNode = execFileSync(process.execPath, [outfile], { encoding: 'utf8' })
console.log(`hermes: ${first(underHermes)}\nnode:   ${first(underNode)}`)
if (first(underHermes) !== first(underNode)) {
  console.error('Hermes and Node disagree.')
  process.exit(1)
}
