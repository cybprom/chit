// Runs sync sessions for a Replica over a transport: performs the session's effects,
// keeps time through Runtime, reconnects with full-jitter backoff, pings an idle live link
// and carries presence (ADR-0013).
import type { Runtime, TransportAdapter } from './adapters.ts'
import { answerChallenge, parseChallenge } from './auth.ts'
import { seqOf } from './clock.ts'
import type { Metrics } from './metrics.ts'
import { activityFrame, PING, PONG, PresenceBoard, parsePresence } from './presence.ts'
import type { MemberId } from './record.ts'
import { type Replica, type SyncPort, syncPort } from './replica.ts'
import { type CloseReason, FINAL, type Output, type Progress, type Received, Session } from './sync.ts'

// Provisional until measured (ADR-0013).
export const BACKOFF = { base: 500, cap: 30_000 } as const
export const STALL_MS = 15_000
// A live session idle this long sends a ping; one unanswered this long is dead, however
// open the socket looks (ADR-0013).
export const PING_MS = 10_000
export const PONG_MS = 5_000
// While adding, said again this often: three times within the server's TTL.
export const HEARTBEAT_MS = 5_000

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

// `held`: own records the server has not acknowledged (ADR-0009). `reason` only when stopped;
// `progress` only while catching up.
export type SyncStatus = { readonly state: SyncState; readonly held: number; readonly reason?: CloseReason; readonly progress?: Progress }

export type SyncDriverOptions = {
  readonly transport: TransportAdapter
  readonly runtime: Runtime
  readonly url: string
  readonly metrics?: Metrics
  readonly chunk?: number
  readonly stallMs?: number
  readonly backoff?: Backoff
}

// `said`: whether this connection was last told this device is adding.
type Connection = { link?: { send(text: string): void; close(): void }; session?: Session; opened: number; live: boolean; first: boolean; said: boolean }

