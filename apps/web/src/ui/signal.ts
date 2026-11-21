// The only place a Signal becomes a class. Components render the signal they are given;
// none chooses one (DESIGN §10.1, failure mode 1). Clay has no fill (DESIGN §4).
import type { ActionSignal, Signal } from '../obligation.ts'

const TEXT = { action: 'text-action', attend: 'text-attend-text' } as const
const RAIL = { action: 'border-l-action', attend: 'rail-attend' } as const
// Pressed, the yellow command turns --ink (DESIGN §10.9). Never animated: --action is instant.
const FILL = { action: 'bg-action text-on-action focus-on-action active:bg-ink active:text-on-ink' } as const

export const signalText = (signal: Signal | undefined, otherwise: string): string => (signal ? TEXT[signal.colour] : otherwise)
export const signalRail = (signal: Signal): string => RAIL[signal.colour]
export const signalFill = (signal: ActionSignal): string => FILL[signal.colour]
