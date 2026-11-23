import type { Signal } from '../obligation.ts'
import { Link } from './Link.tsx'
import { PRESS } from './press.ts'
import { Rail } from './Rail.tsx'
import { signalText } from './signal.ts'

type PersonRowProps = {
  name: string
  meta: string
  amount?: string
  signal: Signal | undefined
  // A 0.00 that means nothing (DESIGN §1).
  zero?: boolean
  // The whole row is one link, with the row focus ring (DESIGN §10.37).
  href?: string
}

const ROW = 'flex items-center justify-between gap-3 px-6 py-row'

// Name in Archivo caps, a mono meta line carrying the direction word (assertion 08), and
// the value in Archivo amount (DESIGN §6 ruling 2). Separated by hairlines.
export function PersonRow({ name, meta, amount, signal, zero = false, href }: PersonRowProps) {
  const content = (
    <>
      <div className="flex min-w-0 flex-col gap-2">
        <span className={`truncate type-row-caps uppercase ${signalText(signal, 'text-ink')}`}>{name}</span>
        <span className={`type-meta uppercase ${signalText(signal, 'text-ink-meta')}`}>{meta}</span>
      </div>
      {amount !== undefined && (
        <span className={`shrink-0 type-row-figure ${signal?.colour === 'action' ? signalText(signal, '') : zero ? 'text-ink-disabled' : 'text-ink'}`}>{amount}</span>
      )}
    </>
  )
  return (
    <li className={`relative border-t border-line first:border-t-0 ${href === undefined ? ROW : ''}`}>
      {signal && <Rail signal={signal} />}
      {href === undefined ? (
        content
      ) : (
        <Link href={href} className={`${ROW} focus-ring-in ${PRESS}`}>
          {content}
        </Link>
      )}
    </li>
  )
}
