import type { Face, PersonColour } from '../people.ts'

// Literal class names, so Tailwind generates them. The only exposure of a person colour
// (assertion 23).
const FILL: Record<PersonColour, string> = {
  1: 'initials-1',
  2: 'initials-2',
  3: 'initials-3',
  4: 'initials-4',
  5: 'initials-5',
  6: 'initials-6',
  7: 'initials-7',
  8: 'initials-8',
  9: 'initials-9',
}

// DESIGN §3 Spacing: row 32, dense 28, header 30, inline 24, value 22, footer 18.
const SIZE = {
  row: 'size-initials-row',
  dense: 'size-initials-dense',
  header: 'size-initials-header',
  inline: 'size-initials-inline',
  value: 'size-initials-value',
  footer: 'size-initials-footer',
} as const
export type InitialsSize = keyof typeof SIZE

// Decorative: the name or the words beside it say who (assertion 20). `empty`, on the split
// sheet only: their colour is a layer that drains out when they are left out, and fills back in
// from below (DESIGN §3 Motion 7).
export function Initials({ face, size, empty }: { face: Face; size: InitialsSize; empty?: boolean }) {
  if (empty !== undefined) {
    return (
      <span aria-hidden="true" data-initials className={`grid ${SIZE[size]} shrink-0 place-items-center overflow-hidden rounded-pill circle-empty type-initials`}>
        <span data-empty={empty || undefined} className={`col-start-1 row-start-1 size-full circle-fill ${FILL[face.colour]}`} />
        <span className="col-start-1 row-start-1">{face.initial}</span>
      </span>
    )
  }
  return (
    <span aria-hidden="true" data-initials className={`flex ${SIZE[size]} shrink-0 items-center justify-center rounded-pill ${FILL[face.colour]} type-initials`}>
      {face.initial}
    </span>
  )
}

const RING = { page: 'border-page', surface: 'border-surface', wash: 'edge-wash' } as const

// Overlapping by 8, each ringed in the surface it sits on; four at most, then +N
// (DESIGN §3 Spacing). +N is a figure (DESIGN §6 ruling 5).
export function InitialsStack({ faces, more, size, on = 'page' }: { faces: readonly Face[]; more: number; size: 'header' | 'inline'; on?: keyof typeof RING }) {
  const circle = `flex ${SIZE[size]} shrink-0 items-center justify-center rounded-pill border-2 ${RING[on]} type-initials`
  return (
    <span aria-hidden="true" className="flex shrink-0">
      {faces.map((face, i) => (
        <span key={face.key} data-initials className={`${circle} ${FILL[face.colour]} ${i > 0 ? '-ml-8' : ''}`}>
          {face.initial}
        </span>
      ))}
      {more > 0 && (
        <span className={`${circle} bg-surface text-ink-secondary ${faces.length > 0 ? '-ml-8' : ''}`}>
          <span className="type-figure-plain">+{more}</span>
        </span>
      )}
    </span>
  )
}
