// The tick beside a person in a sheet: a circle where everyone starts included (who shared),
// a checkbox where people opt in (who paid), DESIGN §10.9. 22 across, radius --radius-toggle
// or --radius-check; ticked, --selected with an --ink edge and a check; unticked, a
// --placeholder edge (DESIGN §1). Drawn, not bordered: --placeholder has no border utility.
import { Check } from './icons.tsx'

export function Tick({ on, shape }: { on: boolean; shape: 'circle' | 'check' }) {
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center ${on ? 'text-ink' : 'text-placeholder'}`}>
      <svg aria-hidden="true" viewBox="0 0 22 22" width="22" height="22" className={`col-start-1 row-start-1 ${on ? 'fill-selected' : 'fill-none'}`}>
        {shape === 'circle' ? (
          <circle cx="11" cy="11" r="10.25" stroke="currentColor" strokeWidth="1.5" />
        ) : (
          <rect x="0.75" y="0.75" width="20.5" height="20.5" rx="6" stroke="currentColor" strokeWidth="1.5" />
        )}
      </svg>
      {on && (
        <span className="col-start-1 row-start-1">
          <Check size={13} />
        </span>
      )}
    </span>
  )
}
