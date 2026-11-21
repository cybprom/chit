import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CommandButton } from '../ui/CommandBar.tsx'
import { PRESS } from '../ui/press.ts'
import { TextField } from '../ui/TextField.tsx'

// Every token in DESIGN.md §1–§3, drawn with the utilities app code will use.
// Values are read back from the computed style, so a missing token prints nothing.

const fills = [
  ['--color-field', 'bg-field border border-line-strong'],
  ['--color-field-raised', 'bg-field-raised'],
  ['--color-line', 'bg-line'],
  ['--color-line-strong', 'bg-line-strong'],
  ['--color-ink', 'bg-ink'],
  ['--color-ink-quiet', 'bg-ink-quiet'],
  ['--color-ink-meta', 'bg-ink-meta'],
  ['--color-ink-disabled', 'bg-ink-disabled'],
  ['--nontext', 'dot-nontext'],
  ['--color-action', 'bg-action'],
  ['--attend', 'dot-attend'],
  ['--color-attend-text', 'bg-attend-text'],
  ['--color-focus', 'bg-focus'],
] as const

const inks = [
  ['--color-ink', 'text-ink'],
  ['--color-ink-quiet', 'text-ink-quiet'],
  ['--color-ink-meta', 'text-ink-meta'],
  ['--color-ink-disabled', 'text-ink-disabled'],
  ['--color-action', 'text-action'],
  ['--color-attend-text', 'text-attend-text'],
] as const

const onFills = [
  ['--on-action', 'bg-action text-on-action'],
  ['--on-ink', 'bg-ink text-on-ink'],
] as const

const types = [
  ['hero', 'type-hero', '128.40'],
  ['entry', 'type-entry', '82.20'],
  ['field', 'type-field', 'Aleks R.'],
  ['count', 'type-count', '9'],
  ['amount', 'type-amount', '36.20'],
  ['amount-sm', 'type-amount-sm', '14.17'],
  ['title', 'type-title', 'LISBON, MARCH'],
  ['figure', 'type-figure', 'Tram tickets 11.00'],
  ['row', 'type-row', 'Inés R. 18.00'],
  ['row-caps', 'type-row-caps', 'THEO B. 18.00'],
  ['body', 'type-body', 'A transfer between banks is still moving.'],
  ['list', 'type-list', 'Dinner at Ramiro 150.00'],
  ['button', 'type-button', 'PAY THEO 18.00'],
  ['button-sm', 'type-button-sm', 'KEEP THIS ONE'],
  ['sentence', 'type-sentence', 'Your share would be 50.00.'],
  ['sentence-sm', 'type-sentence-sm', 'She noted: return tickets, not one way.'],
  ['meta', 'type-meta', 'OWES YOU · 12 ENTRIES'],
  ['label', 'type-label', 'OWED TO YOU, IN TOTAL'],
  ['status', 'type-status', 'CATCHING UP · 3 OF 7'],
] as const

const spacing = [
  ['--spacing-0', 'w-0'],
  ['--spacing-1', 'w-1'],
  ['--spacing-2', 'w-2'],
  ['--spacing-3', 'w-3'],
  ['--spacing-4', 'w-4'],
  ['--spacing-5', 'w-5'],
  ['--spacing-6', 'w-6'],
  ['--spacing-7', 'w-7'],
  ['--spacing-8', 'w-8'],
  ['--spacing-9', 'w-9'],
  ['--spacing-tap', 'w-tap'],
  ['--spacing-command', 'w-command'],
  ['--spacing-row', 'w-row'],
] as const

const rules = [
  ['HAIRLINE 1PX --LINE', 'border-t border-line'],
  ['SECTION RULE 2PX --LINE', 'border-t-2 border-line'],
  ['PANEL BORDER 1PX --LINE-STRONG', 'border border-line-strong h-tap'],
  ['SIGNAL RAIL 3PX --ACTION', 'border-l-3 border-l-action h-tap'],
  ['SIGNAL RAIL 3PX --ATTEND', 'border-l-3 rail-attend h-tap'],
  ['BARRIER RULE 1PX --INK', 'border-t border-ink'],
  ['RULE --NONTEXT', 'border-t rule-nontext'],
  ['RULE --ATTEND', 'border-t rule-attend'],
] as const

const motion = [
  ['--duration-flip', ''],
  ['--duration-sheet', ''],
  ['--duration-sync', ''],
  ['--ease-standard', 'ease-standard'],
  ['--ease-exit', 'ease-exit'],
] as const

const focusTokens = ['--focus', '--focus-on-action', '--focus-width', '--focus-offset', '--focus-offset-in'] as const

function useTokens(): (name: string) => string {
  const [style, setStyle] = useState<CSSStyleDeclaration | null>(null)
  useEffect(() => setStyle(getComputedStyle(document.documentElement)), [])
  return (name) => style?.getPropertyValue(name).trim() ?? ''
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="type-label text-ink-meta">{title}</h2>
      {children}
    </section>
  )
}

function Name({ token, value }: { token: string; value: string }) {
  return (
    <span className="type-meta text-ink-meta" data-token={token}>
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
    <div className="flex flex-col gap-1">
      <Name token={name} value={computed} />
      <span ref={ref} className={className}>
        {sample}
      </span>
    </div>
  )
}

