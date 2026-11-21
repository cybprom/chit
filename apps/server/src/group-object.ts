// One Durable Object per group (ADR-0008). Hibernatable sockets: the platform keeps them
// open while this object is evicted, and the constructor runs again on the next event.
import { DurableObject } from 'cloudflare:workers'
import { GroupRelay } from './relay.ts'
import { groupFrom } from './route.ts'
import type { Sql } from './sql.ts'

export type Env = { readonly GROUPS: DurableObjectNamespace<GroupObject> }

export class GroupObject extends DurableObject<Env> {
  #relay: GroupRelay
  #timer: ReturnType<typeof setTimeout> | undefined

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.#relay = this.#start()
  }

  #start(): GroupRelay {
    const sql: Sql = {
      exec: (query, ...bindings) => this.ctx.storage.sql.exec(query, ...bindings),
      transaction: (fn) => this.ctx.storage.transactionSync(fn),
    }
    return new GroupRelay(sql, () => this.ctx.getWebSockets())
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

  // Closes sockets that never authenticated, then waits for the next one due. A timer, not
  // an alarm, so no storage write; every event sweeps too, in case eviction lost it (ADR-0018).
  #sweep(): void {
    const next = this.#relay.expire()
    if (next === undefined || this.#timer !== undefined) return
    this.#timer = setTimeout(() => {
      this.#timer = undefined
      try {
        this.#sweep()
      } catch (error) {
        this.ctx.abort(error instanceof Error ? error.message : 'relay failed')
      }
    }, next)
  }
}
