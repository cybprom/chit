// The only place a Signal becomes a class. Components render the signal they are given;
// none chooses one (DESIGN §10.1, failure mode 1). Clay has no fill (DESIGN §4).
import type { ActionSignal, Signal } from '../obligation.ts'

const TEXT = { action: 'text-action', attend: 'text-attend-text' } as const
const RAIL = { action: 'border-l-action', attend: 'rail-attend' } as const
// The money move: terracotta with its own pressed and hover fills (DESIGN §3 States).
const FILL = { action: 'move' } as const
// The content region of the same move (DESIGN §4, assertion 02).
const WASH = { action: 'move-wash' } as const

export const signalText = (signal: Signal | undefined, otherwise: string): string => (signal ? TEXT[signal.colour] : otherwise)
export const signalRail = (signal: Signal): string => RAIL[signal.colour]
export const signalFill = (signal: ActionSignal): string => FILL[signal.colour]
export const signalWash = (signal: ActionSignal): string => WASH[signal.colour]
