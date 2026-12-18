// The keypad's caret, 3 wide, radius 2, blinking while the keypad types (DESIGN §3, Amount
// caret); no spacing token for either (DESIGN §10.28). The amount's is 52 high; a field's is
// its line.
export function Caret({ line = false }: { line?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      data-caret
      viewBox="0 0 3 52"
      width="3"
      height={line ? undefined : 52}
      preserveAspectRatio="none"
      className={`caret-blink shrink-0 fill-current text-ink ${line ? 'h-lh' : ''}`}
    >
      <rect width="3" height="52" rx="2" />
    </svg>
  )
}
