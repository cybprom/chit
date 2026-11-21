import type { ReactNode } from 'react'
import type { Signal } from '../obligation.ts'
import { signalFill } from './signal.ts'

// A command is yellow only when handed the screen's Signal, and then its words must be
// the content region's (assertion 04). Unsignalled it is outlined (failure mode 1).
export function CommandButton({ signal, onClick, children }: { signal?: Signal; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`focus-ring h-command min-w-0 px-4 type-button uppercase ${signal ? signalFill(signal) : 'border border-line-strong text-ink'}`}
    >
      {children}
    </button>
  )
}

// The next action first and wider; the rest beside it.
export function CommandBar({ action, rest }: { action?: ReactNode; rest: ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {action && <div className="col-span-2 grid">{action}</div>}
      <div className={`grid ${action ? 'col-span-1' : 'col-span-3'}`}>{rest}</div>
    </div>
  )
}
