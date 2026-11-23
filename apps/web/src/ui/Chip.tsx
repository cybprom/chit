// A chip a person taps: a name in Archivo (DESIGN §6 ruling 5), at least 44px tall (§3
// SIZES). In, it is filled --ink; left out, it is an inactive chip: a --line-strong
// border, --ink-disabled and struck through (§1). The fill change is the 120ms toggle.
export function ToggleChip({ name, on, onToggle }: { name: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={`min-h-tap max-w-full truncate border px-4 type-row transition-colors duration-(--duration-release) ease-release focus-ring ${on ? 'border-ink bg-selected text-ink' : 'border-line-strong text-ink-disabled line-through'}`}
    >
      {name}
    </button>
  )
}
