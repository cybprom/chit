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

  it('covers every rule ADR-0012, ADR-0020 and ARCHITECTURE §9 ban', () => {
    const covered = new Set(names.flatMap(expected))
    expect([...covered].sort()).toEqual([
      'animate', 'arbitrary', 'clock', 'confirm', 'dark', 'family', 'hex', 'motion', 'online', 'opacity', 'restricted', 'ring', 'rounded',
      'shadow', 'size', 'surface-text', 'type', 'variant',
    ])
  })

  it('passes the near-misses; hex, opacity and restricted colours only in styles/theme.css', () => {
    expect(checkTree(fixtures('clean'))).toEqual([])
    const elsewhere = ':root { --x: #E8ECE3; } .a { opacity: 0.45; background-color: var(--ink); color: var(--cream); }'
    expect(checkSource('styles/other.css', elsewhere).map((v) => v.rule).sort()).toEqual(['hex', 'opacity', 'restricted', 'restricted'])
  })

  it.each(['pill', 'sheet', 'move-card', 'list', 'card', 'row', 'field', 'tile', 'key', 'input-sm', 'toggle', 'check', 'grabber', 'caret'])(
    'allows rounded-%s on every side and corner',
    (token) => {
      for (const side of ['', 't-', 'b-', 'l-', 'r-', 's-', 'e-', 'tl-', 'tr-', 'br-', 'bl-']) {
        expect(checkSource('a.tsx', `const a = 'rounded-${side}${token}'`), side + token).toEqual([])
      }
    },
  )

  it('reports the line', () => {
    expect(checkSource('a.tsx', "const a = 1\nconst b = 'rounded-lg'\n")).toEqual([
      { file: 'a.tsx', line: 2, rule: 'rounded', text: 'rounded-lg' },
    ])
  })

  it('exits non-zero on the bad fixtures and zero on the clean ones', () => {
    expect(() => execFileSync('node', [script, fixtures('bad')], { stdio: 'pipe' })).toThrow()
    expect(() => execFileSync('node', [script, fixtures('clean')], { stdio: 'pipe' })).not.toThrow()
  })

  it('lets ui/motion.ts fade, and no other script; an opacity class is refused there too', () => {
    const fade = 'export const keyframes = [{ opacity: 0 }, { opacity: 1 }]'
    expect(checkSource('ui/motion.ts', fade)).toEqual([])
    expect(checkSource('ui/Hero.tsx', fade).map((v) => v.rule)).toEqual(['opacity', 'opacity'])
    expect(checkSource('ui/motion.ts', "export const dim = 'opacity-50'").map((v) => v.rule)).toEqual(['opacity'])
  })

  // Script animates in one module, which asks about reduced motion (ADR-0025).
  it('lets ui/motion.ts animate, and nothing else', () => {
    for (const call of ['el.animate(frames, 200)', 'el?.animate?.(frames)', 'document.startViewTransition(update)', 'new Animation(effect)', 'new KeyframeEffect(el, frames)']) {
      expect(checkSource('ui/motion.ts', call), call).toEqual([])
      expect(checkSource('ui/Hero.tsx', call).map((v) => v.rule), call).toEqual(['animate'])
    }
    expect(checkSource('ui/Hero.tsx', 'const a = animated(x) + reanimate(y)')).toEqual([])
  })

  // The browser's online event may only nudge a reconnect, in the one module that does that;
  // what the footer says still comes only from the socket (DESIGN §3 Sync footer).
  it('lets ledger/reconnect.ts listen for online, and nothing else read the browser’s guess', () => {
    const listen = "addEventListener('online', nudge)"
    expect(checkSource('ledger/reconnect.ts', listen)).toEqual([])
    expect(checkSource('ui/SyncFooter.tsx', listen).map((v) => v.rule)).toEqual(['online'])
    for (const read of ['const up = navigator.onLine', "addEventListener('offline', nudge)", 'window.ononline = nudge']) {
      expect(checkSource('ledger/reconnect.ts', read).map((v) => v.rule), read).toEqual(['online'])
    }
  })

  it('passes apps/web/src as it stands', () => {
    expect(checkTree(fileURLToPath(new URL('../apps/web/src', import.meta.url)))).toEqual([])
  })
})
