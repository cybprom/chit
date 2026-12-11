// Who is adding something, per socket, in memory only (ADR-0013): never stored, never
// folded, and gone when the object sleeps, which is right: nobody was sending anything.
import { compareText } from 'chit-ledger'

export class PresenceTable<S> {
  readonly #until = new Map<S, { readonly member: string; readonly until: number }>()

  set(socket: S, member: string, until: number): void {
    this.#until.set(socket, { member, until })
  }

  // True if the socket was listed.
  delete(socket: S): boolean {
    return this.#until.delete(socket)
  }

  // True if anyone lapsed.
  reap(now: number): boolean {
    let reaped = false
    for (const [socket, { until }] of [...this.#until]) {
      if (until > now) continue
      this.#until.delete(socket)
      reaped = true
    }
    return reaped
  }

  // Members adding, once each, in member order; a device is not told of its own member.
  adding(except: string): string[] {
    const members = new Set([...this.#until.values()].map(({ member }) => member))
    members.delete(except)
    return [...members].sort(compareText)
  }

  next(now: number): number | undefined {
    const left = [...this.#until.values()].map(({ until }) => until - now)
    return left.length === 0 ? undefined : Math.max(0, Math.min(...left))
  }
}
