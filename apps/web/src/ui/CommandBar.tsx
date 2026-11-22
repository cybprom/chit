import type { ReactNode } from 'react'
import type { ActionSignal } from '../obligation.ts'
import { PRESS } from './press.ts'
import { signalFill } from './signal.ts'

type CommandButtonProps = {
  signal?: ActionSignal | undefined
  // Waiting for input: says what is missing and does nothing (DESIGN §10.9).
  inactive?: boolean
  onClick?: (() => void) | undefined
  type?: 'button' | 'submit'
  form?: string
  children: ReactNode
}

// A command is yellow only when handed the screen's Signal, and then its words must be
// the content region's (assertion 04). Unsignalled it is outlined (failure mode 1).
export function CommandButton({ signal, inactive = false, onClick, type = 'button', form, children }: CommandButtonProps) {
  const look = inactive ? 'border border-line-strong text-ink-disabled' : signal ? signalFill(signal) : `border border-ink text-ink ${PRESS}`
  return (
    <button
      type={type}
      form={form}
      aria-disabled={inactive || undefined}
      onClick={inactive ? undefined : onClick}
      className={`focus-ring h-command min-w-0 px-4 type-button uppercase ${look}`}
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
