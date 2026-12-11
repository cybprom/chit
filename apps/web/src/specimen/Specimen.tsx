import { useEffect, useRef, useState, type ReactNode } from 'react'
import { footerLine, type FooterLine } from '../ui/footer-state.ts'
import { SyncFooter } from '../ui/SyncFooter.tsx'

// Every token in DESIGN.md §1–§3, drawn with the utilities app code will use.
// Values are read back from the computed style, so a missing token prints nothing.

const surfaces = ['page', 'surface', 'field', 'selected', 'inactive', 'field-inactive', 'key-pressed', 'chip-hover', 'line', 'progress-track', 'scrim'] as const
const bg: Record<(typeof surfaces)[number], string> = {
  page: 'bg-page',
  surface: 'bg-surface',
  field: 'bg-field',
  selected: 'bg-selected',
  inactive: 'bg-inactive',
  'field-inactive': 'bg-field-inactive',
  'key-pressed': 'bg-key-pressed',
  'chip-hover': 'bg-chip-hover',
  line: 'bg-line',
  'progress-track': 'bg-progress-track',
  scrim: 'bg-scrim',
}

const people = [
  ['--person-1', 'initials-1', 'A'],
  ['--person-2', 'initials-2', 'T'],
  ['--person-3', 'initials-3', 'P'],
  ['--person-4', 'initials-4', 'I'],
  ['--person-5', 'initials-5', 'M'],
  ['--person-6', 'initials-6', 'J'],
  ['--person-7', 'initials-7', 'S'],
  ['--person-8', 'initials-8', 'N'],
  ['--person-9', 'initials-9', 'H'],
] as const

const figureTypes = [
  ['entry', 'type-entry', '42.50'],
  ['display', 'type-display', '128.40'],
  ['move', 'type-move', '82.20'],
  ['share', 'type-share', '50.00'],
  ['keypad', 'type-keypad', '7 8 9'],
  ['row-figure-move', 'type-row-figure-move', '22.20'],
  ['row-figure', 'type-row-figure', '1,284.50'],
  ['figure-button', 'type-figure-button', '18.00'],
  ['symbol-entry', 'type-symbol-entry', '€'],
  ['symbol-display', 'type-symbol-display', '€'],
  ['symbol-move', 'type-symbol-move', 'Fr'],
] as const

const wordTypes = [
  ['title', 'type-title', 'Your groups'],
  ['group-name', 'type-group-name', 'Ski house, Jan'],
  ['sheet-title', 'type-sheet-title', 'Who paid?'],
  ['card-title-lg', 'type-card-title-lg', 'Maya and Theo both changed it'],
  ['card-title', 'type-card-title', 'Two versions of Boat'],
  ['row-name', 'type-row-name', 'Theo B.'],
  ['row-name-move', 'type-row-name-move', 'Nkem A.'],
  ['button', 'type-button', 'Settle up'],
  ['body', 'type-body', 'Maya and Theo both changed it while offline. Pick the one that happened.'],
  ['section-label', 'type-section-label', 'You owe'],
  ['secondary', 'type-secondary', 'Inés paid · Sat 23 Jan'],
  ['caption', 'type-caption', 'Only the people in this group see it'],
] as const

const spacing = [
  ['--spacing-0', 'w-0'],
  ['--spacing-4', 'w-4'],
  ['--spacing-6', 'w-6'],
  ['--spacing-8', 'w-8'],
  ['--spacing-10', 'w-10'],
  ['--spacing-12', 'w-12'],
  ['--spacing-14', 'w-14'],
  ['--spacing-15', 'w-15'],
  ['--spacing-16', 'w-16'],
  ['--spacing-18', 'w-18'],
  ['--spacing-20', 'w-20'],
  ['--spacing-24', 'w-24'],
  ['--spacing-28', 'w-28'],
  ['--spacing-tap', 'w-tap'],
  ['--spacing-key', 'w-key'],
  ['--spacing-button', 'w-button'],
  ['--spacing-initials-row', 'w-initials-row'],
  ['--spacing-initials-dense', 'w-initials-dense'],
  ['--spacing-initials-header', 'w-initials-header'],
  ['--spacing-initials-inline', 'w-initials-inline'],
  ['--spacing-initials-value', 'w-initials-value'],
  ['--spacing-sync-dot', 'w-sync-dot'],
  ['--spacing-sync-bar', 'w-sync-bar'],
  ['--spacing-sync-bar-height', 'w-sync-bar-height'],
] as const

