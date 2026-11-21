import { Plus } from './marks.tsx'

export type HeaderChip = { readonly key: string } & ({ readonly text: string; readonly me: boolean } | { readonly more: number })

// Chips hold initials, so they are mono status (DESIGN §6 ruling 5); chip size §3 SIZES.
function Chip({ chip }: { chip: HeaderChip }) {
  const me = 'me' in chip && chip.me
  return (
    <li
      className={`inline-flex min-h-tap items-center border px-4 type-status ${me ? 'border-ink bg-ink text-on-ink' : 'border-line-strong text-ink-meta'}`}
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
        {/* Wraps rather than truncates: the title is what the screen is about (DESIGN §10.17). */}
        <h1 className="break-words type-title uppercase">{title}</h1>
      </div>
      <ul className="flex shrink-0 gap-1" aria-label="People">
        {chips.map((chip) => (
          <Chip key={chip.key} chip={chip} />
        ))}
      </ul>
    </header>
  )
}
