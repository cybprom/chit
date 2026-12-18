// Money inside a sentence is a figure (DESIGN §6 ruling 1).
// `count`: one of a pair, what it is now and what it was before, the latter struck through
// (DESIGN §3 Motion 2).
export type Segment = string | { readonly figure: string; readonly count?: 'now' | 'before' }

// The same sentence as plain text, for a label.
export const textOf = (parts: readonly Segment[]): string => parts.map((part) => (typeof part === 'string' ? part : part.figure)).join('')

// A words-face line whose digits take the figures face at the line's size and weight
// ("Settle 5 balances", "3 held offline"; assertion 25).
export function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\d[\d,.]*)/).map((part, i) =>
        /^\d/.test(part) ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string
          <span key={i} className="type-figure-plain">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  )
}

// A line through a figure, 1px --ink-secondary (DESIGN §3 Motion 2, 13), inside a `relative`
// box. Drawn rather than a text decoration, so it can be drawn across and back. Hidden from
// screen readers: it says nothing the words do not.
export function StrikeLine() {
  return <span aria-hidden data-strike className="rule-barrier absolute inset-x-0 top-1/2 origin-left" />
}

// A sentence with money in it: the amounts are figures (DESIGN §6 ruling 1). `strong` sets
// them in --ink inside an --ink-secondary line, as the per-head line draws them.
export function Sentence({ parts, strong = false }: { parts: readonly Segment[]; strong?: boolean }) {
  return (
    <>
      {parts.map((part, i) =>
        typeof part === 'string' ? (
          part
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed sentence
          <span key={i} data-count={part.count} className={`type-figure-inline ${strong && part.count !== 'before' ? 'text-ink' : ''} ${part.count ? 'relative inline-block' : ''} ${part.count === 'before' ? 'px-4' : ''}`}>
            {part.figure}
            {part.count === 'before' && <StrikeLine />}
          </span>
        ),
      )}
    </>
  )
}