const radii = [
  ['--radius-pill', 'rounded-pill'],
  ['--radius-sheet', 'rounded-t-sheet'],
  ['--radius-move-card', 'rounded-move-card'],
  ['--radius-list', 'rounded-list'],
  ['--radius-card', 'rounded-card'],
  ['--radius-row', 'rounded-row'],
  ['--radius-field', 'rounded-field'],
  ['--radius-tile', 'rounded-tile'],
  ['--radius-key', 'rounded-key'],
  ['--radius-input-sm', 'rounded-input-sm'],
  ['--radius-toggle', 'rounded-toggle'],
  ['--radius-check', 'rounded-check'],
  ['--radius-grabber', 'rounded-grabber'],
  ['--radius-caret', 'rounded-caret'],
] as const

// DESIGN §3 Sync footer, from sample sync states through the same function the screens use.
// 06, the storage risk, is not built yet.
const syncStates: readonly (readonly [string, FooterLine])[] = [
  ['01 Saved on this phone', footerLine({ state: 'offline', held: 0 })],
  ['02 Held offline', footerLine({ state: 'offline', held: 3 })],
  ['03 Catching up', footerLine({ state: 'catching-up', held: 0, progress: { done: 3, total: 7 } })],
  ['04 Up to date', footerLine({ state: 'live', held: 0 })],
  ['05 Someone adding', footerLine({ state: 'live', held: 0 }, [{ face: { key: 'ines', initial: 'I', colour: 4 }, name: 'Inés' }])],
]

const durations = ['--duration-release', '--duration-sheet-open', '--duration-sheet-close', '--duration-scrim', '--duration-expand', '--duration-expand-rows', '--duration-arrive', '--duration-reduced'] as const
const eases = [
  ['--ease-sheet', 'ease-sheet'],
  ['--ease-release', 'ease-release'],
  ['--ease-close', 'ease-close'],
] as const

// DESIGN §3 States. The live control takes its pressed and hover fills from the pointer;
// the other cells hold each fill still so it can be seen.
const PRESS = 'transition-colors duration-(--duration-release) ease-release'
const states = [
  {
    name: 'Money move',
    live: `move ${PRESS} h-button rounded-pill px-24 type-button`,
    pressed: null,
    hover: null,
    inactive: 'bg-inactive text-placeholder h-button rounded-pill px-24 type-button',
    label: 'Pay Theo',
  },
  {
    name: 'Confirm',
    live: `bg-surface border-ink hover:bg-field active:bg-selected ${PRESS} h-button rounded-pill px-24 type-button`,
    pressed: 'bg-selected border-ink h-button rounded-pill px-24 type-button',
    hover: 'bg-field border-ink h-button rounded-pill px-24 type-button',
    inactive: 'bg-inactive text-placeholder h-button rounded-pill px-24 type-button',
    label: 'Add',
  },
  {
    name: 'Secondary',
    live: `bg-surface hover:bg-field active:bg-selected ${PRESS} h-button rounded-pill px-24 type-button`,
    pressed: 'bg-selected h-button rounded-pill px-24 type-button',
    hover: 'bg-field h-button rounded-pill px-24 type-button',
    inactive: 'bg-inactive text-placeholder h-button rounded-pill px-24 type-button',
    label: 'Not yet',
  },
  {
    name: 'Row',
    live: `bg-surface hover:bg-field active:bg-selected ${PRESS} min-h-tap rounded-tile px-12 type-row-name`,
    pressed: 'bg-selected min-h-tap rounded-tile px-12 type-row-name',
    hover: 'bg-field min-h-tap rounded-tile px-12 type-row-name',
    inactive: 'bg-surface text-placeholder min-h-tap rounded-tile px-12 type-row-name',
    label: 'Theo B.',
  },
  {
    name: 'Chip',
    live: `bg-field hover:bg-chip-hover active:bg-selected ${PRESS} min-h-tap rounded-pill px-16 type-row-name`,
    pressed: 'bg-selected min-h-tap rounded-pill px-16 type-row-name',
    hover: 'bg-chip-hover min-h-tap rounded-pill px-16 type-row-name',
    inactive: 'bg-field text-placeholder min-h-tap rounded-pill px-16 type-row-name',
    label: 'Copy',
  },
  {
    name: 'Keypad key',
    live: `bg-page hover:bg-selected active:bg-key-pressed ${PRESS} h-key min-w-button rounded-key type-keypad`,
    pressed: 'bg-key-pressed h-key min-w-button rounded-key type-keypad',
    hover: 'bg-selected h-key min-w-button rounded-key type-keypad',
    inactive: 'bg-page text-placeholder h-key min-w-button rounded-key type-keypad',
    label: '7',
  },
] as const

