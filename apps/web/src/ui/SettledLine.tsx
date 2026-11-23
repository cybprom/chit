import type { Face } from '../people.ts'
import { InitialsStack } from './Initials.tsx'

// The people with nothing between you, folded into one quiet line (05-balance-nine-people-*).
export function SettledLine({ faces, more, words }: { faces: readonly Face[]; more: number; words: string }) {
  return (
    <div className="flex items-center gap-10 px-4">
      <InitialsStack faces={faces} more={more} size="inline" />
      <p className="min-w-0 type-secondary text-ink-secondary">{words}</p>
    </div>
  )
}
