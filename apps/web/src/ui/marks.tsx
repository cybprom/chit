// Drawn marks, not typed characters: the fonts may lack the glyphs (DESIGN §10.23).
// Square-ended, coloured by currentColor.

export function StatusSquare() {
  return (
    <svg aria-hidden="true" viewBox="0 0 8 8" className="size-status-square shrink-0">
      <rect width="8" height="8" fill="currentColor" />
    </svg>
  )
}

// Sized in em beside the text it belongs to; stroke near a 400 weight's stem.
export function Plus() {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" width="0.75em" height="0.75em">
      <path d="M6 1v10M1 6h10" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square" fill="none" />
    </svg>
  )
}
