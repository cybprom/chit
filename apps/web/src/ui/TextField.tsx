import { type ReactNode, useLayoutEffect, useRef } from 'react'

// DESIGN §2 FIELD: narrow only when the text would overflow, down to wdth 85, then scroll.
const NARROWEST = 85

function fit(input: HTMLInputElement): void {
  let stretch = 100
  input.style.fontStretch = `${stretch}%`
  while (stretch > NARROWEST && input.scrollWidth > input.clientWidth) {
    stretch -= 1
    input.style.fontStretch = `${stretch}%`
  }
}

// Focus is the hairline turned 2px --focus, never a ring (DESIGN §3, assertion 12). The
// line is its own element so the field does not move when it thickens.
function FocusLine() {
  return <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 border-b border-line peer-focus:border-b-2 peer-focus:border-focus" />
}

const FIELD = 'peer min-w-0 bg-field text-ink caret-ink outline-none placeholder:text-ink-disabled'

type FieldProps = {
  id?: string
  label?: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  autoComplete?: string
  autoFocus?: boolean
}

// A name or a title being typed, at the field size (DESIGN §10.30).
export function TextField({ id, label, placeholder, value, onChange, autoComplete = 'off', autoFocus = false }: Omit<FieldProps, 'onBlur'>) {
  const input = useRef<HTMLInputElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the width depends on the value
  useLayoutEffect(() => {
    const element = input.current
    if (element === null) return
    fit(element)
    // The webfont may arrive after the first measure and change the width.
    document.fonts.ready.then(() => fit(element))
  }, [value])
  return (
    <div className="relative">
      <input
        ref={input}
        id={id}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        // biome-ignore lint/a11y/noAutofocus: a screen whose one job is this field opens on it (DESIGN §10.30)
        autoFocus={autoFocus}
        spellCheck={false}
        className={`${FIELD} w-full pt-2 pb-3 type-field`}
      />
      <FocusLine />
    </div>
  )
}

// A field sharing a row with something else, at the row's type (DESIGN §10.30, decided
// 2026-11-22 for the expense description).
export function InlineField({ label, placeholder, value, onChange, onFocus, onEnter }: Omit<FieldProps, 'id' | 'autoComplete' | 'autoFocus' | 'onBlur'> & { onFocus?: () => void; onEnter?: () => void }) {
  return (
    <div className="relative min-w-0 flex-1">
      <input
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        onKeyDown={(event) => event.key === 'Enter' && onEnter?.()}
        autoComplete="off"
        enterKeyHint="done"
        className={`${FIELD} min-h-tap w-full type-body`}
      />
      <FocusLine />
    </div>
  )
}

// A field that is a row: the row's type, the row's hairline as its focus line.
export function RowField({ label, placeholder, value, onChange, onBlur, aside }: Omit<FieldProps, 'id' | 'autoComplete' | 'autoFocus'> & { aside?: ReactNode }) {
  return (
    <li className="relative flex min-h-tap items-center gap-3 pl-6">
      <input
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        autoComplete="off"
        spellCheck={false}
        className={`${FIELD} min-h-tap flex-1 type-body`}
      />
      {aside}
      <FocusLine />
    </li>
  )
}
