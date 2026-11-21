// Runs sync sessions for a Replica over a transport: performs the session's effects,
// keeps time through Runtime, reconnects with full-jitter backoff (ADR-0013).
import type { Runtime, Signer, TransportAdapter } from './adapters.ts'
import { answerChallenge, deviceIdOf, parseChallenge } from './auth.ts'
import { seqOf } from './clock.ts'
import type { Metrics } from './metrics.ts'
import { type Replica, type SyncPort, syncPort } from './replica.ts'
import { type CloseReason, type Output, type Received, Session } from './sync.ts'

// Provisional until measured (ADR-0013).
export const BACKOFF = { base: 500, cap: 30_000 } as const
export const STALL_MS = 15_000

export type Backoff = { readonly base: number; readonly cap: number }

// Full jitter: anywhere between zero and the exponential cap. `random` is in [0, 1).
export const backoffDelay = (attempt: number, random: number, { base, cap }: Backoff): number =>
  Math.floor(random * Math.min(cap, base * 2 ** Math.min(attempt, 30)))

export const random01 = (runtime: Runtime): number => {
  const [a = 0, b = 0, c = 0, d = 0] = runtime.randomBytes(4)
  return (((a << 24) | (b << 16) | (c << 8) | d) >>> 0) / 2 ** 32
}

// Fires when a side owed a frame hears nothing for `ms`. Any frame restarts the wait.
export class Watchdog {
  readonly #runtime: Runtime
  readonly #ms: number
  readonly #fire: () => void
  #timer: unknown

  constructor(runtime: Runtime, ms: number, fire: () => void) {
    this.#runtime = runtime
    this.#ms = ms
    this.#fire = fire
  }

  update(awaiting: boolean, heard: boolean): void {
    if (!awaiting || heard) this.clear()
    if (awaiting && this.#timer === undefined) {
      this.#timer = this.#runtime.setTimer(this.#ms, () => {
        this.#timer = undefined
        this.#fire()
      })
    }
  }

  clear(): void {
    if (this.#timer !== undefined) this.#runtime.clearTimer(this.#timer)
    this.#timer = undefined
  }
}

export type SyncState = 'offline' | 'connecting' | 'catching-up' | 'live' | 'stopped'

// `held`: own records the server has not acknowledged (ADR-0009). `reason` only when stopped.
export type SyncStatus = { readonly state: SyncState; readonly held: number; readonly reason?: CloseReason }

export type SyncDriverOptions = {
  readonly transport: TransportAdapter
  readonly runtime: Runtime
  readonly url: string
  // Answers the server's challenge (ADR-0018). Its key's device id must be the replica's.
  readonly signer?: Signer
  readonly metrics?: Metrics
  readonly chunk?: number
  readonly stallMs?: number
  readonly backoff?: Backoff
}

type Connection = { link?: { send(text: string): void; close(): void }; session?: Session; opened: number; live: boolean; first: boolean }

const FATAL: readonly CloseReason[] = ['protocol', 'mismatch', 'unauthorized']

export class SyncDriver {
  readonly #port: SyncPort
  readonly #options: SyncDriverOptions
  readonly #watchdog: Watchdog
  readonly #listeners = new Set<() => void>()
  #running = false
  #connection: Connection | undefined
  #retry: unknown
  #attempt = 0
  #acked = 0
  #stopped: CloseReason | undefined
  #unsubscribe: (() => void) | undefined
  #chain: Promise<void> = Promise.resolve()
  #last = ''

  constructor(replica: Replica, options: SyncDriverOptions) {
    this.#port = syncPort(replica)
    this.#acked = this.#port.acked
    this.#options = options
    this.#watchdog = new Watchdog(options.runtime, options.stallMs ?? STALL_MS, () => this.#drop('stalled'))
  }

