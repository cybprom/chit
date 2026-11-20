// One Durable Object per group (ADR-0008). Hibernatable sockets: the platform keeps them
// open while this object is evicted, and the constructor runs again on the next event.
import { DurableObject } from 'cloudflare:workers'
import { AUTH_IS_DEV_STUB } from './auth.ts'
import { GroupRelay } from './relay.ts'
import type { Sql } from './sql.ts'

export type Env = { readonly GROUPS: DurableObjectNamespace<GroupObject> }

export class GroupObject extends DurableObject<Env> {
  #relay: GroupRelay

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    if (AUTH_IS_DEV_STUB) console.warn('GroupObject: auth is a dev stub; any socket may read and write this group')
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
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    this.#guard(() => this.#relay.accept(server))
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    this.#guard(() => this.#relay.message(ws, message))
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    this.#relay.closed(ws)
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.#relay.closed(ws)
  }

  // After a failed write the relay's set is ahead of SQLite. Reset the object: sockets
  // drop, clients reconnect, and a new instance rebuilds from what was stored.
  #guard(fn: () => void): void {
    try {
      fn()
    } catch (error) {
      this.ctx.abort(error instanceof Error ? error.message : 'relay failed')
    }
  }
}
