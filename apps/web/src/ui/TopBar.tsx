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
