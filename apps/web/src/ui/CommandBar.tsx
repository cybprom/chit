import type { ReactNode } from 'react'
import type { ActionSignal } from '../obligation.ts'
import { signalFill } from './signal.ts'

type CommandButtonProps = {
  signal?: ActionSignal | undefined
  onClick?: () => void
  type?: 'button' | 'submit'
  form?: string
  children: ReactNode
}

// A command is yellow only when handed the screen's Signal, and then its words must be
// the content region's (assertion 04). Unsignalled it is outlined (failure mode 1).
export function CommandButton({ signal, onClick, type = 'button', form, children }: CommandButtonProps) {
  return (
    <button
      type={type}
      form={form}
      onClick={onClick}
      className={`focus-ring h-command min-w-0 px-4 type-button uppercase ${signal ? signalFill(signal) : 'border border-line-strong text-ink'}`}
    >
      {children}
    </button>
  )
}

// The next action first and wider; the rest beside it. Either alone takes the full width.
export function CommandBar({ action, rest }: { action?: ReactNode; rest?: ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {action && <div className={`grid ${rest ? 'col-span-2' : 'col-span-3'}`}>{action}</div>}
      {rest && <div className={`grid ${action ? 'col-span-1' : 'col-span-3'}`}>{rest}</div>}
    </div>
  )
}
