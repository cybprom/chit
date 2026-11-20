// Entry for the Hermes check: the convergence runs, replicas syncing through the hub, and
// a BigInt probe, bundled and run under the Hermes engine. Run: HERMES=/path/to/hermes pnpm check:hermes
import fc from 'fast-check'
import { newTally, run, SHAPES } from './convergence.ts'
import { type SyncTally, syncRun } from './hermes-sync.ts'
import { runArb } from './workload.ts'

declare const print: ((text: string) => void) | undefined
const out = typeof print === 'function' ? print : (globalThis as unknown as { console: { log(text: string): void } }).console.log

// FNV-1a over every settled view, so Hermes and Node can be compared byte for byte.
let digest = 0x811c9dc5
const absorb = (text: string): void => {
  for (let i = 0; i < text.length; i++) digest = Math.imul(digest ^ text.charCodeAt(i), 0x01000193) >>> 0
}

const RUNS = 200
const SEED = 20261120

// ADR-0006 plans currency conversion on BigInt. Calls, not literals: the bundle is
// lowered to ES2016, which has no BigInt literal syntax.
const big = (BigInt(2) ** BigInt(64) * BigInt(3)) / BigInt(7)
if (typeof big !== 'bigint' || big.toString() !== '7905747460161236406' || BigInt(-7) % BigInt(3) !== BigInt(-1)) throw new Error('BigInt')

// The core captures loop bindings in closures (the hub's frames, the driver's handlers).
const bound: (() => number)[] = []
for (const n of [1, 2]) bound.push(() => n)
if (bound.map((f) => f()).join() !== '1,2') throw new Error('let/const are not bound per iteration')

const counts = new Map<string, number>()
let peers = 0
for (const sample of fc.sample(runArb('contested'), { seed: SEED, numRuns: RUNS })) {
  const tally = newTally()
  absorb(run(sample.peers, sample.ops, sample.settleSeed, tally))
  peers += sample.peers > 3 ? 1 : 0
  for (const shape of tally.shapes) counts.set(shape, (counts.get(shape) ?? 0) + 1)
}
out(`${RUNS} convergence runs at seed ${SEED} passed; ${peers} with more than three peers; BigInt and block scoping ok; views digest ${digest.toString(16)}`)
out(SHAPES.map((shape) => `  ${String(counts.get(shape) ?? 0).padStart(4)}  ${shape}`).join('\n'))

const SYNC_RUNS = 40
const sync = async (): Promise<void> => {
  let syncDigest = 0x811c9dc5
  const tally: SyncTally = { runs: 0, writes: 0, refused: 0, reopened: 0, hubOffline: 0, frames: 0, dropped: 0 }
  for (let i = 0; i < SYNC_RUNS; i++) {
    const view = await syncRun(SEED + i, tally)
    for (let j = 0; j < view.length; j++) syncDigest = Math.imul(syncDigest ^ view.charCodeAt(j), 0x01000193) >>> 0
  }
  out(`${tally.runs} sync runs converged and reopened from storage identically; settled views digest ${syncDigest.toString(16)}`)
  out(`  ${tally.writes} writes (${tally.refused} refused), ${tally.reopened} reopened mid-run, ${tally.frames} frames, ${tally.dropped} dropped`)
}
sync().catch((error: unknown) => {
  out(`sync failed: ${error instanceof Error ? error.message : String(error)}`)
  throw error
})