  status(): SyncStatus {
    const held = Math.max(0, seqOf(this.#port.vector(), this.#port.replica) - this.#acked)
    if (this.#stopped !== undefined) return { state: 'stopped', held, reason: this.#stopped }
    const phase = this.#connection?.session?.phase
    const state: SyncState =
      this.#connection === undefined ? 'offline' : phase === 'live' ? 'live' : phase === 'catching-up' ? 'catching-up' : 'connecting'
    return { state, held }
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  start(): void {
    if (this.#running) return
    this.#running = true
    this.#stopped = undefined
    this.#attempt = 0
    this.#unsubscribe = this.#port.subscribe(() => this.#grew())
    this.#connect()
  }

  stop(): void {
    this.#running = false
    this.#unsubscribe?.()
    this.#unsubscribe = undefined
    if (this.#retry !== undefined) this.#options.runtime.clearTimer(this.#retry)
    this.#retry = undefined
    this.#close()
    this.#changed()
  }

  // Resolves once every received chunk handed to the Replica has been stored. For tests.
  async idle(): Promise<void> {
    for (;;) {
      const chain = this.#chain
      await chain
      if (chain === this.#chain) return
    }
  }

  #connect(): void {
    this.#retry = undefined
    if (!this.#running) return
    const { transport, url, runtime } = this.#options
    const connection: Connection = { opened: runtime.now(), live: false, first: true }
    this.#connection = connection
    const current = () => this.#connection === connection
    connection.link = transport.connect(url, {
      open: () => {
        if (!current()) return
        connection.session = new Session('client', this.#port, this.#options.chunk === undefined ? {} : { chunk: this.#options.chunk })
        this.#run(connection, connection.session.open(), true)
      },
      message: (text) => {
        if (!current() || connection.session === undefined) return
        this.#options.metrics?.syncBytes?.('in', text.length)
        // A server that authenticates challenges first; one that does not starts with ready.
        const challenge = connection.first ? parseChallenge(text) : undefined
        connection.first = false
        if (challenge !== undefined) this.#answer(connection, challenge.nonce)
        else this.#run(connection, connection.session.frame(text), true)
      },
      // A server that refuses the protocol or finds a mismatch says so in the close reason.
      close: (reason) => {
        if (current()) this.#drop(FATAL.find((fatal) => fatal === reason))
      },
    })
    this.#changed()
  }

  #run(connection: Connection, out: readonly Output[], heard = false): void {
    const { session } = connection
    if (session === undefined || this.#connection !== connection) return
    for (const o of out) {
      if (o.kind === 'send') {
        connection.link?.send(o.text)
        this.#options.metrics?.syncBytes?.('out', o.text.length)
        if (o.records > 0) this.#options.metrics?.syncRecords?.('out', o.records)
      } else if (o.kind === 'receive') {
        this.#options.metrics?.syncRecords?.('in', o.records.length)
        this.#store(connection, o.records)
      } else {
        this.#drop(o.reason)
        return
      }
    }
    const acked = seqOf(session.peer(), this.#port.replica)
    if (acked > this.#acked) {
      this.#acked = acked
      // A lost write only makes held overcount after a reload, until the next ready.
      this.#chain = this.#chain.then(() => this.#port.saveAcked(acked)).catch(() => undefined)
    }
    if (!connection.live && session.phase === 'live') {
      connection.live = true
      this.#attempt = 0
      this.#options.metrics?.sessionMs?.('catch-up', this.#options.runtime.now() - connection.opened)
    }
    this.#watchdog.update(session.awaiting(), heard)
    this.#changed()
  }

  // In order, one at a time: each chunk's ack must follow the chunks before it.
  #store(connection: Connection, records: Parameters<SyncPort['receive']>[0]): void {
    this.#chain = this.#chain.then(async () => {
      let result: Received
      try {
        result = await this.#port.receive(records)
      } catch {
        // Storage failed. Nothing was taken; a later session offers it again.
        if (this.#connection === connection) this.#drop(undefined)
        return
      }
      const { session } = connection
      if (session !== undefined) this.#run(connection, session.received(result))
    })
  }

  #answer(connection: Connection, nonce: string): void {
    const { signer } = this.#options
    if (signer === undefined) {
      this.#drop('unauthorized')
      return
    }
    this.#watchdog.update(true, true)
    this.#chain = this.#chain.then(async () => {
      let text: string
      try {
        // The server would refuse every record this replica wrote.
        if (deviceIdOf(await signer.publicKey()) !== this.#port.replica) {
          if (this.#connection === connection) this.#drop('unauthorized')
          return
        }
        text = await answerChallenge(signer, nonce, this.#port.member)
      } catch {
        if (this.#connection === connection) this.#drop(undefined)
        return
      }
      if (this.#connection !== connection) return
      connection.link?.send(text)
      this.#options.metrics?.syncBytes?.('out', text.length)
    })
  }

  #grew(): void {
    const connection = this.#connection
    if (connection?.session !== undefined) this.#run(connection, connection.session.grew())
    else this.#changed()
  }

  // Ends the connection. A fatal reason stops syncing; anything else retries after backoff.
  #drop(reason: CloseReason | undefined): void {
    this.#close()
    if (reason !== undefined && FATAL.includes(reason)) {
      this.#stopped = reason
      this.#running = false
      this.#unsubscribe?.()
      this.#unsubscribe = undefined
    } else if (this.#running && this.#retry === undefined) {
      const delay = backoffDelay(this.#attempt, random01(this.#options.runtime), this.#options.backoff ?? BACKOFF)
      this.#attempt += 1
      this.#retry = this.#options.runtime.setTimer(delay, () => this.#connect())
    }
    this.#changed()
  }

  #close(): void {
    const connection = this.#connection
    this.#connection = undefined
    this.#watchdog.clear()
    connection?.link?.close()
  }

  #changed(): void {
    const status = this.status()
    const key = `${status.state}:${status.held}:${status.reason ?? ''}`
    if (key === this.#last) return
    this.#last = key
    for (const listener of [...this.#listeners]) listener()
  }
}
