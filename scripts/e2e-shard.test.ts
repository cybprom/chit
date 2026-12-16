import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SECONDS, shards } from './e2e-shard.ts'

const specs = readdirSync(new URL('../apps/web/e2e/', import.meta.url)).filter((f) => f.endsWith('.spec.ts'))

describe('e2e shards', () => {
  it('runs every spec exactly once', () => {
    const all = shards(specs, SECONDS, 4).flat()
    expect(all.sort()).toEqual([...specs].sort())
  })

  it('a spec missing from the table still runs, at the median weight', () => {
    const all = shards([...specs, 'new.spec.ts'], SECONDS, 4).flat()
    expect(all).toContain('new.spec.ts')
  })

  it('keeps the heaviest shard within a fifth of the mean', () => {
    const totals = shards(specs, SECONDS, 4).map((files) => files.reduce((sum, f) => sum + (SECONDS[f] ?? 0), 0))
    const mean = totals.reduce((a, b) => a + b, 0) / totals.length
    expect(Math.max(...totals)).toBeLessThan(mean * 1.2)
  })

  it('every measured file still exists, so the table does not rot', () => {
    for (const file of Object.keys(SECONDS)) expect(specs).toContain(file)
  })
})
