// The one raised band on a screen: a label and the figure it names. Never signal-coloured.
// A long figure narrows on Archivo's width axis before anything shrinks (DESIGN §10.17).
const NARROW_FROM = 8

export function HeroBand({ label, glyph, amount }: { label: string; glyph: string; amount: string }) {
  return (
    <section className="flex flex-col gap-3 bg-field-raised px-6 pt-6 pb-7">
      <h2 className="type-label text-ink-meta">{label}</h2>
      <p className="flex items-baseline gap-2">
        {/* DESIGN §10.20: the glyph smaller and quieter than the figure. */}
        <span className="type-amount text-ink-quiet">{glyph}</span>
        <span className={`type-hero ${amount.length >= NARROW_FROM ? 'font-stretch-condensed' : ''}`}>{amount}</span>
      </p>
    </section>
  )
}
