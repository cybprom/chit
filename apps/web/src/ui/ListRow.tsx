// A secondary row: an expense named like a person, and its value, both Archivo list
// (DESIGN §6, decided 2026-11-16).
export function ListRow({ name, by, amount }: { name: string; by: string; amount: string }) {
  return (
    <li className="flex items-baseline justify-between gap-3 type-list text-ink-quiet">
      <span className="truncate">
        {/* Nothing typed for it: the payer alone, no dangling interpunct. */}
        {name === '' ? by : `${name} · ${by}`}
      </span>
      <span className="shrink-0 type-row-figure">{amount}</span>
    </li>
  )
}
