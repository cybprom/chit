import { type Frame, type Output, PROTOCOL, type Record, RecordSet, type Received, Session, seqOf } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { nodeSql } from './node-sql.ts'
import { ATTACHMENT_BUDGET, CLOSE_CODE, GroupRelay, trimVector } from './relay.ts'
import type { Socket, Sql } from './sql.ts'

const write = (set: RecordSet, replica: string, body: Record['body'] = { type: 'test.note' }): Record => {
  const record: Record = { dot: { replica, seq: seqOf(set.vector(), replica) + 1 }, deps: set.vector(), author: `m-${replica}`, wall: 0, body }
  expect(set.ingest(record)).toBe('added')
  return record
}

const apply = (set: RecordSet, records: readonly Record[]): Received => {
  const results = set.preview(records)
  if (results.includes('mismatch')) return 'mismatch'
  records.forEach((record, i) => {
    if (results[i] === 'added') set.ingest(record)
  })
  return results.some((r) => r === 'gap' || r === 'missing-deps') ? 'declined' : 'ok'
}

// Frames wait in one queue, so neither side is re-entered while it is still sending.
class Server {
  readonly sql: Sql
  readonly sockets = new Set<FakeSocket>()
  readonly queue: (() => void)[] = []
  relay: GroupRelay

  constructor(sql: Sql = nodeSql()) {
    this.sql = sql
    this.relay = this.#start()
  }

  #start(): GroupRelay {
    return new GroupRelay(this.sql, () => [...this.sockets].filter((s) => s.closed === undefined), { chunk: 3 })
  }

  // The object sleeps with its sockets open, and wakes as a new instance.
  hibernate(): void {
    this.relay = this.#start()
  }

  // The object is torn down: sockets gone, storage kept.
  restart(): void {
    for (const socket of this.sockets) socket.closed ??= { code: 1006, reason: '' }
    this.sockets.clear()
    this.relay = this.#start()
  }

  flush(): void {
    for (let next = this.queue.shift(); next !== undefined; next = this.queue.shift()) next()
  }

  rows(): { replica: string; seq: number; lamport: number }[] {
    return [...this.sql.exec('SELECT replica, seq, lamport FROM records ORDER BY id')].map((r) => ({
      replica: String(r.replica),
      seq: Number(r.seq),
      lamport: Number(r.lamport),
    }))
  }
}

class FakeSocket implements Socket {
  readonly sent: string[] = []
  closed: { code: number; reason: string } | undefined
  #attachment: string | undefined
  onSend: (text: string) => void = () => undefined
  onClose: (reason: string) => void = () => undefined

  send(text: string): void {
    if (this.closed !== undefined) throw new Error('send on a closed socket')
    this.sent.push(text)
    this.onSend(text)
  }
  close(code: number, reason: string): void {
    this.closed = { code, reason }
    this.onClose(reason)
  }
  serializeAttachment(value: unknown): void {
    this.#attachment = JSON.stringify(value)
  }
  deserializeAttachment(): unknown {
    return this.#attachment === undefined ? null : JSON.parse(this.#attachment)
  }
  attachmentBytes(): number {
    return new TextEncoder().encode(this.#attachment ?? '').length
  }
}

// A device running the core's client session over a fake socket.
class Client {
  readonly set = new RecordSet()
  readonly session: Session
  readonly socket = new FakeSocket()
  readonly received: Record[] = []
  readonly closes: string[] = []
  readonly #server: Server

