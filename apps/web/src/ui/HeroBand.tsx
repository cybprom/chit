// The one raised band on a screen: a label and the figure it names. Never signal-coloured.
// Above 99,999.99 the total steps down a role, symbol with it (DESIGN §3 Long content).
const STEP_DOWN_FROM = 8

export function HeroBand({ label, glyph, amount }: { label: string; glyph: string; amount: string }) {
  const long = amount.replace(/\D/g, '').length >= STEP_DOWN_FROM
  return (
    <section className="flex flex-col gap-3 bg-field-raised px-6 pt-6 pb-7">
      <h2 className="type-label text-ink-meta">{label}</h2>
      <p className="flex items-baseline gap-2">
        {/* DESIGN §10.20: the glyph smaller and quieter than the figure. */}
        <span className={`${long ? 'type-symbol-move' : 'type-symbol-display'} text-ink-quiet`}>{glyph}</span>
        <span className={long ? 'type-move' : 'type-display'}>{amount}</span>
      </p>
    </section>
  )
}
