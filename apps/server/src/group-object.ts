// One Durable Object per group (ADR-0008). Hibernatable sockets: the platform keeps them
// open while this object is evicted, and the constructor runs again on the next event.
import { DurableObject } from 'cloudflare:workers'
import { PING, PONG } from 'chit-ledger'
import { COALESCE_MS, GroupRelay } from './relay.ts'
import { groupFrom } from './route.ts'
import type { Sql } from './sql.ts'

export type Env = { readonly GROUPS: DurableObjectNamespace<GroupObject> }

export class GroupObject extends DurableObject<Env> {
  #relay: GroupRelay
  #timer: { readonly handle: ReturnType<typeof setTimeout>; readonly at: number } | undefined

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.#relay = this.#start()
    // Answered by the platform without waking the object, so an idle phone can prove its
    // link is alive and the group still sleeps (ADR-0013, ADR-0017).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
    // One line per start or wake from hibernation, for `wrangler tail` (ADR-0017).
    console.log(JSON.stringify({ start: { records: this.#relay.records, sockets: ctx.getWebSockets().length } }))
  }

  #start(): GroupRelay {
    const sql: Sql = {
      exec: (query, ...bindings) => this.ctx.storage.sql.exec(query, ...bindings),
      transaction: (fn) => this.ctx.storage.transactionSync(fn),
    }
    return new GroupRelay(sql, () => this.ctx.getWebSockets(), {
      coalesceMs: COALESCE_MS,
      setTimer: (ms, fn) => setTimeout(() => void this.#guard(fn), ms),
    })
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 })
    const group = groupFrom(request.url)
    if (group === undefined) return new Response('not found', { status: 404 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    await this.#guard(() => this.#relay.accept(server, group))
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.#guard(() => this.#relay.message(ws, message))
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    this.#relay.closed(ws)
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.#relay.closed(ws)
  }

  // After a failed write the relay's set is ahead of SQLite. Reset the object: sockets
  // drop, clients reconnect, and a new instance rebuilds from storage.
  async #guard(fn: () => void | Promise<void>): Promise<void> {
    try {
      await fn()
      this.#sweep()
    } catch (error) {
      this.ctx.abort(error instanceof Error ? error.message : 'relay failed')
    }
  }

  // Closes sockets that never authenticated and sessions that stalled, then waits for the
  // next one due. A timer, not an alarm, so no storage write; every event sweeps too, in
  // case eviction lost it (ADR-0013, ADR-0018).
  #sweep(): void {
    const next = this.#relay.expire()
    if (next === undefined) return
    const at = Date.now() + next
    if (this.#timer !== undefined && this.#timer.at <= at) return
    if (this.#timer !== undefined) clearTimeout(this.#timer.handle)
    const handle = setTimeout(() => {
      this.#timer = undefined
      try {
        this.#sweep()
      } catch (error) {
        this.ctx.abort(error instanceof Error ? error.message : 'relay failed')
      }
    }, next)
    this.#timer = { handle, at }
  }
}