export class SyncDriver {
  readonly #port: SyncPort
  readonly #options: SyncDriverOptions
  readonly #watchdog: Watchdog
  readonly #pong: Watchdog
  readonly #board = new PresenceBoard()
  #ping: unknown
  #beat: unknown
  #lapse: unknown
  #word: unknown
  #adding = false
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
    this.#pong = new Watchdog(options.runtime, PONG_MS, () => this.#drop('stalled'))
  }

  status(): SyncStatus {
    const held = Math.max(0, seqOf(this.#port.vector(), this.#port.replica) - this.#acked)
    if (this.#stopped !== undefined) return { state: 'stopped', held, reason: this.#stopped }
    const session = this.#connection?.session
    const phase = session?.phase
    const progress = phase === 'catching-up' ? session?.progress() : undefined
    if (progress !== undefined) return { state: 'catching-up', held, progress }
    const state: SyncState = this.#connection === undefined ? 'offline' : phase === 'live' ? 'live' : phase === 'catching-up' ? 'catching-up' : 'connecting'
    return { state, held }
  }

  // The author's clock on the oldest own record the server has not acknowledged: how long
  // something has existed only here (ADR-0014). Display only; never orders anything.
  heldSince(): number | undefined {
    return this.#port.wall(this.#acked + 1)
  }

  // Members another device says are adding something, in member order. Empty unless live.
  presence(): MemberId[] {
    return this.#board.adding(this.#options.runtime.now())
  }

  // Whether this device is adding something; said to the others while the session is live.
  adding(on: boolean): void {
    if (on === this.#adding) return
    this.#adding = on
    // Said when the task ends, so a change undone within it says nothing: a form unmounted
    // and mounted again at once must not flicker on the other phones.
    if (this.#word !== undefined || this.#connection?.live !== true) return
    this.#word = this.#options.runtime.setTimer(0, () => {
      this.#word = undefined
      const connection = this.#connection
      if (connection?.live === true && connection.said !== this.#adding) this.#say(connection)
    })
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

  // A hint from the platform that the network may be back. Retries within the first backoff
  // window instead of waiting out a grown one; while live, pings so a dead link shows within
  // PONG_MS. The state still comes only from the socket (ADR-0013).
  nudge(): void {
    const connection = this.#connection
    if (connection?.live === true) {
      this.#send(connection, PING)
      this.#pong.update(true, false)
      return
    }
    if (connection !== undefined && connection.session !== undefined) return
    if (connection !== undefined) {
      this.#close()
    } else if (this.#retry !== undefined) {
      this.#options.runtime.clearTimer(this.#retry)
      this.#retry = undefined
    }
    this.#attempt = 0
    this.#drop(undefined)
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
    const connection: Connection = { opened: runtime.now(), live: false, first: true, said: false }
    this.#connection = connection
    const current = () => this.#connection === connection
    connection.link = transport.connect(url, {
      open: () => {
        if (!current()) return
        connection.session = new Session('client', this.#port, { replica: this.#port.replica, ...(this.#options.chunk === undefined ? {} : { chunk: this.#options.chunk }) })
        this.#run(connection, connection.session.open(), true)
      },
      message: (text) => {
        if (!current() || connection.session === undefined) return
        this.#options.metrics?.syncBytes?.('in', text.length)
        this.#pong.clear()
        if (text === PONG) return
        const presence = parsePresence(text)
        if (presence !== undefined) return this.#heardPresence(presence.adding)
        // A server that authenticates challenges first; one that does not starts with ready.
        const challenge = connection.first ? parseChallenge(text) : undefined
        connection.first = false
        if (challenge !== undefined) this.#answer(connection, challenge.nonce)
        else this.#run(connection, connection.session.frame(text), true)
      },
      // A server that refuses the protocol or finds a mismatch says so in the close reason.
      close: (reason) => {
        if (current()) this.#drop(FINAL.find((final) => final === reason))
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
      this.#pingLater(connection)
      if (this.#adding) this.#say(connection)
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

  // As the replica's own device; the creator also proves the group is its own (ADR-0018).
  #answer(connection: Connection, nonce: string): void {
    const { signer, member, genesis } = this.#port
    this.#watchdog.update(true, true)
    this.#chain = this.#chain.then(async () => {
      let text: string
      try {
        text = await answerChallenge(signer, nonce, member, genesis)
      } catch {
        if (this.#connection === connection) this.#drop(undefined)
        return
      }
      if (this.#connection !== connection) return
      connection.link?.send(text)
      this.#options.metrics?.syncBytes?.('out', text.length)
    })
  }

  #send(connection: Connection, text: string): void {
    connection.link?.send(text)
    this.#options.metrics?.syncBytes?.('out', text.length)
  }

  #pingLater(connection: Connection): void {
    this.#ping = this.#options.runtime.setTimer(PING_MS, () => {
      this.#ping = undefined
      if (this.#connection !== connection) return
      this.#send(connection, PING)
      this.#pong.update(true, false)
      this.#pingLater(connection)
    })
  }

  // Says whether this device is adding, and while it is, says it again each heartbeat.
  #say(connection: Connection): void {
    this.#clear('beat')
    connection.said = this.#adding
    this.#send(connection, activityFrame(this.#adding))
    if (!this.#adding) return
    this.#beat = this.#options.runtime.setTimer(HEARTBEAT_MS, () => {
      this.#beat = undefined
      if (this.#connection === connection && this.#adding) this.#say(connection)
    })
  }

  #heardPresence(adding: readonly MemberId[]): void {
    const { runtime } = this.#options
    this.#board.heard(adding, runtime.now())
    this.#lapseLater()
    this.#changed()
  }

  // Tells subscribers when someone stops being heard of.
  #lapseLater(): void {
    this.#clear('lapse')
    const next = this.#board.next(this.#options.runtime.now())
    if (next === undefined) return
    this.#lapse = this.#options.runtime.setTimer(next, () => {
      this.#lapse = undefined
      this.#changed()
      this.#lapseLater()
    })
  }

  #clear(timer: 'ping' | 'beat' | 'lapse'): void {
    const handle = timer === 'ping' ? this.#ping : timer === 'beat' ? this.#beat : this.#lapse
    if (handle !== undefined) this.#options.runtime.clearTimer(handle)
    if (timer === 'ping') this.#ping = undefined
    else if (timer === 'beat') this.#beat = undefined
    else this.#lapse = undefined
  }

  #grew(): void {
    const connection = this.#connection
    if (connection?.session !== undefined) this.#run(connection, connection.session.grew())
    else this.#changed()
  }

  // Ends the connection. A fatal reason stops syncing; anything else retries after backoff.
  #drop(reason: CloseReason | undefined): void {
    this.#close()
    if (reason !== undefined && FINAL.includes(reason)) {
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
    this.#pong.clear()
    this.#clear('ping')
    this.#clear('beat')
    this.#clear('lapse')
    this.#board.clear()
    connection?.link?.close()
  }

  #changed(): void {
    const status = this.status()
    const key = `${status.state}:${status.held}:${status.reason ?? ''}:${status.progress?.done ?? ''}/${status.progress?.total ?? ''}:${this.presence().join(',')}`
    if (key === this.#last) return
    this.#last = key
    for (const listener of [...this.#listeners]) listener()
  }
}
