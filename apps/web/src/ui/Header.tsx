import { Plus } from './marks.tsx'

export type HeaderChip = { readonly key: string } & ({ readonly text: string; readonly me: boolean } | { readonly more: number })

// Initials are mono status (DESIGN §6 ruling 5). Status, not a tap target: §10.21.
function Chip({ chip }: { chip: HeaderChip }) {
  const me = 'me' in chip && chip.me
  return (
    <li
      className={`inline-flex h-header-chip items-center border px-2 type-status ${me ? 'border-ink bg-ink text-on-ink' : 'border-line-strong text-ink-meta'}`}
    >
      {'more' in chip ? (
        <>
          <Plus />
          {chip.more}
        </>
      ) : (
        chip.text
      )}
    </li>
  )
}

export function Header({ label, title, chips }: { label: string; title: string; chips: readonly HeaderChip[] }) {
  return (
    <header className="flex items-end justify-between gap-3 px-6 pt-6 pb-5">
      <div className="flex min-w-0 flex-col">
        <span className="type-label text-ink-meta">{label}</span>
        {/* DESIGN §10.17: truncate a name with an ellipsis before anything wraps. */}
        <h1 className="truncate type-title uppercase">{title}</h1>
      </div>
      <ul className="flex shrink-0 gap-1" aria-label="People">
        {chips.map((chip) => (
          <Chip key={chip.key} chip={chip} />
        ))}
      </ul>
    </header>
  )
}
