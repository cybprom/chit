// The keypad tray (DESIGN §3 Surface): --surface, top radius 28, padding 14 14 28, keys
// --page radius 14, 50 high, 8 apart. Identical in every state, decimal bottom-left, so
// nothing under the thumb changes meaning. Enters on the sheet curve (§3 Motion).
import type { Key } from '../screens/add-expense-model.ts'
import { Delete } from './icons.tsx'

const KEYS: readonly Key[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del']
const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export function Keypad({ onKey, decimal }: { onKey: (key: Key) => void; decimal: boolean }) {
  return (
    <div
      data-keypad
      className="grid shrink-0 grid-cols-3 gap-8 rounded-t-sheet bg-surface px-14 pt-14 pb-28 transition-transform duration-(--duration-sheet-open) ease-sheet starting:translate-y-full"
    >
      {KEYS.map((key) => {
        // A currency with no minor unit has no decimal key; the slot stays, empty.
        if (key === '.' && !decimal) return <span key={key} />
        return (
          <button
            key={key}
            type="button"
            aria-label={key === 'del' ? 'Delete' : key === '.' ? 'Decimal point' : undefined}
            // Keep focus where it is, so the amount stays the field taking input.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onKey(key)}
            className={`focus-ring flex h-key items-center justify-center rounded-key bg-page type-keypad text-ink ${RELEASE} hover:bg-selected active:bg-key-pressed`}
          >
            {key === 'del' ? <Delete size={22} /> : key}
          </button>
        )
      })}
    </div>
  )
}
