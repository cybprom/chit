// Identical in every split mode, decimal bottom-left, so nothing under the thumb changes
// meaning (screen 01). 1px gaps with --field-raised showing through (DESIGN §3 SURFACE).
// Enters on the y-axis at --duration-sheet (§3 MOTION).
import type { Key } from '../screens/add-expense-model.ts'
import { PRESS } from './press.ts'

const KEYS: readonly Key[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del']

export function Keypad({ onKey, decimal }: { onKey: (key: Key) => void; decimal: boolean }) {
  return (
    <div data-keypad className="grid grid-cols-3 gap-px bg-field-raised pt-px transition-transform duration-(--duration-sheet-open) ease-sheet starting:translate-y-full">
      {KEYS.map((key) => {
        // A currency with no minor unit has no decimal key; the slot stays, empty.
        if (key === '.' && !decimal) return <span key={key} className="bg-field" />
        return (
          <button
            key={key}
            type="button"
            aria-label={key === 'del' ? 'Delete' : key === '.' ? 'Decimal point' : undefined}
            // Keep focus where it is, so the amount stays the field taking input.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onKey(key)}
            className={`h-command bg-field focus-ring-in ${key === 'del' ? 'type-button text-ink-quiet' : 'type-amount-sm text-ink'} ${PRESS}`}
          >
            {key === 'del' ? 'DEL' : key}
          </button>
        )
      })}
    </div>
  )
}