  constructor(server: Server, chunk = 3) {
    this.#server = server
    this.session = new Session('client', this.set, { chunk })
    this.socket.onSend = (text) => server.queue.push(() => this.#run(this.session.frame(text)))
    this.socket.onClose = (reason) => server.queue.push(() => this.closes.push(reason))
    server.sockets.add(this.socket)
    server.relay.accept(this.socket)
  }

  write(body?: Record['body']): Record {
    const record = write(this.set, this.name, body)
    this.#run(this.session.grew())
    return record
  }

  get name(): string {
    return `c${[...this.#server.sockets].indexOf(this.socket)}`
  }

  #run(out: readonly Output[]): void {
    for (const o of out) {
      if (o.kind === 'send') this.#server.queue.push(() => this.#server.relay.message(this.socket, o.text))
      else if (o.kind === 'receive') {
        this.received.push(...o.records)
        this.#run([...this.session.received(apply(this.set, o.records)), ...this.session.grew()])
      } else this.closes.push(`client:${o.reason}`)
    }
  }
}

// A socket driven by hand, for frames a correct client would never send.
const raw = (server: Server, vector: { [replica: string]: number } = {}) => {
  const socket = new FakeSocket()
  server.sockets.add(socket)
  server.relay.accept(socket)
  const say = (frame: Frame | string) => server.relay.message(socket, typeof frame === 'string' ? frame : JSON.stringify(frame))
  say({ t: 'hello', protocol: PROTOCOL, vector })
  const frames = () => socket.sent.map((text) => JSON.parse(text) as Frame)
  return { socket, say, frames }
}

const vectorOf = (server: Server) => {
  const set = new RecordSet()
  for (const text of [...server.sql.exec('SELECT json FROM records ORDER BY id')].map((r) => String(r.json))) set.ingest(JSON.parse(text))
  return set.vector()
}

describe('two devices through the relay', () => {
  it('converge, and every record the relay holds is in SQLite', () => {
    const server = new Server()
    const a = new Client(server)
    const b = new Client(server)
    for (let i = 0; i < 4; i++) a.write()
    for (let i = 0; i < 5; i++) b.write()
    server.flush()
    expect(a.set.vector()).toEqual(b.set.vector())
    expect(a.set.vector()).toEqual({ c0: 4, c1: 5 })
    expect(vectorOf(server)).toEqual(a.set.vector())
    expect(a.session.phase).toBe('live')
    expect(b.session.phase).toBe('live')
  })

  it('relays a record written while live to the other device', () => {
    const server = new Server()
    const a = new Client(server)
    const b = new Client(server)
    server.flush()
    const record = a.write()
    server.flush()
    expect(b.set.get(record.dot)).toEqual(record)
  })

  it('stores and relays a body type nobody knows (I11)', () => {
    const server = new Server()
    const a = new Client(server)
    const b = new Client(server)
    const record = a.write({ type: 'from.the.future', x: [1, 2] })
    server.flush()
    expect(b.set.get(record.dot)).toEqual(record)
  })
})

describe('storage', () => {
  it('keeps every record across a restart, and a late joiner receives them all', () => {
    const server = new Server()
    const a = new Client(server)
    const b = new Client(server)
    for (let i = 0; i < 4; i++) {
      a.write()
      b.write()
      server.flush()
    }
    server.restart()
    const late = new Client(server)
    server.flush()
    expect(late.set.vector()).toEqual(a.set.vector())
    expect(late.set.size).toBe(8)
  })

  it('sends a delta in (lamport, replica, seq) order, lamport derived at ingest and kept in the index', () => {
    const server = new Server()
    const a = new Client(server)
    const b = new Client(server)
    a.write()
    a.write()
    server.flush()
    b.write()
    a.write()
    server.flush()
    b.write()
    server.flush()
    const expected = new RecordSet()
    expected.merge(a.set)
    expect(server.rows().map((r) => r.lamport)).toEqual(server.rows().map((r) => expected.lamportOf(r)))
    server.restart()
    const late = new Client(server, 100)
    server.flush()
    expect(late.received).toEqual(expected.delta({}))
    const lamports = late.received.map((r) => expected.lamportOf(r.dot) ?? 0)
    expect(lamports).toEqual([...lamports].sort((x, y) => x - y))
  })

  it('refuses to start over a table it cannot rebuild a closed set from', () => {
    const sql = nodeSql()
    new Server(sql)
    const record: Record = { dot: { replica: 'x', seq: 2 }, deps: { x: 1 }, author: 'm', wall: 0, body: { type: 't' } }
    sql.exec('INSERT INTO records (replica, seq, lamport, json) VALUES (?, ?, ?, ?)', 'x', 2, 1, JSON.stringify(record))
    expect(() => new Server(sql)).toThrow(/records/)
  })
})

describe('a failed write', () => {
  it('throws out of the relay and leaves nothing behind it', () => {
    const inner = nodeSql()
    let fail = false
    const sql: Sql = {
      exec: (query, ...bindings) => {
        if (fail && query.startsWith('INSERT')) throw new Error('disk full')
        return inner.exec(query, ...bindings)
      },
      transaction: (fn) => inner.transaction(fn),
    }
    const server = new Server(sql)
    const a = new Client(server)
    a.write()
    server.flush()
    fail = true
    a.write()
    expect(() => server.flush()).toThrow(/disk full/)
    fail = false
    expect(() => server.relay.message(a.socket, '{}')).toThrow(/storage failed/)
    server.restart()
    const late = new Client(server)
    server.flush()
    expect(late.set.vector()).toEqual({ c0: 1 })
  })
})

describe('hibernation (ADR-0017)', () => {
  it('keeps sockets open across a sleep: relays, catches up and takes writes with no reconnect', () => {
    const server = new Server()
    const a = new Client(server)
    const b = new Client(server)
    for (let i = 0; i < 4; i++) a.write()
    server.flush()
    server.hibernate()
    const fromB = b.write()
    server.flush()
    expect(a.set.get(fromB.dot)).toEqual(fromB)
    server.hibernate()
    for (let i = 0; i < 7; i++) a.write()
    server.flush()
    expect(b.set.vector()).toEqual(a.set.vector())
    expect([...a.closes, ...b.closes]).toEqual([])
  })

  it('sleeps mid-handshake and still accepts the hello', () => {
    const server = new Server()
    const socket = new FakeSocket()
    server.sockets.add(socket)
    server.relay.accept(socket)
    server.hibernate()
    server.relay.message(socket, JSON.stringify({ t: 'hello', protocol: PROTOCOL, vector: {} }))
    expect(socket.sent.map((t) => JSON.parse(t).t)).toEqual(['ready', 'ack'])
  })

  it('sleeps while a chunk is unacknowledged, then resends rather than loses it', () => {
    const server = new Server()
    const a = new Client(server)
    for (let i = 0; i < 6; i++) a.write()
    server.flush()
    const r = raw(server)
    expect(r.frames().filter((f) => f.t === 'records')).toHaveLength(1)
    server.hibernate()
    r.say({ t: 'ack', vector: {} })
    expect(r.frames().filter((f) => f.t === 'records').length).toBeGreaterThanOrEqual(2)
  })

  it('keeps what it saves for a socket within the attachment budget', () => {
    const server = new Server()
    const vector = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`replica-${String(i).padStart(4, '0')}-abcdefgh`, i + 1]))
    const r = raw(server, vector)
    expect(r.socket.closed).toBeUndefined()
    expect(r.socket.attachmentBytes()).toBeLessThanOrEqual(ATTACHMENT_BUDGET)
  })
})

