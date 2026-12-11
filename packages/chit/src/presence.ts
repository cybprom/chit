// Ephemeral frames beside the sync session (ADR-0009 item 6, ADR-0013): a ping that proves
// an idle link is alive, and who is adding something. Never stored, never folded.
import { compareText } from './clock.ts'
import { hasExactly, isName, isObject } from './record.ts'
import type { MemberId } from './record.ts'

// Byte-exact: the server's platform answers it without waking the group (ADR-0013).
export const PING = '{"t":"ping"}'
export const PONG = '{"t":"pong"}'

// Client to server: whether this device is adding something now.
export type Activity = { readonly adding: boolean }
// Server to client: the members adding something now, the receiver's own excluded.
export type Presence = { readonly adding: readonly MemberId[] }

export const PRESENCE_TTL_MS = 15_000

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export const activityFrame = (adding: boolean): string => JSON.stringify({ t: 'activity', adding })

export function parseActivity(text: string): Activity | undefined {
  const x = parse(text)
  return isObject(x) && x.t === 'activity' && hasExactly(x, ['t', 'adding']) && typeof x.adding === 'boolean' ? { adding: x.adding } : undefined
}

export const presenceFrame = (adding: readonly MemberId[]): string => JSON.stringify({ t: 'presence', adding: [...adding].sort(compareText) })

export function parsePresence(text: string): Presence | undefined {
  const x = parse(text)
  if (!isObject(x) || x.t !== 'presence' || !hasExactly(x, ['t', 'adding']) || !Array.isArray(x.adding)) return undefined
  const adding: unknown[] = x.adding
  return adding.every(isName) ? { adding: [...adding].sort(compareText) } : undefined
}

// What a phone was last told, each member kept one TTL from when it was heard: the server
// reaps too, but a sleeping server cannot say so (ADR-0013).
export class PresenceBoard {
  #until = new Map<MemberId, number>()

  heard(adding: readonly MemberId[], now: number): void {
    this.#until = new Map(adding.map((member) => [member, now + PRESENCE_TTL_MS]))
  }

  clear(): void {
    this.#until.clear()
  }

  adding(now: number): MemberId[] {
    return [...this.#until].filter(([, until]) => until > now).map(([member]) => member).sort(compareText)
  }

  // How long until the next member lapses.
  next(now: number): number | undefined {
    const left = [...this.#until.values()].filter((until) => until > now).map((until) => until - now)
    return left.length === 0 ? undefined : Math.min(...left)
  }
}
