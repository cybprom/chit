import type { Face } from '../people.ts'
import { InitialsStack } from './Initials.tsx'
import { Words } from './Words.tsx'

// The group's name, up to two lines (DESIGN §3 Long content), and who is in it. The people
// line is not a link until the People screen exists.
export function GroupHeader({ title, members }: { title: string; members: { faces: readonly Face[]; more: number; words: string } }) {
  return (
    <header className="flex flex-col gap-10">
      <h1 className="line-clamp-2 type-group-name text-ink">{title}</h1>
      <div className="flex items-center gap-10">
        {(members.faces.length > 0 || members.more > 0) && <InitialsStack faces={members.faces} more={members.more} size="header" />}
        <p className="min-w-0 type-secondary text-ink-secondary">
          <Words text={members.words} />
        </p>
      </div>
    </header>
  )
}
