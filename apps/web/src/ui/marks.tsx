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

// The caret: a picker opens from here (DESIGN §10.6). Filled, with square corners.
export function Caret() {
  return (
    <svg aria-hidden="true" viewBox="0 0 10 10" width="0.55em" height="0.55em" className="shrink-0">
      <path d="M0 2.5h10L5 8.5z" fill="currentColor" />
    </svg>
  )
}

// The arrow, pointing back or forward; square-ended like the plus.
export function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" width="0.9em" height="0.9em" className="shrink-0">
      <path
        d={back ? 'M11 6H1.5M5.5 2L1.5 6l4 4' : 'M1 6h9.5M6.5 2l4 4-4 4'}
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="square"
        strokeLinejoin="miter"
        fill="none"
      />
    </svg>
  )
}
