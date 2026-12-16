import { describe, expect, it } from 'vitest'
import { oldNames } from './check-name.ts'

describe('check-name', () => {
  it('finds the old name in copy, identifiers, storage names and deploy config', () => {
    for (const text of ['<title>Tally</title>', 'Use Tally here', 'updateTally()', 'const TALLY = 1', "'tally:writer'", '"name": "tally-sync"', 'window.tally', 'https://tally.app'])
      expect(oldNames('apps/web/src/x.ts', `ok\n${text}`)).toEqual([`apps/web/src/x.ts:2: ${text}`])
  })

  it('finds it in a path', () => {
    expect(oldNames('apps/web/public/icons/tally-180.png', '')).toEqual(["apps/web/public/icons/tally-180.png: the file's name"])
  })

  it('passes the new name and ordinary words that contain the letters', () => {
    expect(oldNames('README.md', 'Chit totally, accidentally, fundamentally\nchit-sync')).toEqual([])
  })

  it('exempts counts in the core tests and the spike, and nothing else in the core', () => {
    for (const path of ['packages/chit/test/convergence.ts', 'packages/chit/src/fold/expenses.test.ts', 'spike/spike.test.ts']) expect(oldNames(path, 'tally.shapes')).toEqual([])
    expect(oldNames('packages/chit/src/driver.ts', 'tally')).toHaveLength(1)
    expect(oldNames('packages/chit/README.md', 'Tally')).toHaveLength(1)
  })
})
