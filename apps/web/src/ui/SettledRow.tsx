import { Link } from './Link.tsx'
import { PRESS } from './press.ts'

// A settled group drops to one line (DESIGN §10.35).
export function SettledRow({ name, href }: { name: string; href: string }) {
  return (
    <li className="border-t border-line first:border-t-0">
      <Link href={href} className={`flex min-h-tap items-center justify-between gap-3 px-6 focus-ring-in ${PRESS}`}>
        <span className="truncate type-list text-ink-quiet">{name}</span>
        <span className="shrink-0 type-meta text-ink-meta">SETTLED</span>
      </Link>
    </li>
  )
}
