import type { ReactNode } from 'react'

// The field of DESIGN §3 States, as the specimen draws it: --surface, radius 18, padding 18
// across; hover turns the border --key-pressed; focus turns it 1.5px --ink, its one focus
// indicator: no ring (§3 Focus, owner 2026-11-23).
const BOX = 'flex h-button items-center gap-10 rounded-field border border-line bg-surface px-18 hover:border-key-pressed field-typing'

export function FieldBox({ children }: { children: ReactNode }) {
  return (
    <div data-field className={BOX}>
      {children}
    </div>
  )
}

type InputProps = {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder?: string | undefined
  autoFocus?: boolean
  autoComplete?: string
  // Assertion 24: named by visible text, never by its placeholder.
  labelledBy?: string | undefined
  label?: string | undefined
  onBlur?: () => void
  onFocus?: () => void
  onEnter?: () => void
  // Inside a sheet a field is --field (DESIGN §1 Colour by job).
  fill?: 'surface' | 'field'
  // An amount: digits being typed are figures (assertion 25), with the decimal keyboard.
  figures?: boolean
}

// The text is a name, so the row name role (the frames' 16 and 18 are not tokens, DESIGN §2).
export function Input({ id, value, onChange, placeholder, autoFocus = false, autoComplete = 'off', labelledBy, label, onBlur, onFocus, onEnter, fill = 'surface', figures = false }: InputProps) {
  return (
    <input
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onFocus={onFocus}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || onEnter === undefined) return
        event.preventDefault()
        onEnter()
      }}
      placeholder={placeholder}
      aria-labelledby={labelledBy}
      aria-label={label}
      autoComplete={autoComplete}
      // biome-ignore lint/a11y/noAutofocus: a screen whose one job is this field opens on it
      autoFocus={autoFocus}
      spellCheck={false}
      inputMode={figures ? 'decimal' : undefined}
      className={`h-full min-h-tap w-full min-w-0 ${fill === 'field' ? 'bg-field' : 'bg-surface'} text-ink caret-ink outline-none focus-visible:outline-none ${figures ? 'type-row-figure' : 'type-row-name'} placeholder-quiet`}
    />
  )
}

// A label over its field, 10 apart, as a section label is over its list (DESIGN §3).
export function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-10">
      <label htmlFor={htmlFor} className="type-section-label text-ink-secondary">
        {label}
      </label>
      {children}
    </div>
  )
}

// The same field on a sheet: --field, as the sheet's search field (DESIGN §1, §3 States).
export function SheetFieldBox({ children }: { children: ReactNode }) {
  return (
    <div data-field className="flex h-button items-center gap-10 rounded-field border border-field bg-field px-18 field-typing">
      {children}
    </div>
  )
}
