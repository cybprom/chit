import type { ReactNode } from 'react'
import type { Signal } from '../obligation.ts'
import { signalText } from './signal.ts'

// A section rule, a mono label, then its rows. The label takes a signal only as data.
export function Section({ label, signal, children }: { label: string; signal?: Signal | undefined; children: ReactNode }) {
  return (
    <section className="border-t-2 border-line pt-5">
      <h2 className={`px-6 pb-1 type-label ${signalText(signal, 'text-ink-meta')}`}>{label}</h2>
      {children}
    </section>
  )
}
