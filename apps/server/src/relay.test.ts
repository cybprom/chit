import {
  activityFrame,
  answerChallenge,
  answerInvite,
  deviceIdOf,
  type Frame,
  fromBase64Url,
  groupIdOf,
  MIN_PROTOCOL,
  type Output,
  PROTOCOL,
  parseChallenge,
  parseJoined,
  parsePresence,
  PING,
  PONG,
  PRESENCE_TTL_MS,
  type Record,
  RecordSet,
  type Received,
  type Signer,
  Session,
  seqOf,
  tokenHashOf,
  toBase64Url,
} from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { nodeSql } from './node-sql.ts'
import { ATTACHMENT_BUDGET, AUTH_TIMEOUT_MS, CLOSE_CODE, GroupRelay, INVITE_TTL_MS, SESSION_STALL_MS, trimVector } from './relay.ts'
import type { Socket, Sql } from './sql.ts'

// A device: a real non-extractable P-256 key, as the web Signer holds one.
type Device = { readonly signer: Signer; readonly id: string; readonly key: string; readonly raw: Uint8Array }

const device = async (): Promise<Device> => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const signer: Signer = {
    publicKey: async () => raw,
    sign: async (bytes) => new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new Uint8Array(bytes))),
  }
  return { signer, id: deviceIdOf(raw), key: toBase64Url(raw), raw }
}

const write = (set: RecordSet, replica: string, author: string, body: Record['body'] = { type: 'test.note' }): Record => {
  const record: Record = { dot: { replica, seq: seqOf(set.vector(), replica) + 1 }, deps: set.vector(), author, wall: 0, body }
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

// The device that made a group, and the salt its id commits to (ADR-0018).
type Creator = { readonly device: Device; readonly salt: string }

const groupOf = ({ device: d, salt }: Creator): string => groupIdOf(d.raw, fromBase64Url(salt) ?? new Uint8Array())

// One group's object. Frames wait in one queue, so neither side is re-entered while it is
// still sending.
class Server {
  readonly sql: Sql
  readonly creator: Creator | undefined
  readonly group: string
  readonly sockets = new Set<FakeSocket>()
  readonly queue: (() => void)[] = []
  clock = 1_000_000
  coalesceMs = 0
  // The relay's timers, by this server's clock. A sleep loses them, as eviction would.
  readonly timers: { at: number; fn: () => void }[] = []
  // A connected device that writes the invites later devices redeem.
  inviter: Client | undefined
  relay: GroupRelay

  constructor(sql: Sql = nodeSql(), creator?: Creator) {
    this.sql = sql
    this.creator = creator
    this.group = creator === undefined ? 'f'.repeat(32) : groupOf(creator)
    this.relay = this.#start()
  }

  static async create(sql: Sql = nodeSql(), as?: Device): Promise<Server> {
    return new Server(sql, { device: as ?? (await device()), salt: toBase64Url(crypto.getRandomValues(new Uint8Array(16))) })
  }

  // The creator's genesis, while the group is still empty.
  genesisFor(as: Device): string | undefined {
    return this.devices().length === 0 && this.creator?.device === as ? this.creator.salt : undefined
  }

  #start(): GroupRelay {
    return new GroupRelay(this.sql, () => [...this.sockets].filter((s) => s.closed === undefined), {
      chunk: 3,
      now: () => this.clock,
      coalesceMs: this.coalesceMs,
      setTimer: (ms, fn) => this.timers.push({ at: this.clock + ms, fn }),
    })
  }

  coalesce(ms: number): void {
    this.coalesceMs = ms
    this.relay = this.#start()
  }

  // Moves the clock on, firing the timers that fall due, then delivers what they sent.
  advance(ms: number): void {
    this.clock += ms
    for (;;) {
      const due = this.timers.filter((t) => t.at <= this.clock).sort((a, b) => a.at - b.at)[0]
      if (due === undefined) break
      this.timers.splice(this.timers.indexOf(due), 1)
      due.fn()
      this.flush()
    }
  }

  // The object sleeps with its sockets open, and wakes as a new instance.
  hibernate(): void {
    this.timers.length = 0
    this.relay = this.#start()
  }

  // The object is torn down: sockets gone, storage kept.
  restart(): void {
    for (const socket of this.sockets) socket.closed ??= { code: 1006, reason: '' }
    this.sockets.clear()
    this.inviter = undefined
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

  devices(): { id: string; member: string }[] {
    return [...this.sql.exec('SELECT id, member FROM devices ORDER BY id')].map((r) => ({ id: String(r.id), member: String(r.member) }))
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
  frames(): Frame[] {
    return this.sent.map((text) => JSON.parse(text) as Frame)
  }
}

const creatorOf = (server: Server): Device => {
  if (server.creator === undefined) throw new Error('no creator')
  return server.creator.device
}

const open = (server: Server): FakeSocket => {
  const socket = new FakeSocket()
  server.sockets.add(socket)
  server.relay.accept(socket, server.group)
  return socket
}

const nonceOf = (socket: FakeSocket): string => {
  const challenge = parseChallenge(socket.sent[0] ?? '')
  if (challenge === undefined) throw new Error('no challenge')
  return challenge.nonce
}

// Answers the socket's challenge as `as`, claiming `member`; as the creator of an empty
// group, with its genesis unless given one, or null for none.
const authenticate = async (server: Server, socket: FakeSocket, as: Device, member: string, genesis: string | null = server.genesisFor(as) ?? null): Promise<void> => {
  await server.relay.message(socket, await answerChallenge(as.signer, nonceOf(socket), member, genesis ?? undefined))
}

// As Replica.createInvite makes one.
const newToken = (): string => toBase64Url(crypto.getRandomValues(new Uint8Array(16)))

const inviteFor = (member: string, token: string): Record['body'] => ({ type: 'invite.create', memberId: member, tokenHash: tokenHashOf(token) })

const redeem = async (server: Server, socket: FakeSocket, as: Device, token: string): Promise<void> => {
  await server.relay.message(socket, await answerInvite(as.signer, nonceOf(socket), token))
}

// The server's inviter writes an invite for `member` and syncs it; the token.
const invite = (server: Server, member: string): string => {
  if (server.inviter === undefined) throw new Error('no device connected to invite through')
  const token = newToken()
  server.inviter.write(inviteFor(member, token))
  server.flush()
  return token
}

// The creator registers by trust on first use, a bound device authenticates, and any
// other redeems an invite written by the server's inviter.
const admit = async (server: Server, socket: FakeSocket, as: Device, member: string): Promise<void> => {
  if (server.devices().length === 0 || server.devices().some((d) => d.id === as.id)) return authenticate(server, socket, as, member)
  return redeem(server, socket, as, invite(server, member))
}

// A device running the core's client session over a fake socket.
class Client {
  readonly set = new RecordSet()
  readonly session: Session
  readonly socket = new FakeSocket()
  readonly received: Record[] = []
  readonly closes: string[] = []
  // Each presence frame this client was sent: who was adding.
  readonly presence: (readonly string[])[] = []
  readonly device: Device
  readonly member: string
  readonly #server: Server

  private constructor(server: Server, as: Device, member: string, chunk: number) {
    this.#server = server
    this.device = as
    this.member = member
    this.session = new Session('client', this.set, { chunk, replica: as.id })
  }

  static async join(server: Server, options: { member?: string; chunk?: number; as?: Device } = {}): Promise<Client> {
    const empty = server.devices().length === 0
    const as = options.as ?? (empty && server.creator !== undefined ? server.creator.device : await device())
    const member = options.member ?? 'm1'
    const client = new Client(server, as, member, options.chunk ?? 3)
    const { socket } = client
    server.sockets.add(socket)
    server.relay.accept(socket, server.group)
    socket.onSend = (text) => {
      const presence = parsePresence(text)
      if (presence !== undefined) client.presence.push(presence.adding)
      else if (parseJoined(text) === undefined) server.queue.push(() => client.#run(client.session.frame(text)))
    }
    socket.onClose = (reason) => server.queue.push(() => client.closes.push(reason))
    await admit(server, socket, as, member)
    server.inviter ??= client
    return client
  }

  get name(): string {
    return this.device.id
  }

  say(text: string): void {
    this.#server.queue.push(() => this.#server.relay.message(this.socket, text))
    this.#server.flush()
  }

  write(body?: Record['body']): Record {
    const record = write(this.set, this.name, this.member, body)
    this.#run(this.session.grew())
    return record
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

// An authenticated socket driven by hand, for frames a correct client would never send.
const raw = async (server: Server, vector: { [replica: string]: number } = {}, options: { as?: Device; member?: string; protocol?: number } = {}) => {
  const empty = server.devices().length === 0
  const as = options.as ?? (empty && server.creator !== undefined ? server.creator.device : await device())
  const member = options.member ?? 'm1'
  const socket = open(server)
  await admit(server, socket, as, member)
  const say = (frame: Frame | string) => server.relay.message(socket, typeof frame === 'string' ? frame : JSON.stringify(frame))
  await say({ t: 'hello', protocol: options.protocol ?? PROTOCOL, vector })
  const frames = () => socket.frames().filter((f) => !['challenge', 'joined'].includes(f.t as string))
  return { socket, say, frames, device: as, member }
}

const vectorOf = (server: Server) => {
  const set = new RecordSet()
  for (const text of [...server.sql.exec('SELECT json FROM records ORDER BY id')].map((r) => String(r.json))) set.ingest(JSON.parse(text))
  return set.vector()
}

describe('two devices through the relay', () => {
  it('converge, and every record the relay holds is in SQLite', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    const b = await Client.join(server)
    for (let i = 0; i < 4; i++) a.write()
    for (let i = 0; i < 5; i++) b.write()
    server.flush()
    expect(a.set.vector()).toEqual(b.set.vector())
    // a also wrote the invite b redeemed.
    expect(a.set.vector()).toEqual({ [a.name]: 5, [b.name]: 5 })
    expect(vectorOf(server)).toEqual(a.set.vector())
    expect(a.session.phase).toBe('live')
    expect(b.session.phase).toBe('live')
  })

  it('relays a record written while live to the other device', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    const b = await Client.join(server)
    server.flush()
    const record = a.write()
    server.flush()
    expect(b.set.get(record.dot)).toEqual(record)
  })

  it('stores and relays a body type nobody knows (I11)', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    const b = await Client.join(server)
    const record = a.write({ type: 'from.the.future', x: [1, 2] })
    server.flush()
    expect(b.set.get(record.dot)).toEqual(record)
  })
})

describe('storage', () => {
  it('keeps every record across a restart, and a late joiner receives them all', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    const b = await Client.join(server)
    for (let i = 0; i < 4; i++) {
      a.write()
      b.write()
      server.flush()
    }
    server.restart()
    const late = await Client.join(server, { as: creatorOf(server) })
    server.flush()
    expect(late.set.vector()).toEqual(a.set.vector())
    expect(late.set.size).toBe(9)
  })

  it('sends a delta in (lamport, replica, seq) order, lamport derived at ingest and kept in the index', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    const b = await Client.join(server)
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
    const late = await Client.join(server, { chunk: 100, as: creatorOf(server) })
    server.flush()
    expect(late.received).toEqual(expected.delta({}))
    const lamports = late.received.map((r) => expected.lamportOf(r.dot) ?? 0)
    expect(lamports).toEqual([...lamports].sort((x, y) => x - y))
  })

  it('refuses to start over a table it cannot rebuild a closed set from', async () => {
    const sql = nodeSql()
    new Server(sql)
    const record: Record = { dot: { replica: 'x', seq: 2 }, deps: { x: 1 }, author: 'm', wall: 0, body: { type: 't' } }
    sql.exec('INSERT INTO records (replica, seq, lamport, json) VALUES (?, ?, ?, ?)', 'x', 2, 1, JSON.stringify(record))
    expect(() => new Server(sql)).toThrow(/records/)
  })
})

