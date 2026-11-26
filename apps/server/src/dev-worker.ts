// Development only: the real Worker, with every frame the server sends held back by
// DEV_REPLY_DELAY_MS, so a client's "Catching up" can be seen by eye. Only wrangler.dev.jsonc
// names this file; scripts/check-dev-only.ts fails if the production bundle or config does.
import { type Env, GroupObject as RealGroupObject } from './group-object.ts'
import worker from './worker.ts'

type DevEnv = Env & { readonly DEV_REPLY_DELAY_MS?: string }

let patched = false

// Each frame leaves `ms` after the one before it, not `ms` after it was sent: a uniform
// delay lets the hello's ack and the records' ack land together, hiding "Catching up".
function delayReplies(ms: number): void {
  if (patched || !(ms > 0)) return
  patched = true
  const { send, close } = WebSocket.prototype
  let next = 0
  const later = (fn: () => void) => {
    next = Math.max(Date.now(), next) + ms
    setTimeout(fn, next - Date.now())
  }
  WebSocket.prototype.send = function (this: WebSocket, message) {
    later(() => send.call(this, message))
  }
  WebSocket.prototype.close = function (this: WebSocket, code?: number, reason?: string) {
    later(() => close.call(this, code, reason))
  }
}

export class GroupObject extends RealGroupObject {
  constructor(ctx: DurableObjectState, env: DevEnv) {
    super(ctx, env)
    delayReplies(Number(env.DEV_REPLY_DELAY_MS ?? 0))
  }
}

export default worker
