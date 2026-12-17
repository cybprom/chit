// Fails on styling that escapes the token system, confirmation dialogs, clock times and the
// browser's online flag (ADR-0012, ADR-0020, DESIGN.md §1, §5 assertions 15, 19 and 21, §7).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Violation = { file: string; line: number; rule: string; text: string }

const THEME = 'styles/theme.css'
const BANNED_WORDS = new Set(['primary', 'muted', 'error', 'success', 'warning'])
const SIZES =
  'xs|sm|base|lg|xl|[2-9]xl|entry|display|move|share|keypad|row-figure-move|row-figure|figure-button|symbol-entry|symbol-display|symbol-move|title|group-name|sheet-title|card-title-lg|card-title|row-name-move|row-name|button|body|section-label|secondary|caption'
const SURFACES = 'page|surface|field-inactive|field|selected|inactive|key-pressed|chip-hover|line|progress-track|scrim'
const RADII = 'pill|sheet|move-card|list|card|row|field|tile|key|input-sm|toggle|check|grabber|caret'
const RADIUS_TOKEN = new RegExp(`^rounded-(?:(?:[trblse]|tl|tr|br|bl|ss|se|es|ee)-)?(?:${RADII})$`)
const SANCTIONED_VARIABLE =
  /^duration-\(--duration-(?:release|sheet-open|sheet-close|scrim|expand|expand-rows|arrive|reduced)\)$/
const COLOUR_PREFIX = 'text|bg|border(?:-[trblxyse])?|outline|fill|stroke|decoration|caret|accent|divide|placeholder|from|via|to|shadow|ring'