describe('a failed write', () => {
  it('throws out of the relay and leaves nothing behind it', async () => {
    const inner = nodeSql()
    let fail = false
    const sql: Sql = {
      exec: (query, ...bindings) => {
        if (fail && query.startsWith('INSERT')) throw new Error('disk full')
        return inner.exec(query, ...bindings)
      },
      transaction: (fn) => inner.transaction(fn),
    }
    const server = await Server.create(sql)
    const a = await Client.join(server)
    a.write()
    server.flush()
    fail = true
    a.write()
    expect(() => server.flush()).toThrow(/disk full/)
    fail = false
    expect(() => server.relay.message(a.socket, '{}')).toThrow(/storage failed/)
    server.restart()
    const late = await Client.join(server, { as: creatorOf(server) })
    server.flush()
    expect(late.set.vector()).toEqual({ [a.name]: 1 })
  })
})

describe('hibernation (ADR-0017)', () => {
  it('keeps sockets open across a sleep: relays, catches up and takes writes with no reconnect', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    const b = await Client.join(server)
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

  it('sleeps mid-challenge and still accepts the answer, then sleeps mid-handshake and accepts the hello', async () => {
    const server = await Server.create()
    const socket = open(server)
    server.hibernate()
    await authenticate(server, socket, creatorOf(server), 'm1')
    server.hibernate()
    server.relay.message(socket, JSON.stringify({ t: 'hello', protocol: PROTOCOL, vector: {} }))
    expect(socket.frames().map((f) => f.t)).toEqual(['challenge', 'ready', 'ack'])
  })

  it('sleeps while a chunk is unacknowledged, then resends rather than loses it', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    for (let i = 0; i < 6; i++) a.write()
    server.flush()
    const r = await raw(server)
    expect(r.frames().filter((f) => f.t === 'records')).toHaveLength(1)
    server.hibernate()
    r.say({ t: 'ack', vector: {} })
    expect(r.frames().filter((f) => f.t === 'records').length).toBeGreaterThanOrEqual(2)
  })

  it('keeps what it saves for a socket within the attachment budget', async () => {
    const server = await Server.create()
    const vector = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`replica-${String(i).padStart(4, '0')}-abcdefgh`, i + 1]))
    const r = await raw(server, vector)
    expect(r.socket.closed).toBeUndefined()
    expect(r.socket.attachmentBytes()).toBeLessThanOrEqual(ATTACHMENT_BUDGET)
  })
})

describe('broadcast coalescing (ADR-0013)', () => {
  const WINDOW = 25
  const settle = (server: Server) => {
    for (let i = 0; i < 10; i++) {
      server.flush()
      server.advance(WINDOW)
    }
  }
  const four = async () => {
    const server = await Server.create()
    server.coalesce(WINDOW)
    const clients: Client[] = []
    for (let i = 0; i < 4; i++) {
      clients.push(await Client.join(server, { member: `m${i + 1}` }))
      settle(server)
    }
    const [a, b, c, d] = clients
    if (a === undefined || b === undefined || c === undefined || d === undefined) throw new Error('unreachable')
    return { server, a, b, c, d }
  }
  const recordFrames = (socket: FakeSocket, from: number) => socket.frames().slice(from).filter((f) => f.t === 'records')

  it('relays writes from several devices within the window to a live device in one frame', async () => {
    const { server, a, b, c, d } = await four()
    const from = d.socket.sent.length
    const written = [a.write(), b.write(), c.write()]
    server.flush()
    expect(recordFrames(d.socket, from)).toEqual([])
    expect(server.timers).toHaveLength(1)
    server.advance(WINDOW)
    const frames = recordFrames(d.socket, from)
    expect(frames).toHaveLength(1)
    for (const record of written) expect(d.set.get(record.dot)).toEqual(record)
  })

  it('acknowledges each writer at once; only the relay waits (persist, ack, relay)', async () => {
    const { server, a } = await four()
    const record = a.write()
    server.flush()
    expect(seqOf(a.session.peer(), a.name)).toBe(record.dot.seq)
  })

  it('relays at once with no window', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    const b = await Client.join(server)
    server.flush()
    const record = a.write()
    server.flush()
    expect(b.set.get(record.dot)).toEqual(record)
    expect(server.timers).toEqual([])
  })

  it('sends nothing to a socket that closed during the window, and relays to the rest', async () => {
    const { server, a, c, d } = await four()
    const record = a.write()
    server.flush()
    d.socket.close(1001, 'gone')
    server.relay.closed(d.socket)
    server.advance(WINDOW)
    expect(c.set.get(record.dot)).toEqual(record)
    expect(d.set.get(record.dot)).toBeUndefined()
  })

  it('still relays what the window held when the object sleeps through it', async () => {
    const { server, a, b, d } = await four()
    const first = a.write()
    server.flush()
    server.hibernate()
    const second = b.write()
    settle(server)
    expect(d.set.get(first.dot)).toEqual(first)
    expect(d.set.get(second.dot)).toEqual(second)
  })
})

