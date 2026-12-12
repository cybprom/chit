// The driver's status as a stable snapshot for useSyncExternalStore (ADR-0015), plus
// when records last moved while live, for state 04's age (DESIGN §10.25), and who another
// phone says is adding something (ADR-0013).
import type { MemberId, Replica, Runtime, SyncDriver, SyncStatus } from 'chit-ledger'

// `heldSince`: the oldest own record not yet acknowledged, by this phone's clock (state 06).
export type SyncSnapshot = { readonly status: SyncStatus; readonly movedAt: number | undefined; readonly adding: readonly MemberId[]; readonly heldSince: number | undefined }

export class SyncStore {
  readonly #driver: SyncDriver
  readonly #runtime: Runtime
  readonly #listeners = new Set<() => void>()
  #snapshot: SyncSnapshot

  constructor(replica: Replica, driver: SyncDriver, runtime: Runtime) {
    this.#driver = driver
    this.#runtime = runtime
    this.#snapshot = { status: driver.status(), movedAt: undefined, adding: driver.presence(), heldSince: driver.heldSince() }
    driver.subscribe(() => this.#update(false))
    // A view change while live is records arriving, or this device's own write about to go.
    replica.subscribe(() => this.#update(true))
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): SyncSnapshot => this.#snapshot

  #update(grew: boolean): void {
    const status = this.#driver.status()
    const before = this.#snapshot
    const live = status.state === 'live'
    const moved = live && (grew || before.status.state !== 'live' || status.held < before.status.held)
    const movedAt = moved ? this.#runtime.now() : before.movedAt
    const adding = this.#driver.presence()
    const heldSince = this.#driver.heldSince()
    const same = adding.join() === before.adding.join() && status.state === before.status.state && status.held === before.status.held && status.progress?.done === before.status.progress?.done && status.progress?.total === before.status.progress?.total
    if (same && movedAt === before.movedAt && heldSince === before.heldSince) return
    this.#snapshot = { status, movedAt, adding, heldSince }
    for (const listener of [...this.#listeners]) listener()
  }
}