export default function Specimen() {
  const token = useTokens()
  const [chip, setChip] = useState(false)

  return (
    <main className="flex min-h-dvh flex-col gap-9 bg-field px-6 py-8 text-ink">
      <h1 className="type-title">SPECIMEN</h1>

      <Section title="COLOUR">
        <div className="flex flex-col gap-2">
          {fills.map(([name, className]) => (
            <div key={name} className="flex items-center gap-3">
              <span className={`h-tap w-command ${className}`} />
              <Name token={name} value={token(name)} />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          {inks.map(([name, className]) => (
            <div key={name} className="flex items-baseline gap-3">
              <span className={`type-row ${className}`}>Maya 36.20</span>
              <Name token={name} value={token(name)} />
            </div>
          ))}
          {onFills.map(([name, className]) => (
            <div key={name} className="flex items-center gap-3">
              <span className={`type-button-sm px-3 py-2 ${className}`}>ADD 12.00</span>
              <Name token={name} value={token(name)} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="TYPE">
        {types.map(([name, className, sample]) => (
          <TypeSample key={name} name={name} className={className} sample={sample} />
        ))}
      </Section>

      <Section title="SPACING">
        {spacing.map(([name, className]) => (
          <div key={name} className="flex items-center gap-3">
            <span className={`h-2 bar-nontext ${className}`} />
            <Name token={name} value={token(name)} />
          </div>
        ))}
      </Section>

      <Section title="SURFACE">
        {rules.map(([name, className]) => (
          <div key={name} className="flex flex-col gap-2">
            <span className="type-meta text-ink-meta">{name}</span>
            <div className={className} />
          </div>
        ))}
        <div className="flex flex-col gap-2 bg-field-raised p-4">
          <span className="type-meta text-ink-meta">LINE ON --FIELD-RAISED 1PX --LINE-STRONG</span>
          <div className="border-t border-line-strong" />
          <span className="type-meta text-ink-meta">--LINE ON --FIELD-RAISED, INVISIBLE BY DESIGN</span>
          <div className="border-t border-line" />
        </div>
      </Section>

      <Section title="SIZE">
        <div className="flex items-center gap-3">
          <span className="inline-flex min-h-tap items-center border border-line-strong px-4 type-status">IR</span>
          <span className="type-meta text-ink-meta">CHIP MIN-H --SPACING-TAP, PX --SPACING-4</span>
        </div>
        <div className="flex items-center gap-3 text-ink-meta">
          <span className="size-status-square bg-current" />
          <Name token="--spacing-status-square" value={token('--spacing-status-square')} />
        </div>
        <div className="flex flex-col gap-2">
          <span className="h-audit-bar w-command bar-nontext" />
          <Name token="--spacing-audit-bar" value={token('--spacing-audit-bar')} />
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex h-header-chip items-center border border-line-strong px-2 type-status text-ink-meta">MO</span>
          <Name token="--spacing-header-chip" value={token('--spacing-header-chip')} />
        </div>
      </Section>

      <Section title="MOTION">
        {motion.map(([name, className]) => (
          <span key={name} className={className}>
            <Name token={name} value={token(name)} />
          </span>
        ))}
        <button
          type="button"
          aria-pressed={chip}
          onClick={() => setChip(!chip)}
          className={`focus-ring min-h-tap border border-line-strong px-4 type-status transition-colors duration-(--duration-flip) ease-standard ${chip ? 'bg-ink text-on-ink' : 'text-ink'}`}
        >
          MO
        </button>
      </Section>

      <Section title="FOCUS">
        {focusTokens.map((name) => (
          <Name key={name} token={name} value={token(name)} />
        ))}
        <div className="flex flex-col gap-4" data-focus-specimen>
          <button type="button" className={`focus-ring h-command border border-line-strong type-button ${PRESS}`}>
            BACK TO GROUP
          </button>
          <CommandButton inactive>TYPE A NAME</CommandButton>
          <button
            type="button"
            className="focus-ring focus-on-action h-command bg-action text-on-action type-button"
          >
            PAY THEO 18.00
          </button>
          <div className="flex gap-2">
            {['MO', 'IR', 'TB'].map((initials) => (
              <button
                key={initials}
                type="button"
                className="focus-ring min-h-tap border border-line-strong px-4 type-status"
              >
                {initials}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`focus-ring-in flex h-command items-center justify-between border-t border-line type-row ${PRESS}`}
          >
            <span>THEO B.</span>
            <span className="type-amount">18.00</span>
          </button>
          <div className="grid grid-cols-3 gap-px bg-field-raised">
            {['1', '2', '3'].map((digit) => (
              <button key={digit} type="button" className="focus-ring-in h-command bg-field type-amount">
                {digit}
              </button>
            ))}
          </div>
          <SpecimenField />
        </div>
      </Section>
    </main>
  )
}

// A text field shows focus as its hairline at 2px --focus, never a ring (DESIGN §3).
function SpecimenField() {
  const [name, setName] = useState('')
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="specimen-name" className="type-label text-ink-meta">
        YOUR NAME
      </label>
      <TextField id="specimen-name" placeholder="Your name" value={name} onChange={setName} />
    </div>
  )
}