describe('a session owed a frame (ADR-0013)', () => {
  it('is closed with stalled when a bound socket never says hello, and the others are not', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    server.flush()
    const socket = open(server)
    await admit(server, socket, await device(), 'm1')
    server.flush()
    server.clock += SESSION_STALL_MS - 1
    server.relay.expire()
    expect(socket.closed).toBeUndefined()
    server.clock += 1
    server.relay.expire()
    expect(socket.closed).toEqual({ code: CLOSE_CODE, reason: 'stalled' })
    expect(a.socket.closed).toBeUndefined()
  })

  it('is closed with stalled when a chunk it was sent is never acknowledged; an idle live one is not', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    for (let i = 0; i < 6; i++) a.write()
    server.flush()
    const r = await raw(server)
    expect(r.frames().filter((f) => f.t === 'records')).toHaveLength(1)
    server.clock += SESSION_STALL_MS
    expect(server.relay.expire()).toBeUndefined()
    expect(r.socket.closed).toEqual({ code: CLOSE_CODE, reason: 'stalled' })
    expect(a.socket.closed).toBeUndefined()
  })

  it('waits again from every frame it hears', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    for (let i = 0; i < 6; i++) a.write()
    server.flush()
    const r = await raw(server)
    server.clock += SESSION_STALL_MS - 1000
    // An ack that confirms nothing still shows the client is there.
    r.say({ t: 'ack', vector: {} })
    server.clock += SESSION_STALL_MS - 1000
    expect(server.relay.expire()).toBe(1000)
    expect(r.socket.closed).toBeUndefined()
    server.clock += 1000
    server.relay.expire()
    expect(r.socket.closed).toEqual({ code: CLOSE_CODE, reason: 'stalled' })
  })

  it('keeps the wait across a sleep', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    for (let i = 0; i < 6; i++) a.write()
    server.flush()
    const r = await raw(server)
    server.clock += SESSION_STALL_MS / 2
    server.hibernate()
    server.clock += SESSION_STALL_MS / 2
    server.relay.expire()
    expect(r.socket.closed).toEqual({ code: CLOSE_CODE, reason: 'stalled' })
    expect(a.socket.closed).toBeUndefined()
  })

  it('says when the next deadline falls, a stall or an unanswered challenge', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    for (let i = 0; i < 6; i++) a.write()
    server.flush()
    await raw(server)
    server.clock += 8000
    open(server)
    expect(server.relay.expire()).toBe(SESSION_STALL_MS - 8000)
  })
})

describe('presence (ADR-0013)', () => {
  const two = async (server?: Server) => {
    const s = server ?? (await Server.create())
    const a = await Client.join(s, { member: 'm1' })
    const b = await Client.join(s, { member: 'm2' })
    s.flush()
    return { server: s, a, b }
  }

  it("answers a ping with a pong, as the platform's auto-response does, and the session hears nothing of it", async () => {
    const server = await Server.create()
    const r = await raw(server)
    const before = r.socket.sent.length
    r.say(PING)
    expect(r.socket.sent.slice(before)).toEqual([PONG])
    expect(r.socket.closed).toBeUndefined()
  })

  it("tells the others who is adding, never a device its own member's", async () => {
    const { a, b } = await two()
    a.say(activityFrame(true))
    expect(b.presence).toEqual([['m1']])
    expect(a.presence).toEqual([])
  })

  it('tells nobody but sessions that said protocol 2 or later, and does not close the rest', async () => {
    const { server, a } = await two()
    const old = await raw(server, {}, { protocol: 1, member: 'm3' })
    a.say(activityFrame(true))
    expect(old.frames().some((f) => (f.t as string) === 'presence')).toBe(false)
    expect(old.socket.closed).toBeUndefined()
  })

  it('clears at once when the adder says it stopped', async () => {
    const { a, b } = await two()
    a.say(activityFrame(true))
    a.say(activityFrame(false))
    expect(b.presence).toEqual([['m1'], []])
  })

  it('tells the others again at each heartbeat, so a phone can forget on its own', async () => {
    const { a, b } = await two()
    a.say(activityFrame(true))
    a.say(activityFrame(true))
    expect(b.presence).toEqual([['m1'], ['m1']])
  })

  it('reaps one TTL after the last heartbeat; each heartbeat waits again; and says when the next is due', async () => {
    const { server, a, b } = await two()
    a.say(activityFrame(true))
    server.clock += PRESENCE_TTL_MS - 1000
    a.say(activityFrame(true))
    server.clock += PRESENCE_TTL_MS - 1000
    expect(server.relay.expire()).toBe(1000)
    server.flush()
    expect(b.presence.at(-1)).toEqual(['m1'])
    server.clock += 1000
    expect(server.relay.expire()).toBeUndefined()
    server.flush()
    expect(b.presence.at(-1)).toEqual([])
    expect(a.socket.closed).toBeUndefined()
  })

  it("clears when the adder's socket closes", async () => {
    const { server, a, b } = await two()
    a.say(activityFrame(true))
    server.relay.closed(a.socket)
    server.flush()
    expect(b.presence.at(-1)).toEqual([])
  })

  it('tells a session that arrives while someone is adding, once its hello is in', async () => {
    const { server, a } = await two()
    a.say(activityFrame(true))
    const c = await Client.join(server, { member: 'm3' })
    server.flush()
    expect(c.presence).toEqual([['m1']])
  })

  it('lists each member once, however many of its phones are adding', async () => {
    const { server, a, b } = await two()
    const a2 = await Client.join(server, { member: 'm1' })
    server.flush()
    a.say(activityFrame(true))
    a2.say(activityFrame(true))
    expect(b.presence.at(-1)).toEqual(['m1'])
    a.say(activityFrame(false))
    expect(b.presence.at(-1)).toEqual(['m1'])
  })

  it('never touches storage or the record set', async () => {
    const base = nodeSql()
    let writes = 0
    const sql: Sql = {
      exec: (query, ...bindings) => {
        if (!/^\s*SELECT/i.test(query)) writes += 1
        return base.exec(query, ...bindings)
      },
      transaction: (fn) => base.transaction(fn),
    }
    const { server, a, b } = await two(await Server.create(sql))
    const rows = server.rows().length
    const records = server.relay.records
    writes = 0
    a.say(activityFrame(true))
    b.say(activityFrame(true))
    a.say(PING)
    server.clock += PRESENCE_TTL_MS
    server.relay.expire()
    a.say(activityFrame(false))
    expect(writes).toBe(0)
    expect(server.rows()).toHaveLength(rows)
    expect(server.relay.records).toBe(records)
  })

  it('closes an unauthenticated socket that says it is adding, and tells it nothing (I12)', async () => {
    const { server, a } = await two()
    const socket = open(server)
    server.relay.message(socket, activityFrame(true))
    expect(socket.closed).toEqual({ code: CLOSE_CODE, reason: 'malformed' })
    const pending = open(server)
    a.say(activityFrame(true))
    expect(pending.frames().map((f) => f.t)).toEqual(['challenge'])
  })

  it("keeps each session's protocol across a sleep, so presence still reaches it", async () => {
    const { server, a, b } = await two()
    server.hibernate()
    a.say(activityFrame(true))
    expect(b.presence).toEqual([['m1']])
  })

  it('forgets who is adding when the object sleeps (ADR-0013)', async () => {
    const { server, a } = await two()
    a.say(activityFrame(true))
    server.hibernate()
    const c = await Client.join(server, { member: 'm3' })
    server.flush()
    expect(c.presence).toEqual([])
  })
})

