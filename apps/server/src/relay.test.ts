import { answerChallenge, deviceIdOf, type Frame, fromBase64Url, groupIdOf, type Output, PROTOCOL, parseChallenge, type Record, RecordSet, type Received, type Signer, Session, seqOf, toBase64Url } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { nodeSql } from './node-sql.ts'
import { ATTACHMENT_BUDGET, AUTH_TIMEOUT_MS, CLOSE_CODE, GroupRelay, trimVector } from './relay.ts'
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
    return new GroupRelay(this.sql, () => [...this.sockets].filter((s) => s.closed === undefined), { chunk: 3, now: () => this.clock })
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

// A device running the core's client session over a fake socket. The group's creator
// registers by trust on first use; later ones are bound directly, as only invite
// redemption will do once it exists.
class Client {
  readonly set = new RecordSet()
  readonly session: Session
  readonly socket = new FakeSocket()
  readonly received: Record[] = []
  readonly closes: string[] = []
  readonly device: Device
  readonly member: string
  readonly #server: Server

  private constructor(server: Server, as: Device, member: string, chunk: number) {
    this.#server = server
    this.device = as
    this.member = member
    this.session = new Session('client', this.set, { chunk })
  }

  static async join(server: Server, options: { member?: string; chunk?: number; as?: Device } = {}): Promise<Client> {
    const empty = server.devices().length === 0
    const as = options.as ?? (empty && server.creator !== undefined ? server.creator.device : await device())
    const member = options.member ?? 'm1'
    if (!empty && !server.devices().some((d) => d.id === as.id)) server.relay.bind(as.id, as.key, member)
    const client = new Client(server, as, member, options.chunk ?? 3)
    const { socket } = client
    server.sockets.add(socket)
    server.relay.accept(socket, server.group)
    socket.onSend = (text) => server.queue.push(() => client.#run(client.session.frame(text)))
    socket.onClose = (reason) => server.queue.push(() => client.closes.push(reason))
    await authenticate(server, socket, as, member)
    return client
  }

  get name(): string {
    return this.device.id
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
const raw = async (server: Server, vector: { [replica: string]: number } = {}, options: { as?: Device; member?: string } = {}) => {
  const empty = server.devices().length === 0
  const as = options.as ?? (empty && server.creator !== undefined ? server.creator.device : await device())
  const member = options.member ?? 'm1'
  if (!empty && !server.devices().some((d) => d.id === as.id)) server.relay.bind(as.id, as.key, member)
  const socket = open(server)
  await authenticate(server, socket, as, member)
  const say = (frame: Frame | string) => server.relay.message(socket, typeof frame === 'string' ? frame : JSON.stringify(frame))
  await say({ t: 'hello', protocol: PROTOCOL, vector })
  const frames = () => socket.frames().filter((f) => (f.t as string) !== 'challenge')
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
    expect(a.set.vector()).toEqual({ [a.name]: 4, [b.name]: 5 })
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
    const late = await Client.join(server)
    server.flush()
    expect(late.set.vector()).toEqual(a.set.vector())
    expect(late.set.size).toBe(8)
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
    const late = await Client.join(server, { chunk: 100 })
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
    const late = await Client.join(server)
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
    r.say(text)
    refused(r, 'malformed')
    expect(server.rows()).toHaveLength(1)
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
    r.say({ t: 'records', records: [{ dot: { replica: r.device.id, seq: 2 }, deps: { [r.device.id]: 1 }, author: r.member, wall: 0, body: { type: 't' } }] })
    refused(r, 'declined')
    expect(server.rows()).toHaveLength(1)
  })

  it('closes with declined on a record whose deps it does not hold, storing nothing', async () => {
    const { server } = await held()
    const r = await raw(server)
    r.say({ t: 'records', records: [{ dot: { replica: r.device.id, seq: 1 }, deps: { y: 1 }, author: r.member, wall: 0, body: { type: 't' } }] })
    refused(r, 'declined')
    expect(server.rows()).toHaveLength(1)
  })

  it('keeps the records of a chunk that came before the one it declined', async () => {
    const { server, a } = await held()
    const r = await raw(server, { [a.name]: 1 })
    const z = r.device.id
    const ok: Record = { dot: { replica: z, seq: 1 }, deps: { [a.name]: 1 }, author: r.member, wall: 0, body: { type: 't' } }
    const gap: Record = { dot: { replica: z, seq: 3 }, deps: { [z]: 2 }, author: r.member, wall: 0, body: { type: 't' } }
    r.say({ t: 'records', records: [ok, gap] })
    refused(r, 'declined')
    expect(server.rows().map((row) => `${row.replica}:${row.seq}`)).toEqual([`${a.name}:1`, `${z}:1`])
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
    const late = await Client.join(server)
    server.flush()
    expect(late.set.records()).toEqual([mine])
  })

  it('closes with protocol on an older hello, before sending any record', async () => {
    const { server, a } = await held()
    const socket = open(server)
    await authenticate(server, socket, a.device, a.member)
    server.relay.message(socket, JSON.stringify({ t: 'hello', protocol: PROTOCOL - 1, vector: {} }))
    expect(socket.frames().map((f) => f.t)).toEqual(['challenge', 'ready'])
    expect(socket.closed).toEqual({ code: CLOSE_CODE, reason: 'protocol' })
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
      server.relay.bind(a2.id, a2.key, 'm1')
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
      expect(late.set.size).toBe(before.length)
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

  describe('bind', () => {
    it('refuses to move a bound device to another member', async () => {
      const { server, a } = await busy()
      expect(() => server.relay.bind(a.device.id, a.device.key, 'someone-else')).toThrow(/bound/)
      expect(() => server.relay.bind(a.device.id, a.device.key, a.member)).not.toThrow()
    })

    it('refuses a key whose device id is not the one given', async () => {
      const { server, a } = await busy()
      expect(() => server.relay.bind('f'.repeat(32), a.device.key, 'm1')).toThrow(/device id/)
    })
  })
})
