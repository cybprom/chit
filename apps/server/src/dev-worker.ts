// Development only: the real Worker, with every frame the server sends held back by
// DEV_REPLY_DELAY_MS, so a client's "Catching up" can be seen by eye. Only wrangler.dev.jsonc
// names this file; scripts/check-dev-only.ts fails if the production bundle or config does.
import { type Env, GroupObject as RealGroupObject } from './group-object.ts'
import worker from './worker.ts'

type DevEnv = Env & { readonly DEV_REPLY_DELAY_MS?: string }

let patched = false

// Sends and closes keep their order: each waits the same delay, and timers run in order.
function delayReplies(ms: number): void {
  if (patched || !(ms > 0)) return
  patched = true
  const { send, close } = WebSocket.prototype
  WebSocket.prototype.send = function (this: WebSocket, message) {
    setTimeout(() => send.call(this, message), ms)
  }
  WebSocket.prototype.close = function (this: WebSocket, code?: number, reason?: string) {
    setTimeout(() => close.call(this, code, reason), ms)
  }
}

export class GroupObject extends RealGroupObject {
  constructor(ctx: DurableObjectState, env: DevEnv) {
    super(ctx, env)
    delayReplies(Number(env.DEV_REPLY_DELAY_MS ?? 0))
  }
}

export default worker
