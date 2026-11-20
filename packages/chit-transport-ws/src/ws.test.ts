import { describe, expect, it } from 'vitest'
import { type WebSocketLike, WebSocketTransport } from './ws.ts'

type Listener = (event: { data?: unknown; reason?: string }) => void

class FakeSocket implements WebSocketLike {
  static last: FakeSocket | undefined
  static refuse = false
  readonly url: string
  readyState = 0
  sent: string[] = []
  closedWith: [number | undefined, string | undefined] | undefined
  readonly #listeners = new Map<string, Listener[]>()

  constructor(url: string) {
    if (FakeSocket.refuse) throw new SyntaxError('bad url')
    this.url = url
    FakeSocket.last = this
  }
  addEventListener(type: string, listener: Listener): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener])
  }
  send(text: string): void {
    if (this.readyState !== 1) throw new Error('InvalidStateError')
    this.sent.push(text)
  }
  close(code?: number, reason?: string): void {
    this.closedWith = [code, reason]
    this.readyState = 2
  }
  emit(type: string, event: { data?: unknown; reason?: string } = {}): void {
    if (type === 'open') this.readyState = 1
    if (type === 'close') this.readyState = 3
    for (const listener of this.#listeners.get(type) ?? []) listener(event)
  }
}

const connect = () => {
  const events: string[] = []
  const transport = new WebSocketTransport({ WebSocket: FakeSocket })
  const link = transport.connect('ws://localhost/g/one', {
    open: () => events.push('open'),
    message: (text) => events.push(`message:${text}`),
    close: (reason) => events.push(`close:${reason}`),
  })
  const socket = FakeSocket.last
  if (socket === undefined) throw new Error('no socket')
  return { events, link, socket }
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('WebSocketTransport', () => {
  it('opens the url and passes text frames both ways', () => {
    const { events, link, socket } = connect()
    expect(socket.url).toBe('ws://localhost/g/one')
    socket.emit('open')
    link.send('{"t":"hello"}')
    socket.emit('message', { data: '{"t":"ready"}' })
    expect(socket.sent).toEqual(['{"t":"hello"}'])
    expect(events).toEqual(['open', 'message:{"t":"ready"}'])
  })

  it("hands the server's close reason to the driver, once", () => {
    const { events, socket } = connect()
    socket.emit('open')
    socket.emit('error')
    socket.emit('close', { reason: 'mismatch' })
    socket.emit('close', { reason: 'again' })
    expect(events).toEqual(['open', 'close:mismatch'])
  })

  it('reports a socket that never opened as closed with no reason', () => {
    const { events, socket } = connect()
    socket.emit('error')
    socket.emit('close', { reason: '' })
    expect(events).toEqual(['close:'])
  })

  it('closes on a binary frame rather than pass it on', () => {
    const { events, socket } = connect()
    socket.emit('open')
    socket.emit('message', { data: new ArrayBuffer(4) })
    expect(socket.closedWith?.[0]).toBe(1003)
    expect(events).toEqual(['open', 'close:malformed'])
  })

  it('says nothing more after the driver closes it', () => {
    const { events, link, socket } = connect()
    socket.emit('open')
    link.close()
    socket.emit('message', { data: 'late' })
    socket.emit('close', { reason: 'bye' })
    expect(socket.closedWith?.[0]).toBe(1000)
    expect(events).toEqual(['open'])
  })

  it('drops a send the socket cannot take instead of throwing into the driver', () => {
    const { link, socket } = connect()
    expect(() => link.send('early')).not.toThrow()
    socket.emit('open')
    socket.emit('close', { reason: '' })
    expect(() => link.send('late')).not.toThrow()
    expect(socket.sent).toEqual([])
  })

  it('reports a url the constructor refuses as a close, later, not as a throw', async () => {
    FakeSocket.refuse = true
    try {
      const events: string[] = []
      const link = new WebSocketTransport({ WebSocket: FakeSocket }).connect('nonsense', {
        open: () => events.push('open'),
        message: () => events.push('message'),
        close: (reason) => events.push(`close:${reason}`),
      })
      expect(events).toEqual([])
      await tick()
      expect(events).toEqual(['close:'])
      expect(() => link.send('x')).not.toThrow()
    } finally {
      FakeSocket.refuse = false
    }
  })
})
