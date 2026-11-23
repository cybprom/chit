// Near-misses that must pass. See issue #123 for why focus-ring is a utility.
/* rounded-lg in a comment is not a class */
const url = 'https://example.com/a#top'
export const A = () => (
  <div className="flex gap-px rounded-list bg-surface px-20 py-4 type-row-name text-ink">
    <button
      type="button"
      className="focus-ring move h-button rounded-pill px-24 type-button transition-colors duration-(--duration-release) ease-release"
    >
      Pay Theo <span className="type-figure-button">18.00</span>
    </button>
    <span className={`text-ink-secondary ${url ? 'text-placeholder' : 'placeholder-quiet'}`}>Theo's string</span>
    <div className="move-wash rule-move-wash border-b rounded-row" />
    <div className="card-attend rounded-card p-18">
      <p className="type-card-title">Maya and Theo both changed it</p>
      <p className="type-secondary text-attend-quiet">Your share would be <span className="type-figure-inline">50.00</span></p>
      <button type="button" className="focus-ring attend-button rounded-pill">Keep Maya's</button>
    </div>
    <span aria-hidden className="initials-3 size-initials-row rounded-pill type-caption">P</span>
    <div className="rounded-t-sheet bg-surface ease-sheet duration-(--duration-sheet-open)" />
    <main className="behind-sheet bg-page" />
    <input className="border border-line bg-field focus:border-ink rounded-field placeholder-quiet" />
    <span className="fill-progress rounded-caret rounded-tl-key bg-selected hover:bg-chip-hover" />
  </div>
)
