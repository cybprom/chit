import type { Ref } from 'react'

// Long text narrows on Archivo's width axis before it scrolls (DESIGN §10.17, §10.30).
const NARROW_FROM = 9

type TextFieldProps = {
  id?: string
  label?: string
  value: string
  onChange: (value: string) => void
  autoComplete?: string
  autoFocus?: boolean
  ref?: Ref<HTMLInputElement>
}

// A name or a title being typed: Archivo entry over a hairline (DESIGN §10.30).
export function TextField({ id, label, value, onChange, autoComplete = 'off', autoFocus = false, ref }: TextFieldProps) {
  return (
    <input
      ref={ref}
      id={id}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      autoComplete={autoComplete}
      // biome-ignore lint/a11y/noAutofocus: a screen whose one job is this field opens on it (22, 19)
      autoFocus={autoFocus}
      spellCheck={false}
      className={`w-full min-w-0 border-b border-line bg-field py-2 type-entry text-ink focus-ring-in ${value.length >= NARROW_FROM ? 'font-stretch-condensed' : ''}`}
    />
  )
}
