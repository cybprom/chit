import { ChevronLeft } from './icons.tsx'
import { Link } from './Link.tsx'

// "‹ Groups": back to the list, a full 44px target (assertion 20).
export function TopBar({ href, label }: { href: string; label: string }) {
  return (
    <nav>
      <Link href={href} className="focus-ring inline-flex min-h-tap items-center gap-6 type-body text-ink-secondary">
        <ChevronLeft size={20} />
        {label}
      </Link>
    </nav>
  )
}

// A form's top bar (03-create-group-*): Cancel on the left, the title centred. The frame's
// second "Cancel" is an invisible spacer and is not built (DESIGN §9); the empty third
// column keeps the title centred. The frame's 16/600 title is the card title role.
export function CancelBar({ title, onCancel }: { title: string; onCancel: () => void }) {
  return (
    <header className="grid grid-cols-3 items-center">
      <button type="button" onClick={onCancel} className="focus-ring min-h-tap min-w-tap justify-self-start text-left type-body text-ink-secondary">
        Cancel
      </button>
      <h1 className="justify-self-center whitespace-nowrap type-card-title text-ink">{title}</h1>
    </header>
  )
}
