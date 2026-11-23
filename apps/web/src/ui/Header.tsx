import type { ReactNode } from 'react'
import { Link } from './Link.tsx'
import { Arrow, Plus } from './marks.tsx'

export type HeaderChip = { readonly key: string } & ({ readonly text: string; readonly me: boolean } | { readonly more: number })

// Initials are mono status (DESIGN §6 ruling 5). Status, not a tap target: §10.21.
function Chip({ chip }: { chip: HeaderChip }) {
  const me = 'me' in chip && chip.me
  return (
    <li
      className={`inline-flex h-header-chip items-center border px-2 type-status ${me ? 'border-ink bg-selected text-ink' : 'border-line-strong text-ink-meta'}`}
    >
      {'more' in chip ? (
        <>
          <Plus />
          <span className="type-figure-plain">{chip.more}</span>
        </>
      ) : (
        chip.text
      )}
    </li>
  )
}

export function HeaderChips({ chips }: { chips: readonly HeaderChip[] }) {
  return (
    <ul className="flex shrink-0 gap-1" aria-label="People">
      {chips.map((chip) => (
        <Chip key={chip.key} chip={chip} />
      ))}
    </ul>
  )
}

// A person's own name: Archivo, ink-quiet (DESIGN §10.31).
export function HeaderName({ name }: { name: string }) {
  return <span className="min-w-0 truncate type-list text-ink-quiet">{name}</span>
}

// A header action such as CLOSE: mono meta, a full tap target (DESIGN §10.31).
export function HeaderAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="focus-ring min-h-tap shrink-0 type-meta text-ink-meta uppercase">
      {children}
    </button>
  )
}

// Back to the list, in the label's place (DESIGN §10.43). The 44px target rises into the
// header's top padding and leaves about 12px (§3, inside a row) above the title.
export function HeaderBack({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="focus-ring -mt-3 inline-flex min-h-tap items-center gap-2 self-start type-label text-ink-meta">
      <Arrow back />
      {children}
    </Link>
  )
}

// The wordmark is a title with no label (DESIGN §10.31).
export function Header({ label, title, aside }: { label?: ReactNode; title?: string; aside?: ReactNode }) {
  return (
    <header className={`flex justify-between gap-3 px-6 pt-6 pb-5 ${title === undefined ? 'items-center' : 'items-end'}`}>
      <div className="flex min-w-0 flex-col">
        {typeof label === 'string' ? <span className="type-label text-ink-meta">{label}</span> : label}
        {/* DESIGN §10.17: truncate a name with an ellipsis before anything wraps. */}
        {title !== undefined && <h1 className="truncate type-title uppercase">{title}</h1>}
      </div>
      {aside}
    </header>
  )
}
