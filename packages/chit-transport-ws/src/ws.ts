// TransportAdapter over a WebSocket: text frames and three events (ADR-0010). Reconnecting
// is the driver's job, so this only reports. Browsers and Node 22+ both have WebSocket.
import type { TransportAdapter } from 'chit-ledger'

type Event = { readonly data?: unknown; readonly reason?: string }

export interface WebSocketLike {
  send(text: string): void
  close(code?: number, reason?: string): void
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: Event) => void): void
}

export type WebSocketClass = new (url: string) => WebSocketLike

declare const WebSocket: WebSocketClass | undefined

// 1003: the endpoint received a type of data it cannot accept.
const UNSUPPORTED = 1003

export class WebSocketTransport implements TransportAdapter {
  readonly #WebSocket: WebSocketClass

  constructor(options: { readonly WebSocket?: WebSocketClass } = {}) {
    const found = options.WebSocket ?? (typeof WebSocket === 'undefined' ? undefined : WebSocket)
    if (found === undefined) throw new Error('chit-ledger-ws: no WebSocket in this environment; pass one')
    this.#WebSocket = found
  }

  connect(url: string, on: Parameters<TransportAdapter['connect']>[1]): ReturnType<TransportAdapter['connect']> {
    let done = false
    const finish = (reason: string): void => {
      if (done) return
      done = true
      on.close(reason)
    }
    let socket: WebSocketLike
    try {
      socket = new this.#WebSocket(url)
    } catch {
      // The driver expects events after connect returns, never during it.
      Promise.resolve().then(() => finish(''))
      return { send: () => undefined, close: () => undefined }
    }
    socket.addEventListener('open', () => {
      if (!done) on.open()
    })
    socket.addEventListener('message', ({ data }) => {
      if (done) return
      if (typeof data === 'string') return on.message(data)
      socket.close(UNSUPPORTED, 'malformed')
      finish('malformed')
    })
    socket.addEventListener('close', ({ reason }) => finish(reason ?? ''))
    return {
      send: (text) => {
        try {
          if (!done) socket.send(text)
        } catch {
          // Not open, or already closing: the close event follows and the driver retries.
        }
      },
      close: () => {
        done = true
        socket.close(1000)
      },
    }
  }
}