describe('trimVector', () => {
  it('keeps a vector that fits, and otherwise drops the lowest entries first', async () => {
    expect(trimVector({ a: 1, b: 2 }, 100)).toEqual({ a: 1, b: 2 })
    const trimmed = trimVector({ a: 9, b: 1, c: 5 }, JSON.stringify({ a: 9, c: 5 }).length)
    expect(trimmed).toEqual({ a: 9, c: 5 })
  })
})

describe('ingest refuses (I17, ADR-0009)', () => {
  const held = async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    a.write()
    server.flush()
    return { server, a }
  }
  const refused = (r: { socket: FakeSocket }, reason: string) => {
    expect(r.socket.closed).toEqual({ code: CLOSE_CODE, reason })
  }

  it.each([
    ['text that is not JSON', '{'],
    ['an unknown frame', '{"t":"nope"}'],
    ['a record with an extra envelope field', JSON.stringify({ t: 'records', records: [{ dot: { replica: 'z', seq: 1 }, deps: {}, author: 'm', wall: 0, body: { type: 't' }, lamport: 1 }] })],
  ])('closes with malformed on %s, storing nothing', async (_, text) => {
    const { server } = await held()
    const r = await raw(server)
    const before = server.rows().length
    r.say(text)
    refused(r, 'malformed')
    expect(server.rows()).toHaveLength(before)
  })

  it('closes with malformed on a binary frame', async () => {
    const { server } = await held()
    const r = await raw(server)
    server.relay.message(r.socket, new ArrayBuffer(3))
    refused(r, 'malformed')
  })

  it('closes with declined on a seq gap, storing nothing', async () => {
    const { server } = await held()
    const r = await raw(server)
    const before = server.rows().length
    r.say({ t: 'records', records: [{ dot: { replica: r.device.id, seq: 2 }, deps: { [r.device.id]: 1 }, author: r.member, wall: 0, body: { type: 't' } }] })
    refused(r, 'declined')
    expect(server.rows()).toHaveLength(before)
  })

  it('closes with declined on a record whose deps it does not hold, storing nothing', async () => {
    const { server } = await held()
    const r = await raw(server)
    const before = server.rows().length
    r.say({ t: 'records', records: [{ dot: { replica: r.device.id, seq: 1 }, deps: { y: 1 }, author: r.member, wall: 0, body: { type: 't' } }] })
    refused(r, 'declined')
    expect(server.rows()).toHaveLength(before)
  })

  it('keeps the records of a chunk that came before the one it declined', async () => {
    const { server, a } = await held()
    const r = await raw(server)
    const z = r.device.id
    const ok: Record = { dot: { replica: z, seq: 1 }, deps: a.set.vector(), author: r.member, wall: 0, body: { type: 't' } }
    const gap: Record = { dot: { replica: z, seq: 3 }, deps: { [z]: 2 }, author: r.member, wall: 0, body: { type: 't' } }
    r.say({ t: 'records', records: [ok, gap] })
    refused(r, 'declined')
    // a's record, then the invite r redeemed, then the record before the gap.
    expect(server.rows().map((row) => `${row.replica}:${row.seq}`)).toEqual([`${a.name}:1`, `${a.name}:2`, `${z}:1`])
  })

  it('closes with mismatch on a held dot with different content, keeping its own', async () => {
    const { server, a } = await held()
    // The same device on a second socket: two copies of one replica that disagree.
    const r = await raw(server, {}, { as: a.device, member: a.member })
    const mine = a.set.records()[0]
    if (mine === undefined) throw new Error('no record')
    r.say({ t: 'records', records: [{ ...mine, body: { type: 'forged' } }] })
    refused(r, 'mismatch')
    server.restart()
    const late = await Client.join(server, { as: creatorOf(server) })
    server.flush()
    expect(late.set.records()).toEqual([mine])
  })

  it('closes with protocol on an older hello, before sending any record', async () => {
    const { server, a } = await held()
    const socket = open(server)
    await authenticate(server, socket, a.device, a.member)
    server.relay.message(socket, JSON.stringify({ t: 'hello', protocol: MIN_PROTOCOL - 1, vector: {} }))
    expect(socket.frames().map((f) => f.t)).toEqual(['challenge', 'ready'])
    expect(socket.closed).toEqual({ code: CLOSE_CODE, reason: 'protocol' })
  })

  // Two profiles that share a key share a replica id (ADR-0009, fourth amendment).
  it('closes with mismatch at hello when a second device with the same key wrote something else under the same dot, and keeps the first', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    server.flush()
    const twin = await Client.join(server, { as: a.device, member: a.member })
    server.flush()
    expect(twin.closes).toEqual([])
    // Each writes its next seq while offline from the other.
    server.relay.closed(twin.socket)
    twin.socket.closed = { code: 1000, reason: '' }
    const first = a.write({ type: 'test.note', from: 'first' })
    server.flush()
    write(twin.set, twin.name, twin.member, { type: 'test.note', from: 'twin' })
    const again = await Client.join(server, { as: a.device, member: a.member })
    for (const record of twin.set.records()) if (again.set.ingest(record) !== 'added') throw new Error('unreachable')
    server.flush()
    expect(again.socket.closed).toEqual({ code: CLOSE_CODE, reason: 'mismatch' })
    expect(again.socket.frames().filter((f) => f.t === 'records')).toEqual([])
    const late = await Client.join(server, { member: 'm2' })
    server.flush()
    expect(late.set.get(first.dot)).toEqual(first)
    expect(a.closes).toEqual([])
  })

  it('forgets a closed socket and relays to the rest', async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    const b = await Client.join(server)
    const r = await raw(server)
    r.say('{')
    server.relay.closed(r.socket)
    server.flush()
    const record = a.write()
    server.flush()
    expect(b.set.get(record.dot)).toEqual(record)
  })
})

