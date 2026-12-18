import { readFileSync } from 'node:fs'
import { compile } from '@tailwindcss/node'
import { describe, expect, it } from 'vitest'

// What the theme exposes, checked against Tailwind itself (ADR-0012, ADR-0020).
const dir = new URL('.', import.meta.url).pathname
const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8')

async function build(candidates: string[]): Promise<string> {
  const compiler = await compile(css, { base: dir, onDependency() {} })
  return compiler.build(candidates)
}

const empty = await build([])
const produces = async (candidate: string) => (await build([candidate])) !== empty
const rule = (out: string, selector: string) => out.slice(out.indexOf(`${selector} {`)).split('}')[0] ?? ''

export const FIGURE_TYPES = ['entry', 'display', 'move', 'share', 'keypad', 'row-figure-move', 'row-figure', 'figure-button', 'symbol-entry', 'symbol-display', 'symbol-move']
export const WORD_TYPES = ['title', 'group-name', 'sheet-title', 'card-title-lg', 'card-title', 'row-name', 'row-name-move', 'button', 'body', 'section-label', 'secondary', 'caption']
const SURFACES = ['page', 'surface', 'field', 'selected', 'inactive', 'field-inactive', 'key-pressed', 'chip-hover', 'line', 'progress-track', 'scrim']
const RADII = ['pill', 'sheet', 'move-card', 'list', 'card', 'row', 'field', 'tile', 'key', 'input-sm', 'toggle', 'check', 'grabber', 'caret']
const SPACING = ['0', '4', '6', '8', '10', '12', '14', '15', '16', '18', '20', '24', '28', 'tap', 'key', 'button', 'initials-row', 'initials-dense', 'initials-header', 'initials-inline', 'initials-value', 'initials-footer']