describe('trimVector', () => {
  it('keeps a vector that fits, and otherwise drops the lowest entries first', () => {
    expect(trimVector({ a: 1, b: 2 }, 100)).toEqual({ a: 1, b: 2 })
    const trimmed = trimVector({ a: 9, b: 1, c: 5 }, JSON.stringify({ a: 9, c: 5 }).length)
    expect(trimmed).toEqual({ a: 9, c: 5 })
  })
})

describe('ingest refuses (I17, ADR-0009)', () => {
  const held = () => {
    const server = new Server()
    const a = new Client(server)
    a.write()
    server.flush()
    return { server, a }
  }
  const refused = (r: ReturnType<typeof raw>, reason: string) => {
    expect(r.socket.closed).toEqual({ code: CLOSE_CODE, reason })
  }

  it.each([
    ['text that is not JSON', '{'],
    ['an unknown frame', '{"t":"nope"}'],
    ['a record with an extra envelope field', JSON.stringify({ t: 'records', records: [{ dot: { replica: 'z', seq: 1 }, deps: {}, author: 'm', wall: 0, body: { type: 't' }, lamport: 1 }] })],
  ])('closes with malformed on %s, storing nothing', (_, text) => {
    const { server } = held()
    const r = raw(server)
    r.say(text)
    refused(r, 'malformed')
    expect(server.rows()).toHaveLength(1)
  })

  it('closes with malformed on a binary frame', () => {
    const { server } = held()
    const r = raw(server)
    server.relay.message(r.socket, new ArrayBuffer(3))
    refused(r, 'malformed')
  })

  it('closes with declined on a seq gap, storing nothing', () => {
    const { server } = held()
    const r = raw(server)
    r.say({ t: 'records', records: [{ dot: { replica: 'z', seq: 2 }, deps: { z: 1 }, author: 'm', wall: 0, body: { type: 't' } }] })
    refused(r, 'declined')
    expect(server.rows()).toHaveLength(1)
  })

  it('closes with declined on a record whose deps it does not hold, storing nothing', () => {
    const { server } = held()
    const r = raw(server)
    r.say({ t: 'records', records: [{ dot: { replica: 'z', seq: 1 }, deps: { y: 1 }, author: 'm', wall: 0, body: { type: 't' } }] })
    refused(r, 'declined')
    expect(server.rows()).toHaveLength(1)
  })

  it('keeps the records of a chunk that came before the one it declined', () => {
    const { server } = held()
    const r = raw(server, { c0: 1 })
    const ok: Record = { dot: { replica: 'z', seq: 1 }, deps: { c0: 1 }, author: 'm', wall: 0, body: { type: 't' } }
    const gap: Record = { dot: { replica: 'z', seq: 3 }, deps: { z: 2 }, author: 'm', wall: 0, body: { type: 't' } }
    r.say({ t: 'records', records: [ok, gap] })
    refused(r, 'declined')
    expect(server.rows().map((row) => `${row.replica}:${row.seq}`)).toEqual(['c0:1', 'z:1'])
  })

  it('closes with mismatch on a held dot with different content, keeping its own', () => {
    const { server, a } = held()
    const r = raw(server, {})
    const mine = a.set.records()[0]
    if (mine === undefined) throw new Error('no record')
    r.say({ t: 'records', records: [{ ...mine, body: { type: 'forged' } }] })
    refused(r, 'mismatch')
    server.restart()
    const late = new Client(server)
    server.flush()
    expect(late.set.records()).toEqual([mine])
  })

  it('closes with protocol on an older hello, before sending any record', () => {
    const { server } = held()
    const socket = new FakeSocket()
    server.sockets.add(socket)
    server.relay.accept(socket)
    server.relay.message(socket, JSON.stringify({ t: 'hello', protocol: PROTOCOL - 1, vector: {} }))
    expect(socket.sent.map((t) => JSON.parse(t).t)).toEqual(['ready'])
    expect(socket.closed).toEqual({ code: CLOSE_CODE, reason: 'protocol' })
  })

  it('forgets a closed socket and relays to the rest', () => {
    const server = new Server()
    const a = new Client(server)
    const b = new Client(server)
    const r = raw(server)
    r.say('{')
    server.relay.closed(r.socket)
    server.flush()
    const record = a.write()
    server.flush()
    expect(b.set.get(record.dot)).toEqual(record)
  })
})
