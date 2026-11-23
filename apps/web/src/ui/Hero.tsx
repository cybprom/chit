// Above 99,999.99 the total steps down from Display to Move, the symbol with it (DESIGN §3
// Long content). Never signal-coloured.
const STEP_DOWN_FROM_DIGITS = 8

export function Hero({ hero }: { hero: { label: string; glyph: string; amount: string; note: string | null } }) {
  const long = hero.amount.replace(/\D/g, '').length >= STEP_DOWN_FROM_DIGITS
  return (
    <section className="flex flex-col">
      <h2 className="type-body text-ink-secondary">{hero.label}</h2>
      <p className="flex items-center gap-4">
        <span className={`${long ? 'type-symbol-move' : 'type-symbol-display'} text-ink-secondary`}>{hero.glyph}</span>
        <span className={`${long ? 'type-move' : 'type-display'} text-ink`}>{hero.amount}</span>
      </p>
      {hero.note !== null && <p className="type-body text-ink-secondary">{hero.note}</p>}
    </section>
  )
}
