// Pieces of the form sheets (06-add-expense-split-equally, -exact-left-to-assign,
// -percentage, -sheet-several-payers).
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Caret } from './Caret.tsx'
import { useFresh, useShift } from './in-place.ts'
import { useSheetKeys } from './Sheet.tsx'
import { Check } from './icons.tsx'
import { type Segment, Sentence } from './Words.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

// Segments on a --field track; the chosen one --selected (DESIGN §1, the frame's white
// segment is off-token). Chip states otherwise (§3 States). A full 44px target (assertion 20).
export function Segments<T extends string>({ options, value, onChange }: { options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return (
    <div className="flex shrink-0 gap-4 rounded-pill bg-field p-4">
      {options.map((option) => {
        const on = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.value)}
            className={`focus-ring min-h-tap flex-1 rounded-pill px-8 type-section-label ${RELEASE} ${on ? 'bg-selected text-ink' : 'text-ink-secondary hover:bg-chip-hover active:bg-selected'}`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

// A share typed in a row: --field, radius 10, right-aligned figures; typing turns it --surface
// with the 1.5px --ink border, a field's one focus indicator (§3 States, Focus). Named by the
// person's name beside it, never by its placeholder (assertion 24).
export function SmallInput({
  value,
  onChange,
  labelledBy,
  placeholder,
  suffix,
  decimal = true,
}: { value: string; onChange: (text: string) => void; labelledBy: string; placeholder: string; suffix?: string | undefined; decimal?: boolean }) {
  const keys = useSheetKeys()
  const latest = useRef(onChange)
  latest.current = onChange
  const [typing, setTyping] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // The keypad types at the end, as on the amount: a tap or an arrow that moves the field's caret
  // puts it back there.
  useEffect(() => {
    const field = input.current
    if (!typing || field === null) return
    const atEnd = () => {
      const end = field.value.length
      if (document.activeElement === field && (field.selectionStart !== end || field.selectionEnd !== end)) field.setSelectionRange(end, end)
    }
    atEnd()
    document.addEventListener('selectionchange', atEnd)
    return () => document.removeEventListener('selectionchange', atEnd)
  }, [typing])
  return (
    <span
      data-field
      className={`flex shrink-0 items-center gap-4 rounded-input-sm border border-field bg-field ${suffix === undefined ? 'px-10' : 'px-8'} w-1/4 field-typing focus-within:bg-surface`}
    >
      {/* Typed on the sheet's keypad: a hardware keyboard and a screen reader still type here; the phone's keyboard never opens (DESIGN §3, SHEET FIELD). */}
      <span className="relative flex min-w-0 flex-1">
        <input
          inputMode="none"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={(event) => {
            setTyping(true)
            keys.focus({ input: event.currentTarget, onChange: (text) => latest.current(text), decimal })
          }}
          onBlur={() => {
            setTyping(false)
            keys.blur()
          }}
          ref={input}
          aria-labelledby={labelledBy}
          placeholder={placeholder}
          className={`min-h-tap w-full min-w-0 text-right outline-none focus-visible:outline-none type-row-figure ${typing ? 'field-under-picture' : 'text-ink caret-ink placeholder-quiet'}`}
        />
        {/* Before the placeholder while nothing is typed, after the digits once they are (Amount caret). */}
        {typing && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-end overflow-hidden type-row-figure">
            {value === '' ? (
              <>
                <Caret line />
                <span className="text-placeholder">{placeholder}</span>
              </>
            ) : (
              <>
                <span className="text-ink">{value}</span>
                <Caret line key={value} />
              </>
            )}
          </span>
        )}
      </span>
      {suffix !== undefined && <span className="type-row-figure text-ink-secondary">{suffix}</span>}
    </span>
  )
}

// A person in a sheet row: initials, then the name taking the room left.
export function PersonCell({ id, lead, name, quiet = false }: { id?: string; lead: ReactNode; name: string; quiet?: boolean }) {
  return (
    <>
      {lead}
      <span id={id} className={`min-w-0 flex-1 truncate type-row-name ${quiet ? 'text-ink-secondary' : 'text-ink'}`}>
        {name}
      </span>
    </>
  )
}

// The running total on --field (06-add-expense-exact-left-to-assign): what is in, against
// what it must come to, and what is left; a check and "Adds up" once it does. `shape`: what the
// children say, figures aside. When the words change they fade in, and the card moves to its new
// height (DESIGN §3 Motion 16); figures alone change at once.
export function RunningTotal({ left, gap, shape = '', children }: { left: readonly Segment[]; gap: readonly Segment[] | null; shape?: string; children?: ReactNode }) {
  const said = gap === null ? 'Adds up' : gap.filter((part) => typeof part === 'string').join('')
  const word = useFresh<HTMLSpanElement>(said)
  const card = useRef<HTMLDivElement>(null)
  useShift(card, `${said}|${shape}`)
  return (
    <div ref={card} data-shift="card" data-shift-height className="flex shrink-0 flex-col gap-8 rounded-tile bg-field px-14 py-12">
      <div className="flex items-center justify-between gap-12 type-secondary text-ink-secondary">
        <span>
          <Sentence parts={left} strong />
        </span>
        {gap === null ? (
          <span ref={word} className="flex items-center gap-4">
            <Check size={14} />
            Adds up
          </span>
        ) : (
          <span ref={word}>
            <Sentence parts={gap} strong />
          </span>
        )}
      </div>
      {children}
    </div>
  )
}

// What is assigned so far, as a bar: --progress-track with the --ink-secondary fill, radius 2
// (DESIGN §3 Sync footer's bar; the frame's --key-pressed track is off-token, §9).
export function Progress({ done }: { done: number }) {
  const percent = Math.max(0, Math.min(100, Math.round(done * 100)))
  return (
    <span aria-hidden="true" className="flex h-4 overflow-hidden rounded-caret bg-progress-track">
      <span className="fill-progress rounded-caret" style={{ width: `${percent}%` }} />
    </span>
  )
}