const classRules: [string, RegExp][] = [
  ['shadow', /(?<![\w-])(?:inset-|drop-|text-)?shadow\b/g],
  ['ring', /(?<![\w-])(?:inset-)?ring\b/g],
  ['dark', /(?<![\w-])dark:/g],
  ['arbitrary', /(?<=\w)-\[[^\]]*\]/g],
  ['arbitrary', /(?<![^\s:!"'`{])\[[^\]\s]*[:&@][^\]\s]*\]/g],
  ['size', new RegExp(`(?<![\\w-])text-(?:${SIZES})(?![\\w-])`, 'g')],
  ['family', /(?<![\w-])font-(?:sans|mono|serif|words|figures)(?![\w-])/g],
  // ADR-0012 amendment 2026-11-21: escape hatches the theme cannot close.
  ['opacity', new RegExp(`(?<![\\w-])(?:${COLOUR_PREFIX})-[a-z][\\w-]*\\/\\d+`, 'g')],
  ['opacity', /(?<![\w-])opacity-[\w.]+/g],
  ['type', /(?<![\w-])(?:font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\d+)|leading-[\w.]+|tracking-[\w.]+)(?![\w-])/g],
  ['motion', /(?<![\w-])(?:duration-\d+|delay-\d+|ease-(?:in|out|in-out))(?![\w-])/g],
  // ADR-0020: a surface is never a text colour; restricted colours only through their utilities.
  ['surface-text', new RegExp(`(?<![\\w-])text-(?:${SURFACES})(?![\\w-])`, 'g')],
  ['restricted', new RegExp(`(?<![\\w-])(?:${COLOUR_PREFIX})-(?:terracotta|on-terracotta|cream|person|initials-ink)(?![\\w])`, 'g')],
  ['restricted', /(?<![\w-])(?:bg|fill|from|via|to|divide)-ink(?![\w-])/g],
]

// Outside theme.css, the restricted colours are never read directly.
const RESTRICTED_VAR = /var\(--(?:terracotta|on-terracotta|cream|person-|initials-ink)/g
const INK_FILL = /background(?:-color)?\s*:\s*var\(--ink\)/g
const OPACITY_PROPERTY = /(?<![\w-])opacity\s*:/g

// Assertion 21: no confirmation dialog. Assertion 15: no clock time anywhere.
const CONFIRM = /(?<![\w$])(?:window\.)?(?:confirm|alert)\s*\(/g
// ARCHITECTURE §9: online state comes from the socket, never the browser's guess.
const ONLINE = /(?<![\w$])navigator\s*\.\s*onLine\b|addEventListener\(\s*['"`](?:online|offline)['"`]|\.on(?:online|offline)\b/g
// The one exception: the online event as a hint to reconnect now, in the module that only
// nudges the sync drivers (DESIGN §3 Sync footer). It never says anything on screen.
const ONLINE_HINT = /^addEventListener\(\s*['"`]online['"`]/
const RECONNECT = 'ledger/reconnect.ts'
// ADR-0025: script animates in one module, so reduced motion is asked about in one place.
const ANIMATE = /\.\s*animate\s*(?:\?\.)?\s*\(|\bstartViewTransition\b|\bnew\s+(?:Animation|KeyframeEffect)\b/g
const MOTION = 'ui/motion.ts'
const inMotion = (file: string): boolean => file.split(sep).join('/').endsWith(MOTION)
const CLOCK =
  /(?<![\w$])(?:toLocaleTimeString|get(?:UTC)?(?:Hours|Minutes)|timeStyle|hour12|hourCycle)\b|(?<![\w$-])(?:hour|minute)\s*:\s*['"`]|HH:mm/g

type Scanned = { code: string; strings: { start: number; text: string }[] }

// Blanks comments (keeping offsets) and collects string literal bodies.
function scan(source: string, css: boolean): Scanned {
  const out = source.split('')
  const strings: Scanned['strings'] = []
  let i = 0
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' '
  }
  while (i < source.length) {
    const c = source[i]
    const next = source[i + 1]
    if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2)
      const stop = end === -1 ? source.length : end + 2
      blank(i, stop)
      i = stop
    } else if (!css && c === '/' && next === '/') {
      const end = source.indexOf('\n', i)
      const stop = end === -1 ? source.length : end
      blank(i, stop)
      i = stop
    } else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      while (j < source.length && source[j] !== c && (c === '`' || source[j] !== '\n')) {
        j += source[j] === '\\' ? 2 : 1
      }
      strings.push({ start: i + 1, text: source.slice(i + 1, j) })
      i = j + 1
    } else {
      i++
    }
  }
  return { code: out.join(''), strings }
}

function lineOf(source: string, offset: number): number {
  let line = 1
  for (let k = 0; k < offset && k < source.length; k++) if (source[k] === '\n') line++
  return line
}

export function checkSource(file: string, source: string): Violation[] {
  const css = file.endsWith('.css')
  const theme = file.split(sep).join('/').endsWith(THEME)
  const { code, strings } = scan(source, css)
  const found: Violation[] = []
  const add = (rule: string, offset: number, text: string) =>
    found.push({ file, line: lineOf(source, offset), rule, text })

  // In CSS every identifier can be a class (@apply, selectors); in TS only strings can.
  const regions = css ? [{ start: 0, text: code }] : strings

  for (const region of regions) {
    for (const [rule, pattern] of classRules) {
      // The theme defines --ease-release: ease-out, verbatim from DESIGN §1.
      if (theme && rule === 'motion') continue
      for (const m of region.text.matchAll(pattern)) add(rule, region.start + m.index, m[0])
    }
    for (const m of region.text.matchAll(/(?<![\w-])rounded(?:-[\w-]+)?/g)) {
      if (!RADIUS_TOKEN.test(m[0])) add('rounded', region.start + m.index, m[0])
    }
    if (!theme) {
      for (const m of region.text.matchAll(RESTRICTED_VAR)) add('restricted', region.start + m.index, m[0])
    }
    for (const m of region.text.matchAll(/[\w-]+-\([^)]*\)/g)) {
      if (!SANCTIONED_VARIABLE.test(m[0])) add('arbitrary', region.start + m.index, m[0])
    }
    if (css) {
      for (const m of region.text.matchAll(/(?<![a-z])(primary|muted|error|success|warning)(?![a-z])/gi)) {
        add('variant', region.start + m.index, m[0])
      }
    } else {
      for (const m of region.text.matchAll(/\S+/g)) {
        const utility = m[0].slice(m[0].lastIndexOf(':') + 1)
        if (utility.split('-').some((part) => BANNED_WORDS.has(part))) {
          add('variant', region.start + m.index, m[0])
        }
      }
    }
  }

  if (!css) {
    for (const m of code.matchAll(CONFIRM)) add('confirm', m.index, m[0])
    for (const m of code.matchAll(CLOCK)) add('clock', m.index, m[0])
    const reconnect = file.split(sep).join('/').endsWith(RECONNECT)
    for (const m of code.matchAll(ONLINE)) if (!(reconnect && ONLINE_HINT.test(m[0]))) add('online', m.index, m[0])
    if (!inMotion(file)) for (const m of code.matchAll(ANIMATE)) add('animate', m.index, m[0])
    for (const m of code.matchAll(/<[A-Za-z][\w.]*(?:\s[^<>]*?)?\s(primary|muted|error|success|warning)(?=[\s=/>])/g)) {
      add('variant', m.index, m[1] ?? m[0])
    }
  }

  if (!theme) {
    // Content entering may fade (DESIGN §3 Motion, Opacity), and script animates only there.
    if (!inMotion(file)) for (const m of code.matchAll(OPACITY_PROPERTY)) add('opacity', m.index, m[0])
    if (css) for (const m of code.matchAll(INK_FILL)) add('restricted', m.index, m[0])
    for (const m of code.matchAll(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g)) {
      add('hex', m.index, m[0])
    }
  }

  return found.sort((a, b) => a.line - b.line)
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return files(path)
    // Tests name banned classes to prove they produce nothing; they never ship.
    return /\.(tsx?|css)$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [path] : []
  })
}

export function checkTree(root: string): Violation[] {
  return files(root).flatMap((path) => checkSource(relative(root, path), readFileSync(path, 'utf8')))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? fileURLToPath(new URL('../apps/web/src', import.meta.url))
  const violations = checkTree(root)
  if (violations.length > 0) {
    for (const v of violations) console.error(`${join(root, v.file)}:${v.line}  ${v.rule}  ${v.text}`)
    console.error(`\n${violations.length} off-system style(s). See ADR-0012, ADR-0020 and DESIGN.md §1, §7.`)
    process.exit(1)
  }
  console.log(`${relative(process.cwd(), root) || '.'} uses only the token system`)
}