function useTokens(): (name: string) => string {
  const [style, setStyle] = useState<CSSStyleDeclaration | null>(null)
  useEffect(() => setStyle(getComputedStyle(document.documentElement)), [])
  return (name) => style?.getPropertyValue(name).trim() ?? ''
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-10">
      <h2 className="type-section-label text-ink-secondary">{title}</h2>
      {children}
    </section>
  )
}

function Name({ token, value }: { token: string; value: string }) {
  return (
    <span className="type-secondary text-ink-secondary" data-token={token}>
      {token} {value}
    </span>
  )
}

function TypeSample({ name, className, sample }: { name: string; className: string; sample: string }) {
  const [computed, setComputed] = useState('')
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const s = getComputedStyle(ref.current)
    setComputed(`${s.fontFamily.split(',')[0]} ${s.fontSize} ${s.fontWeight} ${s.lineHeight} ${s.letterSpacing}`)
  }, [])
  return (
    <div className="flex flex-col gap-4">
      <span className="type-secondary text-ink-secondary" data-type={name}>
        type-{name} {computed}
      </span>
      <span ref={ref} className={`text-ink ${className}`}>
        {sample}
      </span>
    </div>
  )
}

export default function Specimen() {
  const token = useTokens()
  const [amount, setAmount] = useState('')

  return (
    <main className="flex min-h-dvh flex-col gap-24 bg-page px-20 pt-8 pb-28 text-ink">
      <h1 className="type-title">Specimen</h1>

      <Section title="Surfaces">
        <div className="flex flex-col gap-8">
          {surfaces.map((name) => (
            <div key={name} className="flex items-center gap-12">
              <span className={`h-tap w-button rounded-tile border border-line ${bg[name]}`} />
              <Name token={`--color-${name}`} value={token(`--color-${name}`)} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Text">
        <div className="flex flex-col gap-8 rounded-list bg-surface p-16">
          <span className="type-row-name text-ink">Theo B.</span>
          <Name token="--ink" value={token('--ink')} />
          <span className="type-secondary text-ink-secondary">Owes you</span>
          <Name token="--ink-secondary" value={token('--ink-secondary')} />
          <span className="type-body text-placeholder">Type an amount</span>
          <Name token="--placeholder" value={token('--placeholder')} />
        </div>
      </Section>

      <Section title="The money signal">
        <div className="flex flex-col gap-6 rounded-list bg-surface p-4">
          <div className="flex items-center justify-between rounded-row move-wash px-14 py-12">
            <span className="type-row-name-move">Nkem A.</span>
            <span className="type-row-figure-move">22.20</span>
          </div>
          <div className="border-b rule-move-wash" />
        </div>
        <button type="button" className={`focus-ring move ${PRESS} h-button rounded-pill px-24 type-button`}>
          Pay Nkem <span className="type-figure-button">22.20</span>
        </button>
        <Name token="--terracotta" value={token('--terracotta')} />
        <Name token="--terracotta-pressed" value={token('--terracotta-pressed')} />
        <Name token="--terracotta-hover" value={token('--terracotta-hover')} />
        <Name token="--terracotta-wash" value={token('--terracotta-wash')} />
        <Name token="--terracotta-wash-line" value={token('--terracotta-wash-line')} />
        <Name token="--on-terracotta" value={token('--on-terracotta')} />
      </Section>

      <Section title="The dark card">
        <div className="flex flex-col gap-10 rounded-card card-attend p-18">
          <span className="type-card-title">Maya and Theo both changed it</span>
          <span className="type-secondary text-attend-quiet">
            Your share would be <span className="type-figure-inline">50.00</span> or <span className="type-figure-inline">40.00</span>.
          </span>
          <button type="button" className="focus-ring attend-button h-tap self-start rounded-pill px-16 type-button">
            Decide
          </button>
        </div>
        <Name token="--cream" value={token('--cream')} />
        <Name token="--cream-dim" value={token('--cream-dim')} />
      </Section>

      <Section title="People">
        <div className="flex flex-col gap-8">
          {people.map(([name, className, initial]) => (
            <div key={name} className="flex items-center gap-12">
              <span className={`flex size-initials-row items-center justify-center rounded-pill type-caption ${className}`}>{initial}</span>
              <Name token={name} value={token(name)} />
            </div>
          ))}
          <Name token="--initials-ink" value={token('--initials-ink')} />
        </div>
      </Section>

      <Section title="Type">
        {[...figureTypes, ...wordTypes].map(([name, className, sample]) => (
          <TypeSample key={name} name={name} className={className} sample={sample} />
        ))}
        <p className="type-body" data-type="figure-inline">
          <span className="type-figure-inline">4.72</span> each. The extra <span className="type-figure-inline">0.02</span> will be added to Theo’s share.
        </p>
        <p className="type-secondary text-ink-secondary" data-type="figure-plain">
          Inés paid · Sat <span className="type-figure-plain">23</span> Jan · <span className="type-figure-plain">5</span> people
        </p>
      </Section>

      <Section title="Sync footer">
        {syncStates.map(([state, line]) => (
          <div key={state} data-specimen-sync={state} className="flex flex-col gap-4">
            <span className="type-caption text-ink-secondary">{state}</span>
            <SyncFooter line={line} />
          </div>
        ))}
      </Section>

      <Section title="Spacing">
        {spacing.map(([name, className]) => (
          <div key={name} className="flex items-center gap-12">
            <span className={`h-8 bg-progress-track ${className}`} />
            <Name token={name} value={token(name)} />
          </div>
        ))}
      </Section>

      <Section title="Radius">
        {radii.map(([name, className]) => (
          <div key={name} className="flex items-center gap-12">
            <span className={`h-button w-button border border-line bg-surface ${className}`} />
            <Name token={name} value={token(name)} />
          </div>
        ))}
      </Section>

      <Section title="Surface">
        <div className="flex flex-col rounded-list bg-surface p-4">
          {['Theo B.', 'Inés R.', 'Maya K.'].map((name, i) => (
            <div key={name} className={`flex min-h-tap items-center justify-between px-12 ${i < 2 ? 'border-b border-line' : ''}`}>
              <span className="type-row-name">{name}</span>
              <span className="type-row-figure">18.00</span>
            </div>
          ))}
        </div>
        <div className="relative overflow-hidden rounded-card bg-scrim">
          <div className="behind-sheet flex flex-col gap-8 bg-page p-16">
            <span className="type-row-name">The screen behind a sheet</span>
          </div>
          <div className="flex flex-col items-center gap-10 rounded-t-sheet bg-surface px-20 pt-10 pb-28">
            <span className="type-sheet-title">Who paid?</span>
          </div>
        </div>
        <div className="h-4 w-button rounded-caret bg-progress-track">
          <div className="h-4 w-20 rounded-caret fill-progress" />
        </div>
      </Section>

      <Section title="States">
        <div className="flex flex-col gap-16" data-states>
          {states.map((s) => (
            <div key={s.name} className="flex flex-col gap-8">
              <span className="type-secondary text-ink-secondary">{s.name}: default, pressed, hover, inactive</span>
              <div className="flex flex-wrap items-center gap-8 rounded-tile bg-surface p-8">
                <button type="button" className={`focus-ring ${s.live}`}>
                  {s.label}
                </button>
                {s.pressed && <span className={`inline-flex items-center ${s.pressed}`}>{s.label}</span>}
                {s.hover && <span className={`inline-flex items-center ${s.hover}`}>{s.label}</span>}
                <button type="button" aria-disabled="true" className={`focus-ring ${s.inactive}`}>
                  {s.label}
                </button>
              </div>
            </div>
          ))}
          <div className="flex flex-col gap-8">
            <label htmlFor="specimen-amount" className="type-section-label text-ink-secondary">
              Amount
            </label>
            <input
              id="specimen-amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-button rounded-field border border-line bg-surface px-18 type-row-figure placeholder-quiet outline-none hover:border-key-pressed focus:border-ink focus-visible:outline-none"
            />
            <span className="flex h-button items-center rounded-field bg-field-inactive px-18 type-body text-placeholder">Inactive field</span>
          </div>
        </div>
      </Section>

      <Section title="Motion">
        {durations.map((name) => (
          <Name key={name} token={name} value={token(name)} />
        ))}
        {eases.map(([name, className]) => (
          <span key={name} className={className}>
            <Name token={name} value={token(name)} />
          </span>
        ))}
      </Section>
    </main>
  )
}
