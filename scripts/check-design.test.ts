import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { checkSource, checkTree } from './check-design.ts'

const fixtures = (path: string) => fileURLToPath(new URL(`./check-design/${path}`, import.meta.url))
const script = fileURLToPath(new URL('./check-design.ts', import.meta.url))

// A bad fixture is named for the rules it must trip: `arbitrary+hex.colour.tsx`.
const expected = (name: string) => (name.split('.')[0] ?? '').split('+').sort()

describe('check-design', () => {
  const bad = checkTree(fixtures('bad'))
  const names = readdirSync(fixtures('bad'))

  it.each(names)('fails %s on exactly its named rules', (name) => {
    const rules = [...new Set(bad.filter((v) => v.file === name).map((v) => v.rule))].sort()
    expect(rules).toEqual(expected(name))
  })

  it('covers every rule ADR-0012 bans', () => {
    const covered = new Set(names.flatMap(expected))
    expect([...covered].sort()).toEqual([
      'arbitrary', 'dark', 'family', 'hex', 'motion', 'opacity', 'ring', 'rounded', 'shadow', 'size', 'type', 'variant',
    ])
  })

  it('passes the near-misses, and hex only in styles/theme.css', () => {
    expect(checkTree(fixtures('clean'))).toEqual([])
    expect(checkSource('styles/other.css', ':root { --x: #E8E3D6; }').map((v) => v.rule)).toEqual(['hex'])
  })

  it('reports the line', () => {
    expect(checkSource('a.tsx', "const a = 1\nconst b = 'rounded-lg'\n")).toEqual([
      { file: 'a.tsx', line: 2, rule: 'rounded', text: 'rounded' },
    ])
  })

  it('exits non-zero on the bad fixtures and zero on the clean ones', () => {
    expect(() => execFileSync('node', [script, fixtures('bad')], { stdio: 'pipe' })).toThrow()
    expect(() => execFileSync('node', [script, fixtures('clean')], { stdio: 'pipe' })).not.toThrow()
  })

  it('passes apps/web/src as it stands', () => {
    expect(checkTree(fileURLToPath(new URL('../apps/web/src', import.meta.url)))).toEqual([])
  })
})
