import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { leaks } from './check-dev-only.ts'

const read = (path: string) => readFileSync(new URL(`../apps/server/${path}`, import.meta.url), 'utf8')

describe('check-dev-only', () => {
  it('finds the reply delay in the development config and entry, where it belongs', () => {
    expect(leaks('dev config', read('wrangler.dev.jsonc'))).not.toEqual([])
    expect(leaks('dev entry', read('src/dev-worker.ts'))).not.toEqual([])
    expect(leaks('bench config', read('wrangler.bench.jsonc'))).not.toEqual([])
    expect(leaks('bench entry', read('src/bench-worker.ts'))).not.toEqual([])
  })

  it('passes the production config and the code it deploys', () => {
    expect(leaks('wrangler.jsonc', read('wrangler.jsonc'))).toEqual([])
    for (const file of ['worker.ts', 'group-object.ts', 'relay.ts']) expect(leaks(file, read(`src/${file}`))).toEqual([])
  })
})