describe('theme', () => {
  it.each([
    // Restricted colours have no generic utility (assertions 06, 07, 23).
    'text-terracotta', 'bg-terracotta', 'border-terracotta', 'outline-terracotta', 'fill-terracotta', 'caret-terracotta',
    'bg-terracotta-wash', 'text-on-terracotta', 'bg-ink', 'fill-ink', 'outline-ink', 'bg-ink-secondary',
    'bg-placeholder', 'text-cream', 'bg-cream', 'text-cream-dim',
    'bg-person-1', 'text-person-1', 'border-person-1', 'initials-10', 'initials-ink', 'bg-initials-ink',
    // Spacing off the board.
    'p-1', 'p-2', 'p-3', 'p-5', 'p-7', 'm-0.5', 'gap-11', 'w-96', 'h-command',
    // Emptied namespaces.
    'rounded-lg', 'rounded-md', 'rounded-sm', 'rounded-xl', 'shadow-sm', 'shadow-lg', 'inset-shadow-sm', 'drop-shadow-md', 'text-shadow-sm',
    'text-white', 'bg-black', 'text-red-500', 'bg-green-600', 'text-sm', 'text-base', 'font-sans', 'font-mono', 'font-serif',
    'sm:p-4', 'md:p-4', 'ease-in-out', 'animate-spin',
    // The dark design's tokens are gone, not aliased.
    'bg-action', 'text-action', 'text-ink-meta', 'text-ink-quiet', 'text-ink-disabled', 'bg-field-raised', 'border-line-strong',
    'text-attend-text', 'rule-nontext', 'rail-attend', 'text-on-action', 'focus-ring-in', 'focus-on-action',
    'type-hero', 'type-row', 'type-label', 'type-status', 'type-sentence', 'type-meta', 'ease-standard',
    // Not a namespace: durations are used as duration-(--duration-*).
    'duration-release', 'duration-sheet-open',
  ])('%s produces no CSS', async (candidate) => {
    expect(await produces(candidate)).toBe(false)
  })

  it.each([
    ...SURFACES.flatMap((s) => [`bg-${s}`, `border-${s}`]),
    'text-ink', 'text-ink-secondary', 'placeholder-quiet', 'text-placeholder', 'border-ink', 'fill-progress', 'rule-barrier', 'border-barrier',
    'move', 'move-wash', 'rule-move-wash', 'edge-wash', 'card-attend', 'text-attend-quiet', 'attend-button',
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `initials-${n}`),
    'behind-sheet', 'focus-ring', 'field-typing', 'sheet-motion',
    ...SPACING.map((s) => `p-${s}`), 'inset-0', 'size-initials-row', 'h-button', 'min-h-tap', '-mt-4',
    ...RADII.map((r) => `rounded-${r}`), 'rounded-t-sheet',
    'ease-sheet', 'ease-release', 'ease-close', 'duration-(--duration-release)',
    ...[...FIGURE_TYPES, ...WORD_TYPES, 'figure-inline', 'figure-plain'].map((t) => `type-${t}`),
  ])('%s produces CSS', async (candidate) => {
    expect(await produces(candidate)).toBe(true)
  })

  it.each([...FIGURE_TYPES.map((t) => [t, 'figures']), ...WORD_TYPES.map((t) => [t, 'words'])])(
    'type-%s binds the %s face, size, weight, line height and tracking',
    async (t, face) => {
      const out = rule(await build([`type-${t}`]), `.type-${t}`)
      expect(out).toContain(`font-family: var(--font-${face})`)
      for (const property of ['font-size', 'font-weight', 'line-height', 'letter-spacing']) {
        expect(out).toContain(`${property}:`)
      }
    },
  )

  it.each([...FIGURE_TYPES, 'figure-inline', 'figure-plain', 'symbol-entry', 'symbol-display', 'symbol-move'])(
    'type-%s fixes Roboto Flex at its default optical size, as the frames set it (DESIGN §2)',
    async (t) => {
      expect(rule(await build([`type-${t}`]), `.type-${t}`)).toContain('font-optical-sizing: none')
    },
  )

  it('type-figure-inline binds the figures face and weight and inherits size (DESIGN §2)', async () => {
    const out = rule(await build(['type-figure-inline']), '.type-figure-inline')
    expect(out).toContain('font-family: var(--font-figures)')
    expect(out).toContain('font-weight: 600')
    expect(out).not.toContain('font-size')
    expect(out).not.toContain('line-height')
  })

  it('type-figure-plain binds the figures face and inherits size and weight (assertion 25)', async () => {
    const out = rule(await build(['type-figure-plain']), '.type-figure-plain')
    expect(out).toContain('font-family: var(--font-figures)')
    for (const property of ['font-size', 'font-weight', 'line-height']) expect(out).not.toContain(property)
  })

  it('type-initials is the words face at 600 and the 12px floor (DESIGN §1 Person colours, assertion 20)', async () => {
    const out = rule(await build(['type-initials']), '.type-initials')
    expect(out).toContain('font-family: var(--font-words)')
    expect(out).toContain('font-weight: 600')
    expect(out).toContain('font-size: var(--text-caption)')
  })

  it('expand: height 220ms, then the rows fade in 150ms; reduced motion, a 120ms crossfade (DESIGN §3 Motion)', async () => {
    const all = await build(['expand'])
    const out = all.slice(all.indexOf('.expand {'), all.indexOf('@font-face'))
    expect(out).toContain('grid-template-rows: 0fr')
    expect(out).toContain('grid-template-rows: 1fr')
    expect(out).toContain('grid-template-rows var(--duration-expand) var(--ease-release)')
    // Closed rows are out of view; open, they fade in after the height has opened.
    expect(out).toContain('opacity: 0')
    expect(out).toContain('opacity: 1')
    expect(out).toContain('opacity var(--duration-expand-rows) var(--ease-release) var(--duration-expand)')
    expect(out).toContain('opacity var(--duration-reduced) var(--ease-release)')
    expect(out).toContain('transition: none')
  })

  it.each([
    ['initials-3', 'var(--person-3)'],
    ['initials-3', 'var(--initials-ink)'],
    ['move', 'var(--terracotta)'],
    ['move', 'var(--terracotta-hover)'],
    ['move', 'var(--terracotta-pressed)'],
    ['move', 'var(--on-terracotta)'],
    ['behind-sheet', 'opacity: 0.45'],
    ['card-attend', 'var(--cream)'],
    ['card-attend', '--focus-color: var(--color-page)'],
    ['focus-ring', 'var(--focus-color, var(--ink))'],
    ['border-ink', 'border: 1.5px solid var(--ink)'],
    ['rounded-t-sheet', 'var(--radius-sheet)'],
    ['p-0', 'var(--spacing-0)'],
    ['h-button', 'var(--spacing-button)'],
  ])('%s reads %s', async (candidate, token) => {
    expect(await build([candidate])).toContain(token)
  })

  it('text-placeholder is --placeholder; text-inactive is the --inactive fill, banned as text', async () => {
    expect(rule(await build(['text-placeholder']), '.text-placeholder')).toContain('color: var(--placeholder)')
    expect(rule(await build(['text-inactive']), '.text-inactive')).toContain('color: var(--color-inactive)')
  })

  it('nothing loops but the presence dots, and the caret, which is a cursor (DESIGN §3 Motion 9, ADR-0025)', () => {
    const sources = ['./theme.css', './base.css', './index.css'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')
    const loops = [...sources.matchAll(/animation:\s*([\w-]+)[^;]*\binfinite\b/g)].map((m) => m[1]).sort()
    expect(loops).toEqual(['caret-blink', 'presence-wave'])
    expect(sources).not.toMatch(/animation-iteration-count:\s*infinite/)
  })

  it('the presence dots wave on the spring, 2.4s a round, and are still under reduced motion', async () => {
    const out = await build(['presence-dot'])
    expect(rule(out, '.presence-dot')).toContain('animation: presence-wave var(--duration-wave) infinite')
    expect(out).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*animation: none/)
    expect(out).toContain('--duration-wave: 2400ms')
  })

  it('the document font is the words stack, never a system font (DESIGN §8)', async () => {
    const out = await build([])
    expect(out).toContain('--default-font-family: var(--font-words)')
    expect(out).not.toMatch(/--font-(?:words|figures):[^;]*(?:system-ui|-apple-system|BlinkMacSystemFont)/)
  })

  // These survive the reset; scripts/check-design.ts bans all but p-px.
  it.each(['rounded-full', 'rounded-none', 'shadow-none', 'ring-2', 'p-px', 'opacity-50', 'text-surface', 'text-page', 'text-inactive', 'bg-surface/50'])(
    '%s is still generated by Tailwind',
    async (candidate) => {
      expect(await produces(candidate)).toBe(true)
    },
  )
})
