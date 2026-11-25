// The convergence suite: run counts and seed from vitest.config.ts, shape counts reported.
import fc from 'fast-check'
import { describe, expect, inject, it } from 'vitest'
import { newTally, run, SHAPES, type Shape } from './convergence.ts'
import { runArb } from './workload.ts'

declare const console: { info(text: string): void }

declare module 'vitest' {
  interface ProvidedContext {
    convergenceRuns: number
    convergenceSeed: number
  }
}

const pct = (n: number, of: number): string => `${((100 * n) / Math.max(of, 1)).toFixed(1)}%`

describe('convergence: 2 to 6 peers, random partitions, random delivery', () => {
  const RUNS = inject('convergenceRuns')
  const SEED = inject('convergenceSeed')
  const counts = new Map<Shape, number>(SHAPES.map((shape) => [shape, 0]))
  const totals = { runs: 0, applied: 0, refused: 0, blocked: 0, ops: 0, records: 0, versions: 0, peers: new Map<number, number>() }

  it('every peer shows the same bytes, and every view on the way holds the required properties', () => {
    fc.assert(
      fc.property(runArb('contested'), ({ peers, ops, settleSeed }) => {
        const tally = newTally()
        run(peers, ops, settleSeed, tally)
        totals.runs++
        totals.ops += ops.length
        totals.applied += tally.applied
        totals.refused += tally.refused
        totals.blocked += tally.blocked
        totals.records = Math.max(totals.records, tally.records)
        totals.versions = Math.max(totals.versions, tally.versions)
        totals.peers.set(peers, (totals.peers.get(peers) ?? 0) + 1)
        for (const shape of tally.shapes) counts.set(shape, (counts.get(shape) ?? 0) + 1)
      }),
      { numRuns: RUNS, seed: SEED },
    )
  }, 3_600_000)

  it('reached every shape often enough to have tested it, and reports the counts', () => {
    const share = (shape: Shape): number => (counts.get(shape) ?? 0) / totals.runs
    const lines = [
      `${totals.runs} runs at seed ${SEED}; ${totals.ops} operations: ${totals.applied} applied, ${totals.refused} refused by a draft, ${totals.blocked} blocked by a partition`,
      `largest set ${totals.records} records; most versions of one expense ${totals.versions}`,
      `peers: ${[...totals.peers.entries()]
        .sort(([a], [b]) => a - b)
        .map(([n, c]) => `${n}: ${c}`)
        .join(', ')}`,
      'runs in which each shape occurred:',
      ...SHAPES.map((shape) => `  ${String(counts.get(shape) ?? 0).padStart(6)}  ${pct(counts.get(shape) ?? 0, totals.runs).padStart(6)}  ${shape}`),
    ]
    console.info(lines.join('\n'))
    expect(totals.runs).toBe(RUNS)
    // At 10 000 runs, seed 20261120: 59.3%, 34.2%, 20.1%, 26.6%, 45.2%, 34.2%, 21.2%, 45.8%. The floors catch a generator that stops reaching them.
    expect(share('more than three peers')).toBeGreaterThan(0.5)
    expect(share('merged, then contested on top of both heads')).toBeGreaterThan(0.25)
    expect(share('two agreeing current changes, then one is built on')).toBeGreaterThan(0.15)
    expect(share('a contested expense whose interim value is "removed"')).toBeGreaterThan(0.15)
    expect(share('several payers, shares that do not divide across them')).toBeGreaterThan(0.3)
    expect(share('a retract and a confirm concurrent')).toBeGreaterThan(0.2)
    expect(share('a reopen accepted')).toBeGreaterThan(0.1)
    expect(share('an expense version after a confirmed payment, older by its clock than the claim')).toBeGreaterThan(0.3)
    // At 10 000 runs: 61.1%, 31.9%, 37.9%, 37.6%.
    expect(share('a claim and a record of one payment, concurrent: contested')).toBeGreaterThan(0.4)
    expect(share('two different decisions of one duplicate, concurrent')).toBeGreaterThan(0.2)
    expect(share('a duplicate decided: same payment')).toBeGreaterThan(0.25)
    expect(share('a duplicate decided: two payments')).toBeGreaterThan(0.25)
    for (const shape of SHAPES) expect([shape, share(shape) > 0.02]).toEqual([shape, true])
    expect(totals.applied / totals.runs).toBeGreaterThan(15)
  })
})