describe('the auth boundary (I12, I13, ADR-0018)', () => {
  const refused = (socket: FakeSocket, reason: string) => expect(socket.closed).toEqual({ code: CLOSE_CODE, reason })
  const kinds = (socket: FakeSocket) => socket.frames().map((f) => f.t as string)
  // A group with one device that has written, so there is something to leak.
  const busy = async () => {
    const server = await Server.create()
    const a = await Client.join(server)
    for (let i = 0; i < 4; i++) a.write()
    server.flush()
    return { server, a }
  }

  describe('an unauthenticated socket receives nothing', () => {
    it('gets the challenge and nothing else while others write', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      a.write()
      server.flush()
      expect(kinds(socket)).toEqual(['challenge'])
      expect(socket.closed).toBeUndefined()
    })

    it.each([
      ['a hello', JSON.stringify({ t: 'hello', protocol: PROTOCOL, vector: {} })],
      ['records', JSON.stringify({ t: 'records', records: [] })],
      ['text that is not JSON', '{'],
      ['an auth with a field missing', JSON.stringify({ t: 'auth', publicKey: 'AAAA', member: 'm1' })],
      ['a redeem with a field missing', JSON.stringify({ t: 'redeem', publicKey: 'AAAA', token: 'AAAA' })],
    ])('is closed with malformed for %s before auth, and sent nothing more', async (_, text) => {
      const { server } = await busy()
      const socket = open(server)
      await server.relay.message(socket, text)
      refused(socket, 'malformed')
      expect(kinds(socket)).toEqual(['challenge'])
      expect(server.rows()).toHaveLength(4)
    })

    it('is closed with malformed for a binary frame before auth', async () => {
      const { server } = await busy()
      const socket = open(server)
      await server.relay.message(socket, new ArrayBuffer(4))
      refused(socket, 'malformed')
    })

    it('is closed with stalled once the timeout passes, and the others are not', async () => {
      const { server, a } = await busy()
      const early = open(server)
      server.clock += AUTH_TIMEOUT_MS / 2
      const late = open(server)
      server.clock += AUTH_TIMEOUT_MS / 2
      expect(server.relay.expire()).toBe(AUTH_TIMEOUT_MS / 2)
      refused(early, 'stalled')
      expect(late.closed).toBeUndefined()
      expect(a.socket.closed).toBeUndefined()
      server.clock += AUTH_TIMEOUT_MS / 2
      expect(server.relay.expire()).toBeUndefined()
      refused(late, 'stalled')
      expect(kinds(late)).toEqual(['challenge'])
    })

    it('still gets nothing after the object sleeps and wakes to another device writing', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      server.hibernate()
      a.write()
      server.flush()
      expect(kinds(socket)).toEqual(['challenge'])
    })

    it('times out across a sleep', async () => {
      const { server } = await busy()
      const socket = open(server)
      server.hibernate()
      server.clock += AUTH_TIMEOUT_MS
      server.relay.expire()
      refused(socket, 'stalled')
    })

    it('is refused with a signature over another nonce', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      await server.relay.message(socket, await answerChallenge(a.device.signer, toBase64Url(new Uint8Array(16).fill(9)), a.member))
      refused(socket, 'unauthorized')
      expect(kinds(socket)).toEqual(['challenge'])
    })

    it('is refused with a signature over another member', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      const answer = JSON.parse(await answerChallenge(a.device.signer, nonceOf(socket), 'someone-else'))
      await server.relay.message(socket, JSON.stringify({ ...answer, member: a.member }))
      refused(socket, 'unauthorized')
    })

    it("is refused with one device's key and another's signature", async () => {
      const { server, a } = await busy()
      const socket = open(server)
      const mallory = await device()
      const answer = JSON.parse(await answerChallenge(mallory.signer, nonceOf(socket), a.member))
      await server.relay.message(socket, JSON.stringify({ ...answer, publicKey: a.device.key }))
      refused(socket, 'unauthorized')
      expect(kinds(socket)).toEqual(['challenge'])
    })

    it('is closed with malformed for a second answer while its first is being checked, and sent nothing after', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      const answer = await answerChallenge(a.device.signer, nonceOf(socket), a.member)
      const pending = server.relay.message(socket, answer)
      await server.relay.message(socket, answer)
      await pending
      refused(socket, 'malformed')
      expect(kinds(socket)).toEqual(['challenge'])
    })

    it('sends nothing to a socket that closed while its answer was being checked', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      const pending = server.relay.message(socket, await answerChallenge(a.device.signer, nonceOf(socket), a.member))
      socket.closed = { code: 1001, reason: '' }
      server.relay.closed(socket)
      await pending
      expect(kinds(socket)).toEqual(['challenge'])
    })
  })

  // A signature is good for one nonce, and each socket gets its own (ADR-0018).
  describe('a replayed answer is refused (I12)', () => {
    it('gives every socket a fresh nonce of 16 bytes', async () => {
      const { server } = await busy()
      const nonces = Array.from({ length: 64 }, () => nonceOf(open(server)))
      expect(new Set(nonces).size).toBe(64)
      for (const nonce of nonces) expect(fromBase64Url(nonce)).toHaveLength(16)
    })

    it('refuses an auth that worked once, sent again on another socket, after a sleep, or after a restart', async () => {
      const { server, a } = await busy()
      const first = open(server)
      const answer = await answerChallenge(a.device.signer, nonceOf(first), a.member)
      await server.relay.message(first, answer)
      expect(kinds(first)).toEqual(['challenge', 'ready'])
      const replays: (() => void)[] = [() => undefined, () => server.hibernate(), () => server.restart()]
      for (const before of replays) {
        before()
        const socket = open(server)
        await server.relay.message(socket, answer)
        refused(socket, 'unauthorized')
        expect(kinds(socket)).toEqual(['challenge'])
      }
    })

    it('refuses a redeem that worked once, sent again on another socket, and binds nothing more', async () => {
      const { server } = await busy()
      const token = invite(server, 'm2')
      const b = await device()
      const first = open(server)
      const answer = await answerInvite(b.signer, nonceOf(first), token)
      await server.relay.message(first, answer)
      expect(kinds(first)).toEqual(['challenge', 'joined', 'ready'])
      const devices = server.devices()
      const socket = open(server)
      await server.relay.message(socket, answer)
      refused(socket, 'unauthorized')
      expect(kinds(socket)).toEqual(['challenge'])
      expect(server.devices()).toEqual(devices)
    })

    it('refuses a redeem signature presented as an auth', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      const redeem = JSON.parse(await answerInvite(a.device.signer, nonceOf(socket), a.member))
      await server.relay.message(socket, JSON.stringify({ t: 'auth', publicKey: redeem.publicKey, member: a.member, signature: redeem.signature }))
      refused(socket, 'unauthorized')
    })

    it('treats an answer sent again on its own admitted socket as a broken session frame, not a second handshake', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      const answer = await answerChallenge(a.device.signer, nonceOf(socket), a.member)
      await server.relay.message(socket, answer)
      await server.relay.message(socket, answer)
      refused(socket, 'malformed')
      expect(server.devices()).toHaveLength(1)
    })
  })

  describe('trust on first use, by genesis (ADR-0018)', () => {
    it("binds the group's creator, proving the id commits to its key, to the member it claims", async () => {
      const server = await Server.create()
      const creator = server.creator?.device
      if (creator === undefined) throw new Error('no creator')
      const socket = open(server)
      await authenticate(server, socket, creator, 'maya')
      expect(kinds(socket)).toEqual(['challenge', 'ready'])
      expect(server.devices()).toEqual([{ id: creator.id, member: 'maya' }])
    })

    it('keeps the binding across a restart and admits the creator again without genesis', async () => {
      const server = await Server.create()
      const creator = server.creator?.device
      if (creator === undefined) throw new Error('no creator')
      await authenticate(server, open(server), creator, 'maya')
      server.restart()
      const again = open(server)
      await authenticate(server, again, creator, 'maya', null)
      expect(kinds(again)).toEqual(['challenge', 'ready'])
    })

    it("refuses an invitee's key claiming the empty group, even as the creator's member and with the creator's salt", async () => {
      const server = await Server.create()
      const invitee = await device()
      for (const genesis of [server.creator?.salt ?? null, null, toBase64Url(new Uint8Array(16).fill(3))]) {
        const socket = open(server)
        await authenticate(server, socket, invitee, 'maya', genesis)
        refused(socket, 'unauthorized')
        expect(kinds(socket)).toEqual(['challenge'])
      }
      expect(server.devices()).toEqual([])
      const creator = server.creator?.device
      if (creator === undefined) throw new Error('no creator')
      const socket = open(server)
      await authenticate(server, socket, creator, 'maya')
      expect(kinds(socket)).toEqual(['challenge', 'ready'])
    })

    it('refuses the creator on an empty group without genesis, or with another salt', async () => {
      const server = await Server.create()
      const creator = server.creator?.device
      if (creator === undefined) throw new Error('no creator')
      for (const genesis of [null, toBase64Url(new Uint8Array(16).fill(3))]) {
        const socket = open(server)
        await authenticate(server, socket, creator, 'maya', genesis)
        refused(socket, 'unauthorized')
      }
      expect(server.devices()).toEqual([])
    })

    it("refuses another group's creator with its own genesis", async () => {
      const groupA = await Server.create()
      const groupB = await Server.create()
      const creatorA = groupA.creator
      if (creatorA === undefined) throw new Error('no creator')
      const socket = open(groupB)
      await authenticate(groupB, socket, creatorA.device, 'maya', creatorA.salt)
      refused(socket, 'unauthorized')
    })

    it('refuses a second, unbound device on a group that has a device but no records yet', async () => {
      const server = await Server.create()
      const creator = server.creator
      if (creator === undefined) throw new Error('no creator')
      await authenticate(server, open(server), creator.device, 'maya')
      expect(server.rows()).toEqual([])
      const socket = open(server)
      await authenticate(server, socket, await device(), 'maya', creator.salt)
      refused(socket, 'unauthorized')
      expect(server.devices()).toHaveLength(1)
    })

    it('refuses even the creator with genesis on a group that has records but no devices', async () => {
      const sql = nodeSql()
      const first = await Server.create(sql)
      const record: Record = { dot: { replica: 'x', seq: 1 }, deps: {}, author: 'm', wall: 0, body: { type: 't' } }
      sql.exec('INSERT INTO records (replica, seq, lamport, json) VALUES (?, ?, ?, ?)', 'x', 1, 1, JSON.stringify(record))
      const server = new Server(sql, first.creator)
      const creator = server.creator
      if (creator === undefined) throw new Error('no creator')
      const socket = open(server)
      await authenticate(server, socket, creator.device, 'maya', creator.salt)
      refused(socket, 'unauthorized')
      expect(server.devices()).toEqual([])
    })

    it('ignores genesis from a bound device once the group has one', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      await authenticate(server, socket, a.device, a.member, server.creator?.salt ?? null)
      expect(kinds(socket)).toEqual(['challenge', 'ready'])
    })

    it('refuses a bound device claiming another member', async () => {
      const { server, a } = await busy()
      const socket = open(server)
      await authenticate(server, socket, a.device, 'someone-else')
      refused(socket, 'unauthorized')
      expect(kinds(socket)).toEqual(['challenge'])
    })

    it('keeps the group id it was opened with across a sleep mid-challenge', async () => {
      const server = await Server.create()
      const creator = server.creator?.device
      if (creator === undefined) throw new Error('no creator')
      const socket = open(server)
      server.hibernate()
      await authenticate(server, socket, creator, 'maya')
      expect(kinds(socket)).toEqual(['challenge', 'ready'])
    })
  })

  describe('groups are separate', () => {
    it('refuses a device of group A in group B, and B receives nothing of it', async () => {
      const groupA = await busy()
      const groupB = await busy()
      const socket = open(groupB.server)
      await authenticate(groupB.server, socket, groupA.a.device, groupA.a.member)
      refused(socket, 'unauthorized')
      expect(kinds(socket)).toEqual(['challenge'])
    })

    it('holds a device bound in two groups to the member each group bound it to', async () => {
      const shared = await device()
      const groupA = await Server.create(undefined, shared)
      const groupB = await Server.create(undefined, shared)
      await Client.join(groupA, { as: shared, member: 'in-a' })
      await Client.join(groupB, { as: shared, member: 'in-b' })
      const intoB = open(groupB)
      await authenticate(groupB, intoB, shared, 'in-a')
      refused(intoB, 'unauthorized')
    })
  })

  describe('authorship on ingest (I13)', () => {
    // Group with two members: a (m1) and b (m2), and a second device of m1.
    const group = async () => {
      const server = await Server.create()
      const a = await Client.join(server, { member: 'm1' })
      const b = await Client.join(server, { member: 'm2' })
      const a2 = await device()
      const socket = open(server)
      await redeem(server, socket, a2, invite(server, 'm1'))
      server.relay.closed(socket)
      a.write()
      b.write()
      server.flush()
      return { server, a, b, a2 }
    }
    const offer = async (server: Server, as: Device, member: string, records: (vector: { [r: string]: number }) => Record[]) => {
      const r = await raw(server, vectorOf(server), { as, member })
      r.say({ t: 'records', records: records(vectorOf(server)) })
      return r
    }
    const next = (vector: { [r: string]: number }, replica: string, author: string, body: Record['body'] = { type: 't' }): Record => ({
      dot: { replica, seq: seqOf(vector, replica) + 1 },
      deps: vector,
      author,
      wall: 0,
      body,
    })

    it('accepts a record from its own replica as its own member', async () => {
      const { server, a } = await group()
      const before = server.rows().length
      const r = await offer(server, a.device, 'm1', (v) => [next(v, a.device.id, 'm1')])
      expect(r.socket.closed).toBeUndefined()
      expect(server.rows()).toHaveLength(before + 1)
    })

    it("accepts a record of another device bound to the same member, as I13 allows", async () => {
      const { server, a, a2 } = await group()
      const before = server.rows().length
      const r = await offer(server, a.device, 'm1', (v) => [next(v, a2.id, 'm1')])
      expect(r.socket.closed).toBeUndefined()
      expect(server.rows()).toHaveLength(before + 1)
    })

    it.each([
      ['its own replica with another member as author', (x: Awaited<ReturnType<typeof group>>, v: { [r: string]: number }) => next(v, x.a.device.id, 'm2')],
      ["another member's replica as that member", (x: Awaited<ReturnType<typeof group>>, v: { [r: string]: number }) => next(v, x.b.device.id, 'm2')],
      ["another member's replica as itself", (x: Awaited<ReturnType<typeof group>>, v: { [r: string]: number }) => next(v, x.b.device.id, 'm1')],
      ['a replica bound to nobody', (_: Awaited<ReturnType<typeof group>>, v: { [r: string]: number }) => next(v, 'f'.repeat(32), 'm1')],
    ])('refuses a record from %s, storing nothing of the chunk', async (_, forge) => {
      const x = await group()
      const before = x.server.rows()
      const r = await offer(x.server, x.a.device, 'm1', (v) => [next(v, x.a.device.id, 'm1'), forge(x, { ...v, [x.a.device.id]: seqOf(v, x.a.device.id) + 1 })])
      refused(r.socket, 'unauthorized')
      expect(x.server.rows()).toEqual(before)
      const late = await Client.join(x.server, { member: 'm2' })
      x.server.flush()
      // Plus only the invite late redeemed.
      expect(late.set.size).toBe(before.length + 1)
    })

    it("skips, rather than refuses, another member's record it already holds", async () => {
      const { server: s, a, b } = await group()
      const held = b.set.records().find((r) => r.dot.replica === b.device.id)
      if (held === undefined) throw new Error('no record')
      const r = await raw(s, {}, { as: a.device, member: 'm1' })
      r.say({ t: 'records', records: [held] })
      expect(r.socket.closed).toBeUndefined()
      expect(r.frames().at(-1)?.t).toBe('ack')
    })

    it('still checks authorship after the object sleeps', async () => {
      const { server: s, a, b } = await group()
      const r = await raw(s, vectorOf(s), { as: a.device, member: 'm1' })
      s.hibernate()
      r.say({ t: 'records', records: [next(vectorOf(s), b.device.id, 'm2')] })
      refused(r.socket, 'unauthorized')
    })

    it('refuses a forged record from a live client and relays nothing of it', async () => {
      const { server: s, a, b } = await group()
      const before = b.set.size
      a.socket.onSend = () => undefined
      await s.relay.message(a.socket, JSON.stringify({ t: 'records', records: [next(vectorOf(s), b.device.id, 'm2')] }))
      refused(a.socket, 'unauthorized')
      s.flush()
      expect(b.set.size).toBe(before)
    })
  })

  describe('invite redemption (ADR-0007, ADR-0019)', () => {
    const redeemed = (socket: FakeSocket) => expect(kinds(socket)).toEqual(['challenge', 'joined', 'ready'])

    it("binds a device to the invite's member, says which, then starts its session", async () => {
      const { server, a } = await busy()
      const token = newToken()
      a.write(inviteFor('m2', token))
      server.flush()
      const b = await device()
      const socket = open(server)
      await redeem(server, socket, b, token)
      redeemed(socket)
      expect(socket.frames()[1]).toEqual({ t: 'joined', member: 'm2' })
      expect(server.devices()).toContainEqual({ id: b.id, member: 'm2' })
    })

    it('then admits that device by plain auth, and accepts its records as that member', async () => {
      const { server } = await busy()
      const b = await Client.join(server, { member: 'm2' })
      const record = b.write()
      server.flush()
      expect(b.closes).toEqual([])
      expect(server.inviter?.set.get(record.dot)).toEqual(record)
      server.restart()
      const again = open(server)
      await authenticate(server, again, b.device, 'm2')
      expect(kinds(again)).toEqual(['challenge', 'ready'])
    })

    it('answers not-known for a token it has not learned, binding nothing and sending nothing', async () => {
      const { server } = await busy()
      const socket = open(server)
      await redeem(server, socket, await device(), newToken())
      refused(socket, 'not-known')
      expect(kinds(socket)).toEqual(['challenge'])
      expect(server.devices()).toHaveLength(1)
    })

    it('answers not-known on a group nobody has registered', async () => {
      const server = await Server.create()
      const socket = open(server)
      await redeem(server, socket, await device(), newToken())
      refused(socket, 'not-known')
      expect(server.devices()).toEqual([])
    })

    it('answers not-known for an invite written but not yet synced, and binds once it has', async () => {
      const { server, a } = await busy()
      const token = newToken()
      a.write(inviteFor('m2', token))
      const b = await device()
      const early = open(server)
      await redeem(server, early, b, token)
      refused(early, 'not-known')
      server.flush()
      const later = open(server)
      await redeem(server, later, b, token)
      redeemed(later)
    })

    it('refuses with expired once the TTL has passed since it learned the invite', async () => {
      const { server } = await busy()
      const first = invite(server, 'm2')
      const second = invite(server, 'm3')
      server.clock += INVITE_TTL_MS - 1
      const inTime = open(server)
      await redeem(server, inTime, await device(), first)
      redeemed(inTime)
      server.clock += 1
      const late = open(server)
      const c = await device()
      await redeem(server, late, c, second)
      refused(late, 'expired')
      expect(kinds(late)).toEqual(['challenge'])
      expect(server.devices().map((d) => d.id)).not.toContain(c.id)
    })

    it("counts from when it learned the invite, not the record's wall clock, across a restart", async () => {
      const { server } = await busy()
      // The record says wall 0; the server learns it ten TTLs later.
      server.clock = 10 * INVITE_TTL_MS
      const first = invite(server, 'm2')
      const second = invite(server, 'm3')
      server.restart()
      server.clock += INVITE_TTL_MS - 1
      const inTime = open(server)
      await redeem(server, inTime, await device(), first)
      redeemed(inTime)
      server.clock += 1
      const late = open(server)
      await redeem(server, late, await device(), second)
      refused(late, 'expired')
    })

    it('keeps when it first learned a hash, if another record repeats it later', async () => {
      const { server, a } = await busy()
      const token = invite(server, 'm2')
      server.clock += INVITE_TTL_MS
      a.write(inviteFor('m2', token))
      server.flush()
      const socket = open(server)
      await redeem(server, socket, await device(), token)
      refused(socket, 'expired')
    })

    it('stores a malformed invite.create but learns nothing from it (I11)', async () => {
      const { server, a } = await busy()
      const token = newToken()
      const hash = tokenHashOf(token)
      for (const body of [
        { type: 'invite.create', memberId: 'm2', tokenHash: hash.toUpperCase() },
        { type: 'invite.create', memberId: 'm2', tokenHash: hash.slice(2) },
        { type: 'invite.create', memberId: 'm 2', tokenHash: hash },
        { type: 'invite.create', tokenHash: hash },
      ])
        a.write(body)
      server.flush()
      expect(server.rows()).toHaveLength(8)
      const socket = open(server)
      await redeem(server, socket, await device(), token)
      refused(socket, 'not-known')
    })

    it('refuses a signature over another nonce or token, by another key, or made for auth', async () => {
      const { server } = await busy()
      const token = invite(server, 'm2')
      const b = await device()
      const mallory = await device()
      const forgeries: ((socket: FakeSocket) => Promise<string>)[] = [
        () => answerInvite(b.signer, toBase64Url(new Uint8Array(16).fill(9)), token),
        async (s) => JSON.stringify({ ...JSON.parse(await answerInvite(b.signer, nonceOf(s), newToken())), token }),
        async (s) => JSON.stringify({ ...JSON.parse(await answerInvite(mallory.signer, nonceOf(s), token)), publicKey: b.key }),
        async (s) => {
          const auth = JSON.parse(await answerChallenge(b.signer, nonceOf(s), token))
          return JSON.stringify({ t: 'redeem', publicKey: auth.publicKey, token, signature: auth.signature })
        },
      ]
      for (const forge of forgeries) {
        const socket = open(server)
        await server.relay.message(socket, await forge(socket))
        refused(socket, 'unauthorized')
        expect(kinds(socket)).toEqual(['challenge'])
      }
      expect(server.devices()).toHaveLength(1)
    })

    it('refuses a device bound to another member, and leaves its binding as it was', async () => {
      const { server, a } = await busy()
      const token = invite(server, 'm2')
      const socket = open(server)
      await redeem(server, socket, a.device, token)
      refused(socket, 'unauthorized')
      expect(server.devices()).toEqual([{ id: a.device.id, member: a.member }])
    })

    it("admits a device already bound to the invite's member", async () => {
      const { server, a } = await busy()
      const socket = open(server)
      await redeem(server, socket, a.device, invite(server, a.member))
      redeemed(socket)
      expect(server.devices()).toHaveLength(1)
    })

    it('keeps admitting a device that redeemed in time once its link expires; the expired link binds nobody new, not even another phone of the same member', async () => {
      const { server } = await busy()
      const token = invite(server, 'm2')
      const b = await device()
      await redeem(server, open(server), b, token)
      server.clock += INVITE_TTL_MS
      const auth = open(server)
      await authenticate(server, auth, b, 'm2')
      expect(kinds(auth)).toEqual(['challenge', 'ready'])
      for (const as of [b, await device()]) {
        const socket = open(server)
        await redeem(server, socket, as, token)
        refused(socket, 'expired')
        expect(kinds(socket)).toEqual(['challenge'])
      }
      expect(server.devices().filter((d) => d.member === 'm2')).toEqual([{ id: b.id, member: 'm2' }])
    })

    it('expires by its own clock across a sleep, with the socket challenged before the deadline', async () => {
      const { server } = await busy()
      const token = invite(server, 'm2')
      server.clock += INVITE_TTL_MS - 1
      const socket = open(server)
      server.hibernate()
      server.clock += 1
      await redeem(server, socket, await device(), token)
      refused(socket, 'expired')
    })

    // Recovery is social (ADR-0007): the phone is gone with its key; someone else re-invites.
    it('recovers a member whose only phone is gone: a fresh invite from another member binds a new key to the same member, which receives everything that had synced and writes as that member', async () => {
      const server = await Server.create()
      const maya = await Client.join(server, { member: 'maya' })
      const theo = await Client.join(server, { member: 'theo' })
      maya.write()
      theo.write()
      const lost = theo.write()
      server.flush()
      // Theo's phone is wiped: its socket goes, its key with it.
      server.relay.closed(theo.socket)
      theo.socket.closed = { code: 1006, reason: '' }
      const old = server.inviter?.set.vector()
      server.inviter = maya
      const fresh = await Client.join(server, { member: 'theo' })
      server.flush()
      expect(fresh.socket.frames()[1]).toEqual({ t: 'joined', member: 'theo' })
      expect(fresh.device.id).not.toBe(theo.device.id)
      expect(fresh.set.get(lost.dot)).toEqual(lost)
      for (const [replica, seq] of Object.entries(old ?? {})) expect(seqOf(fresh.set.vector(), replica)).toBeGreaterThanOrEqual(seq)
      const after = fresh.write()
      server.flush()
      expect(fresh.closes).toEqual([])
      expect(maya.set.get(after.dot)?.author).toBe('theo')
      expect(server.devices().filter((d) => d.member === 'theo').map((d) => d.id).sort()).toEqual([theo.device.id, fresh.device.id].sort())
    })

    it('redeems across a sleep mid-challenge, and the binding survives a restart', async () => {
      const { server } = await busy()
      const token = invite(server, 'm2')
      const b = await device()
      const socket = open(server)
      server.hibernate()
      await redeem(server, socket, b, token)
      redeemed(socket)
      server.restart()
      expect(server.devices()).toContainEqual({ id: b.id, member: 'm2' })
    })
  })

  describe('removing a phone and revoking an invite (I12, I13, ADR-0022)', () => {
    // m1 on two phones, a and a2; m2 on b.
    const phones = async () => {
      const server = await Server.create()
      const a = await Client.join(server, { member: 'm1' })
      const a2 = await Client.join(server, { member: 'm1' })
      const b = await Client.join(server, { member: 'm2' })
      a2.write()
      server.flush()
      return { server, a, a2, b }
    }
    const revoke = (d: Device): Record['body'] => ({ type: 'device.revoke', deviceId: d.id })
    const revokeInvite = (token: string): Record['body'] => ({ type: 'invite.revoke', tokenHash: tokenHashOf(token) })

    it("closes a phone's socket with revoked once another phone of its member removes it, and keeps what it synced", async () => {
      const { server, a, a2, b } = await phones()
      const synced = a2.set.records().filter((r) => r.dot.replica === a2.device.id)
      const record = a.write(revoke(a2.device))
      server.flush()
      refused(a2.socket, 'revoked')
      expect(a2.closes).toEqual(['revoked'])
      expect(a2.set.get(record.dot)).toBeUndefined()
      expect(b.set.get(record.dot)).toEqual(record)
      expect(server.devices().map((d) => d.id)).not.toContain(a2.device.id)
      for (const r of synced) expect(b.set.get(r.dot)).toEqual(r)
      expect(a.closes).toEqual([])
      expect(b.closes).toEqual([])
    })

    it('refuses the removed key for good: its auth, a fresh invite and its unsynced records', async () => {
      const { server, a, a2 } = await phones()
      const unsynced = write(a2.set, a2.device.id, 'm1')
      a.write(revoke(a2.device))
      server.flush()
      const auth = open(server)
      await authenticate(server, auth, a2.device, 'm1')
      refused(auth, 'revoked')
      expect(kinds(auth)).toEqual(['challenge'])
      const again = open(server)
      await redeem(server, again, a2.device, invite(server, 'm1'))
      refused(again, 'revoked')
      expect(kinds(again)).toEqual(['challenge'])
      // Carried by a phone of the same member, it still fails I13.
      const before = server.rows()
      const r = await raw(server, vectorOf(server), { as: a.device, member: 'm1' })
      r.say({ t: 'records', records: [unsynced] })
      refused(r.socket, 'unauthorized')
      expect(server.rows()).toEqual(before)
      server.restart()
      const late = open(server)
      await authenticate(server, late, a2.device, 'm1')
      refused(late, 'revoked')
    })

    it('lets a phone remove itself, and closes it after storing the removal', async () => {
      const { server, a, a2 } = await phones()
      const record = a2.write(revoke(a2.device))
      server.flush()
      refused(a2.socket, 'revoked')
      expect(a.set.get(record.dot)).toEqual(record)
    })

    // Stored, not acted on (I11).
    it("stores a removal by another member, of a device nobody bound, or of the wrong shape, and acts on none", async () => {
      const { server, a, a2, b } = await phones()
      b.write(revoke(a2.device))
      a.write({ type: 'device.revoke', deviceId: 'f'.repeat(32) })
      a.write({ type: 'device.revoke', deviceId: a2.device.id, extra: 1 })
      a.write({ type: 'device.revoke', deviceId: a2.device.id.toUpperCase() })
      server.flush()
      expect(a2.closes).toEqual([])
      expect(server.devices().map((d) => d.id)).toContain(a2.device.id)
      expect([...server.sql.exec('SELECT json FROM records')].filter((r) => String(r.json).includes('device.revoke'))).toHaveLength(4)
      const socket = open(server)
      await authenticate(server, socket, a2.device, 'm1')
      expect(kinds(socket)).toEqual(['challenge', 'ready'])
    })

    it('closes a removed phone whose socket outlived the object', async () => {
      const { server, a2 } = await phones()
      server.sql.exec('INSERT INTO revoked_devices (id) VALUES (?)', a2.device.id)
      server.sql.exec('DELETE FROM devices WHERE id = ?', a2.device.id)
      server.hibernate()
      a2.write()
      server.flush()
      refused(a2.socket, 'revoked')
    })

    // Said plainly, not as unknown (ADR-0022 amendment, owner 2026-12-05).
    it('answers cancelled for a link anyone revoked, across a restart, whichever reached it first, even once expired', async () => {
      const { server, b } = await phones()
      const token = invite(server, 'm3')
      b.write(revokeInvite(token))
      const early = newToken()
      b.write(revokeInvite(early))
      b.write(inviteFor('m3', early))
      server.flush()
      for (const t of [token, early]) {
        const socket = open(server)
        await redeem(server, socket, await device(), t)
        refused(socket, 'cancelled')
        expect(kinds(socket)).toEqual(['challenge'])
      }
      server.restart()
      server.clock += INVITE_TTL_MS
      const socket = open(server)
      await redeem(server, socket, await device(), token)
      refused(socket, 'cancelled')
      // A link nobody revoked is still only unknown.
      const unknown = open(server)
      await redeem(server, unknown, await device(), newToken())
      refused(unknown, 'not-known')
    })

    it('answers cancelled for a link a phone already joined through, and that phone keeps syncing', async () => {
      const { server, b } = await phones()
      const token = invite(server, 'm3')
      const joined = await Client.join(server, { member: 'm3', as: await device() })
      // Client.join redeemed a fresh link; this one is redeemed by hand to be the used one.
      const used = open(server)
      await redeem(server, used, joined.device, token)
      expect(kinds(used)).toEqual(['challenge', 'joined', 'ready'])
      b.write(revokeInvite(token))
      server.flush()
      const late = open(server)
      await redeem(server, late, await device(), token)
      refused(late, 'cancelled')
      expect(kinds(late)).toEqual(['challenge'])
      const auth = open(server)
      await authenticate(server, auth, joined.device, 'm3')
      expect(kinds(auth)).toEqual(['challenge', 'ready'])
      const record = joined.write()
      server.flush()
      expect(joined.closes).toEqual([])
      expect(b.set.get(record.dot)).toEqual(record)
    })

    it('stores a malformed invite.revoke and the link still works (I11)', async () => {
      const { server, b } = await phones()
      const token = invite(server, 'm3')
      b.write({ type: 'invite.revoke', tokenHash: tokenHashOf(token), extra: 1 })
      b.write({ type: 'invite.revoke', tokenHash: tokenHashOf(token).toUpperCase() })
      server.flush()
      const socket = open(server)
      await redeem(server, socket, await device(), token)
      expect(kinds(socket)).toEqual(['challenge', 'joined', 'ready'])
    })
  })
})
