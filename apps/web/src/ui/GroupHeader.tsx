import type { Face } from '../people.ts'
import { ChevronRight } from './icons.tsx'
import { InitialsStack } from './Initials.tsx'
import { Link } from './Link.tsx'
import { Words } from './Words.tsx'

// The group's name, up to two lines (DESIGN §3 Long content), and who is in it: the circles
// and the line open People (04-invite-1).
export function GroupHeader({ title, members, people }: { title: string; members: { faces: readonly Face[]; more: number; words: string }; people: string }) {
  return (
    <header className="flex flex-col gap-10">
      <h1 data-title className="line-clamp-2 type-group-name text-ink">{title}</h1>
      <Link href={people} className="focus-ring -my-6 flex min-h-tap items-center gap-10 self-start rounded-pill text-ink-secondary">
        {(members.faces.length > 0 || members.more > 0) && <InitialsStack faces={members.faces} more={members.more} size="header" />}
        <span className="min-w-0 type-secondary">
          <Words text={members.words} />
        </span>
        <ChevronRight size={14} />
      </Link>
    </header>
  )
}
