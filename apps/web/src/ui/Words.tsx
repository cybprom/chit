// Money inside a sentence is a figure (DESIGN §6 ruling 1).
export type Segment = string | { readonly figure: string }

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
          <span key={i} className={`type-figure-inline ${strong ? 'text-ink' : ''}`}>
            {part.figure}
          </span>
        ),
      )}
    </>
  )
}
