import type { Signal } from '../obligation.ts'
import { Rail } from './Rail.tsx'
import { signalText } from './signal.ts'

// Name in Archivo caps, a mono meta line carrying the direction word (assertion 08), and
// the value in Archivo amount (DESIGN §6 ruling 2). Separated by hairlines.
export function PersonRow({ name, meta, amount, signal }: { name: string; meta: string; amount: string; signal: Signal | undefined }) {
  return (
    <li className="relative flex items-center justify-between gap-3 border-t border-line px-6 py-row first:border-t-0">
      {signal && <Rail signal={signal} />}
      <div className="flex min-w-0 flex-col gap-2">
        <span className={`truncate type-row-caps uppercase ${signalText(signal, 'text-ink')}`}>{name}</span>
        <span className={`type-meta uppercase ${signalText(signal, 'text-ink-meta')}`}>{meta}</span>
      </div>
      <span className={`shrink-0 type-amount ${signalText(signal, 'text-ink')}`}>{amount}</span>
    </li>
  )
}
