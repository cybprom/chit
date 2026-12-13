import { describe, expect, it } from 'vitest'
import { seqOf, type VersionVector } from './clock.ts'
import type { Record } from './record.ts'
import { RecordSet } from './set.ts'
import { type Frame, MIN_PROTOCOL, type Output, PROTOCOL, type Received, Session } from './sync.ts'

const write = (set: RecordSet, replica: string): Record => {
  const record: Record = {
    dot: { replica, seq: seqOf(set.vector(), replica) + 1 },
    deps: set.vector(),
    author: `member-${replica}`,
    wall: 0,
    body: { type: 'test.note' },
  }
  expect(set.ingest(record)).toBe('added')
  return record
}

const text = (frame: Frame): string => JSON.stringify(frame)

const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

const sent = (out: readonly Output[]): Frame[] => out.flatMap((o) => (o.kind === 'send' ? [JSON.parse(o.text) as Frame] : []))
const closed = (out: readonly Output[]) => out.find((o) => o.kind === 'close')
const receives = (out: readonly Output[]): (readonly Record[])[] => out.flatMap((o) => (o.kind === 'receive' ? [o.records] : []))

// Applies a receive effect to a set the way a Replica does: all or nothing for a mismatch.
const apply = (set: RecordSet, records: readonly Record[]): Received => {
  const results = set.preview(records)
  if (results.includes('mismatch')) return 'mismatch'
  records.forEach((record, i) => {
    if (results[i] === 'added') set.ingest(record)
  })
  return results.some((r) => r === 'gap' || r === 'missing-deps') ? 'declined' : 'ok'
}

// Two sessions joined by a perfect wire, stepped until quiet.
const pair = (clientSet: RecordSet, serverSet: RecordSet, chunk = 3, replica?: string) => {
  const client = new Session('client', clientSet, replica === undefined ? { chunk } : { chunk, replica })
  const server = new Session('server', serverSet, { chunk })
  const log: { from: 'client' | 'server'; frame: Frame }[] = []
  const closes: string[] = []
  const run = (from: Session, to: Session, set: RecordSet, out: readonly Output[]): void => {
    const name = from === client ? 'client' : 'server'
    for (const o of out) {
      if (o.kind === 'send') {
        log.push({ from: name, frame: JSON.parse(o.text) })
        run(to, from, to === client ? clientSet : serverSet, to.frame(o.text))
      } else if (o.kind === 'receive') {
        const result = apply(set, o.records)
        run(from, to, set, [...from.received(result), ...from.grew()])
        // A server relays what it took to everyone else; here there is no one else.
      } else closes.push(`${name}:${o.reason}`)
    }
  }
  return {
    client,
    server,
    log,
    closes,
    open: () => {
      run(client, server, clientSet, client.open())
      run(server, client, serverSet, server.open())
    },
    clientWrote: () => run(client, server, clientSet, client.grew()),
    serverWrote: () => run(server, client, serverSet, server.grew()),
  }
}

describe('a session between two correct parties', () => {
  it('opens with ready from the server and hello with the protocol number from the client', () => {
    const client = new Session('client', new RecordSet())
    const server = new Session('server', new RecordSet())
    expect(client.open()).toEqual([])
    const ready = sent(server.open())
    expect(ready).toEqual([{ t: 'ready', vector: {} }])
    const hello = sent(client.frame(text({ t: 'ready', vector: {} })))
    expect(hello).toEqual([{ t: 'hello', protocol: PROTOCOL, vector: {}, common: {}, digest: EMPTY }])
  })

  it('makes both sides hold the same records', () => {
    const a = new RecordSet()
    const s = new RecordSet()
    for (let i = 0; i < 7; i++) write(a, 'a')
    for (let i = 0; i < 5; i++) write(s, 'b')
    const p = pair(a, s)
    p.open()
    expect(p.closes).toEqual([])
    expect(a.records()).toEqual(s.records())
    expect(p.client.phase).toBe('live')
    expect(p.server.phase).toBe('live')
    expect(p.client.awaiting()).toBe(false)
    expect(p.server.awaiting()).toBe(false)
  })

  it('cuts catch-up into chunks and sends the next only after the last is acknowledged', () => {
    const a = new RecordSet()
    for (let i = 0; i < 10; i++) write(a, 'a')
    const p = pair(a, new RecordSet(), 3)
    p.open()
    const fromClient = p.log.filter((x) => x.from === 'client').map((x) => x.frame.t)
    expect(fromClient).toEqual(['hello', 'records', 'records', 'records', 'records'])
    const sizes = p.log.flatMap((x) => (x.frame.t === 'records' ? [x.frame.records.length] : []))
    expect(sizes).toEqual([3, 3, 3, 1])
    // Between two records frames from the client there is always an ack from the server.
    const order = p.log.map((x) => `${x.from}:${x.frame.t}`)
    for (let i = 0; i < order.length; i++) {
      if (order[i] !== 'client:records') continue
      const nextRecords = order.indexOf('client:records', i + 1)
      if (nextRecords > 0) expect(order.slice(i + 1, nextRecords)).toContain('server:ack')
    }
  })

  it('sends a record written while live, and nothing when there is nothing new', () => {
    const a = new RecordSet()
    const s = new RecordSet()
    const p = pair(a, s)
    p.open()
    const before = p.log.length
    p.clientWrote()
    expect(p.log.length).toBe(before)
    write(a, 'a')
    p.clientWrote()
    expect(s.records()).toEqual(a.records())
    write(s, 'b')
    p.serverWrote()
    expect(a.records()).toEqual(s.records())
  })

  it('does not send back what it received', () => {
    const a = new RecordSet()
    const s = new RecordSet()
    for (let i = 0; i < 4; i++) write(s, 'b')
    const p = pair(a, s)
    p.open()
    p.clientWrote()
    const fromClient = p.log.filter((x) => x.from === 'client' && x.frame.t === 'records')
    expect(fromClient).toEqual([])
  })

  it('keeps one chunk in flight while new records arrive, then sends them together', () => {
    const a = new RecordSet()
    const client = new Session('client', a, { chunk: 10 })
    client.open()
    client.frame(text({ t: 'ready', vector: {} }))
    client.frame(text({ t: 'ack', vector: {} }))
    write(a, 'a')
    expect(sent(client.grew()).map((f) => f.t)).toEqual(['records'])
    write(a, 'a')
    write(a, 'a')
    expect(client.grew()).toEqual([])
    expect(client.awaiting()).toBe(true)
    const next = sent(client.frame(text({ t: 'ack', vector: { a: 1 } })))
    expect(next).toEqual([{ t: 'records', records: a.records().slice(1) }])
  })
})

describe('the peer vector', () => {
  it('only grows: a stale ack does not cause a resend', () => {
    const a = new RecordSet()
    for (let i = 0; i < 2; i++) write(a, 'a')
    const client = new Session('client', a, { chunk: 10 })
    client.open()
    client.frame(text({ t: 'ready', vector: {} }))
    client.frame(text({ t: 'ack', vector: { a: 2 } }))
    expect(client.peer()).toEqual({ a: 2 })
    expect(client.frame(text({ t: 'ack', vector: {} }))).toEqual([])
    expect(client.frame(text({ t: 'ack', vector: { a: 1 } }))).toEqual([])
    expect(client.peer()).toEqual({ a: 2 })
  })

  it('counts records received from the peer as held by it', () => {
    const s = new RecordSet()
    const b1 = write(s, 'b')
    const client = new Session('client', new RecordSet())
    client.open()
    client.frame(text({ t: 'ready', vector: {} }))
    client.frame(text({ t: 'records', records: [b1] }))
    expect(client.peer()).toEqual({ b: 1 })
  })
})

describe('receiving', () => {
  const live = (set = new RecordSet()) => {
    const client = new Session('client', set)
    client.open()
    client.frame(text({ t: 'ready', vector: {} }))
    client.frame(text({ t: 'ack', vector: {} }))
    return client
  }

  it('asks for the records to be stored and acknowledges only after it hears they were', () => {
    const s = new RecordSet()
    const b1 = write(s, 'b')
    const set = new RecordSet()
    const client = live(set)
    const out = client.frame(text({ t: 'records', records: [b1] }))
    expect(receives(out)).toEqual([[b1]])
    expect(sent(out)).toEqual([])
    set.ingest(b1)
    expect(sent(client.received('ok'))).toEqual([{ t: 'ack', vector: { b: 1 } }])
  })

  it('acknowledges a duplicate chunk again rather than failing', () => {
    const s = new RecordSet()
    const b1 = write(s, 'b')
    const set = new RecordSet()
    set.ingest(b1)
    const client = live(set)
    client.frame(text({ t: 'records', records: [b1] }))
    expect(sent(client.received('ok'))).toEqual([{ t: 'ack', vector: { b: 1 } }])
  })

  it('closes with declined when a chunk leaves a record out (I17)', () => {
    const client = live()
    client.frame(text({ t: 'records', records: [] }))
    expect(closed(client.received('declined'))).toEqual({ kind: 'close', reason: 'declined' })
    expect(client.phase).toBe('closed')
  })

  it('closes with mismatch and does nothing more', () => {
    const client = live()
    client.frame(text({ t: 'records', records: [] }))
    expect(closed(client.received('mismatch'))).toEqual({ kind: 'close', reason: 'mismatch' })
    expect(client.frame(text({ t: 'ack', vector: {} }))).toEqual([])
    expect(client.grew()).toEqual([])
  })
})

describe('frames it cannot accept', () => {
  const vector: VersionVector = {}
  const ready = () => {
    const client = new Session('client', new RecordSet())
    client.open()
    return client
  }

  it.each([
    ['not JSON', '{'],
    ['an unknown frame', text({ t: 'hello', protocol: 1, vector }).replace('hello', 'shout')],
    ['an extra field', JSON.stringify({ t: 'ack', vector, extra: 1 })],
    ['a vector with a zero', JSON.stringify({ t: 'ack', vector: { a: 0 } })],
    ['a vector that is an array', JSON.stringify({ t: 'ack', vector: [] })],
    ['a record with a bad envelope', JSON.stringify({ t: 'records', records: [{ dot: { replica: 'a', seq: 1 } }] })],
    ['records that are not a list', JSON.stringify({ t: 'records', records: {} })],
  ])('closes with malformed on %s', (_, frame) => {
    const client = ready()
    client.frame(text({ t: 'ready', vector }))
    expect(closed(client.frame(frame))).toEqual({ kind: 'close', reason: 'malformed' })
  })

  it('closes with malformed on records or an ack before the handshake', () => {
    expect(closed(ready().frame(text({ t: 'records', records: [] })))).toEqual({ kind: 'close', reason: 'malformed' })
    expect(closed(ready().frame(text({ t: 'ack', vector })))).toEqual({ kind: 'close', reason: 'malformed' })
    const server = new Session('server', new RecordSet())
    server.open()
    expect(closed(server.frame(text({ t: 'records', records: [] })))).toEqual({ kind: 'close', reason: 'malformed' })
  })

  it('closes with malformed on a frame that belongs to the other role', () => {
    const server = new Session('server', new RecordSet())
    server.open()
    expect(closed(server.frame(text({ t: 'ready', vector })))).toEqual({ kind: 'close', reason: 'malformed' })
    expect(closed(ready().frame(text({ t: 'hello', protocol: PROTOCOL, vector })))).toEqual({ kind: 'close', reason: 'malformed' })
  })

  it('ignores a repeated ready or hello', () => {
    const client = ready()
    client.frame(text({ t: 'ready', vector }))
    expect(client.frame(text({ t: 'ready', vector }))).toEqual([])
    const server = new Session('server', new RecordSet())
    server.open()
    server.frame(text({ t: 'hello', protocol: PROTOCOL, vector }))
    expect(server.frame(text({ t: 'hello', protocol: PROTOCOL, vector }))).toEqual([])
  })

  it('refuses a hello with an older protocol before sending any record (ADR-0009)', () => {
    const s = new RecordSet()
    write(s, 'b')
    const server = new Session('server', s)
    server.open()
    const out = server.frame(text({ t: 'hello', protocol: MIN_PROTOCOL - 1, vector }))
    expect(sent(out)).toEqual([])
    expect(closed(out)).toEqual({ kind: 'close', reason: 'protocol' })
  })

  it('accepts every protocol from the oldest it still serves, and says which the peer spoke', () => {
    expect(MIN_PROTOCOL).toBeLessThan(PROTOCOL)
    for (const protocol of [MIN_PROTOCOL, PROTOCOL, PROTOCOL + 1]) {
      const server = new Session('server', new RecordSet())
      server.open()
      expect(server.peerProtocol()).toBeUndefined()
      expect(closed(server.frame(text({ t: 'hello', protocol, vector: {} })))).toBeUndefined()
      expect(server.peerProtocol()).toBe(protocol)
    }
  })
})

// Two devices with one replica id hold different records under one dot (ADR-0009, fourth
// amendment).
describe('the digest in hello', () => {
  const record = (replica: string, seq: number, note: string, deps: VersionVector = {}): Record => ({ dot: { replica, seq }, deps, author: 'm', wall: 0, body: { type: 'test.note', note } })
  const setOf = (...records: Record[]): RecordSet => {
    const set = new RecordSet()
    for (const r of records) expect(set.ingest(r)).toBe('added')
    return set
  }
  const helloFrom = (client: Session, ready: VersionVector) => {
    client.open()
    const [hello] = sent(client.frame(text({ t: 'ready', vector: ready })))
    if (hello?.t !== 'hello') throw new Error('no hello')
    return hello
  }

  it('covers what both sides hold: the meet of its own vector and the one ready named', () => {
    const own = setOf(record('a', 1, 'x'), record('a', 2, 'y'), record('b', 1, 'z'))
    const hello = helloFrom(new Session('client', own), { a: 1, c: 4 })
    expect(hello).toEqual({ t: 'hello', protocol: PROTOCOL, vector: { a: 2, b: 1 }, common: { a: 1 }, digest: own.digest({ a: 1 }) })
  })

  it('covers only its own replica when it says which it writes as, as the driver does', () => {
    const own = setOf(record('a', 1, 'x'), record('a', 2, 'y'), record('b', 1, 'z'))
    expect(helloFrom(new Session('client', own, { replica: 'a' }), { a: 1, b: 1 })).toMatchObject({ common: { a: 1 }, digest: own.digest({ a: 1 }) })
    expect(helloFrom(new Session('client', own, { replica: 'c' }), { a: 1, b: 1 })).toMatchObject({ common: {}, digest: EMPTY })
    // Another replica's records are not compared: the cost stays with what this device wrote.
    const p = pair(setOf(record('a', 1, 'x'), record('b', 1, 'other')), setOf(record('a', 1, 'x'), record('b', 1, 'z')), 3, 'a')
    p.open()
    expect(p.closes).toEqual([])
    expect(p.log.find((l) => l.frame.t === 'hello')?.frame).toMatchObject({ common: { a: 1 } })
  })

  it('two replicas with one replica id write different records, then both sync; the second is stopped with mismatch at hello, on both ends', () => {
    const server = new RecordSet()
    const first = setOf(record('r', 1, 'first'))
    const second = setOf(record('r', 1, 'second'))
    const one = pair(first, server)
    one.open()
    expect(one.closes).toEqual([])
    expect(server.get({ replica: 'r', seq: 1 })).toEqual(first.get({ replica: 'r', seq: 1 }))
    // Equal vectors, so no record is ever offered: only the digest can tell.
    const two = pair(second, server)
    two.open()
    expect(two.closes).toEqual(['server:mismatch'])
    expect(two.server.phase).toBe('closed')
    expect(two.log.filter((l) => l.frame.t === 'records')).toEqual([])
    expect(server.get({ replica: 'r', seq: 1 })).toEqual(first.get({ replica: 'r', seq: 1 }))
    // The first syncs again unhindered.
    const again = pair(first, server)
    again.open()
    expect(again.closes).toEqual([])
  })

  it.each([
    ['the client is ahead', [record('r', 1, 'theirs')], [record('r', 1, 'mine'), record('r', 2, 'more', { r: 1 })]],
    ['the server is ahead', [record('r', 1, 'theirs'), record('r', 2, 'more', { r: 1 })], [record('r', 1, 'mine')]],
    ['another replica differs too', [record('r', 1, 'theirs'), record('q', 1, 'q')], [record('r', 1, 'mine'), record('q', 1, 'q'), record('q', 2, 'q2', { q: 1 })]],
  ])('stops with mismatch when %s, before the server stores or sends a record', (_, held, mine) => {
    const server = setOf(...held)
    const before = server.records()
    const p = pair(setOf(...mine), server)
    p.open()
    expect(p.closes).toEqual(['server:mismatch'])
    expect(p.log.filter((l) => l.from === 'server' && l.frame.t === 'records')).toEqual([])
    expect(server.records()).toEqual(before)
  })

  it('lets a session through when only records outside the common part differ', () => {
    const server = setOf(record('a', 1, 'x'))
    const client = setOf(record('a', 1, 'x'), record('b', 1, 'y'))
    const p = pair(client, server)
    p.open()
    expect(p.closes).toEqual([])
    expect(server.vector()).toEqual({ a: 1, b: 1 })
  })

  it('does not check a hello that carries no digest, as protocol 2 sent', () => {
    const server = new Session('server', setOf(record('r', 1, 'theirs')))
    server.open()
    expect(closed(server.frame(text({ t: 'hello', protocol: 2, vector: { r: 1 } })))).toBeUndefined()
  })

  it.each([
    ['a digest without common', { t: 'hello', protocol: PROTOCOL, vector: {}, digest: EMPTY }],
    ['common without a digest', { t: 'hello', protocol: PROTOCOL, vector: {}, common: {} }],
    ['a digest in capitals', { t: 'hello', protocol: PROTOCOL, vector: {}, common: {}, digest: EMPTY.toUpperCase() }],
    ['a digest one digit short', { t: 'hello', protocol: PROTOCOL, vector: {}, common: {}, digest: EMPTY.slice(1) }],
    ['common beyond its own vector', { t: 'hello', protocol: PROTOCOL, vector: {}, common: { r: 1 }, digest: EMPTY }],
    ['common beyond what the server holds', { t: 'hello', protocol: PROTOCOL, vector: { r: 2 }, common: { r: 2 }, digest: EMPTY }],
  ])('closes with malformed on a hello with %s', (_, hello) => {
    const server = new Session('server', setOf(record('r', 1, 'theirs')))
    server.open()
    expect(closed(server.frame(JSON.stringify(hello)))).toEqual({ kind: 'close', reason: 'malformed' })
  })
})

describe('awaiting', () => {
  it('is true from open until the handshake is confirmed', () => {
    const client = new Session('client', new RecordSet())
    client.open()
    expect(client.awaiting()).toBe(true)
    client.frame(text({ t: 'ready', vector: {} }))
    expect(client.awaiting()).toBe(true)
    client.frame(text({ t: 'ack', vector: {} }))
    expect(client.awaiting()).toBe(false)
    const server = new Session('server', new RecordSet())
    server.open()
    expect(server.awaiting()).toBe(true)
    server.frame(text({ t: 'hello', protocol: PROTOCOL, vector: {} }))
    expect(server.awaiting()).toBe(false)
  })

  it('is true while the peer is known to hold records this side lacks', () => {
    const client = new Session('client', new RecordSet())
    client.open()
    client.frame(text({ t: 'ready', vector: { b: 2 } }))
    client.frame(text({ t: 'ack', vector: { b: 2 } }))
    expect(client.awaiting()).toBe(true)
    expect(client.phase).toBe('catching-up')
  })

  it('is false once closed', () => {
    const client = new Session('client', new RecordSet())
    client.open()
    client.frame('{')
    expect(client.awaiting()).toBe(false)
  })
})

describe('phase', () => {
  it('goes from handshake to catching-up to live, and stays live', () => {
    const a = new RecordSet()
    write(a, 'a')
    const client = new Session('client', a)
    expect(client.phase).toBe('handshake')
    client.open()
    client.frame(text({ t: 'ready', vector: {} }))
    expect(client.phase).toBe('handshake')
    client.frame(text({ t: 'ack', vector: {} }))
    expect(client.phase).toBe('catching-up')
    client.frame(text({ t: 'ack', vector: { a: 1 } }))
    expect(client.phase).toBe('live')
    write(a, 'a')
    client.grew()
    expect(client.awaiting()).toBe(true)
    expect(client.phase).toBe('live')
  })
})

describe('progress', () => {
  it('is unknown until the peer says what it holds', () => {
    const client = new Session('client', new RecordSet())
    client.open()
    expect(client.progress()).toBeUndefined()
  })

  it('counts the records each side lacked when the session began, both ways', () => {
    const a = new RecordSet()
    const s = new RecordSet()
    for (let i = 0; i < 3; i++) write(a, 'a')
    for (let i = 0; i < 4; i++) write(s, 'b')
    const client = new Session('client', a)
    client.open()
    client.frame(text({ t: 'ready', vector: s.vector() }))
    expect(client.progress()).toEqual({ done: 0, total: 7 })
  })

  it('counts a received record once it is stored, and a sent one once it is acknowledged', () => {
    const a = new RecordSet()
    const s = new RecordSet()
    for (let i = 0; i < 2; i++) write(a, 'a')
    for (let i = 0; i < 3; i++) write(s, 'b')
    const client = new Session('client', a, { chunk: 1 })
    client.open()
    client.frame(text({ t: 'ready', vector: s.vector() }))
    client.frame(text({ t: 'ack', vector: s.vector() }))
    const [chunk] = receives(client.frame(text({ t: 'records', records: s.records().slice(0, 2) })))
    expect(client.progress()).toEqual({ done: 0, total: 5 })
    if (chunk === undefined) throw new Error('no receive')
    client.received(apply(a, chunk))
    expect(client.progress()).toEqual({ done: 2, total: 5 })
    client.frame(text({ t: 'ack', vector: { ...s.vector(), a: 1 } }))
    expect(client.progress()).toEqual({ done: 3, total: 5 })
  })

  it('counts each replica apart, when each side is ahead on a different one', () => {
    const a = new RecordSet()
    const s = new RecordSet()
    const first = write(s, 'b')
    a.ingest(first)
    a.ingest(write(s, 'a'))
    for (let i = 0; i < 2; i++) write(s, 'a')
    for (let i = 0; i < 4; i++) write(a, 'b')
    expect([a.vector(), s.vector()]).toEqual([{ a: 1, b: 5 }, { a: 3, b: 1 }])
    const client = new Session('client', a)
    client.open()
    client.frame(text({ t: 'ready', vector: s.vector() }))
    expect(client.progress()).toEqual({ done: 0, total: 6 })
  })

  it('on a resumed server session, counts from the lower bound it resumed with', () => {
    const s = new RecordSet()
    for (let i = 0; i < 3; i++) write(s, 'b')
    const server = Session.resume(s, { b: 1 })
    expect(server.progress()).toEqual({ done: 0, total: 2 })
  })

  it('leaves out records written after the session began', () => {
    const a = new RecordSet()
    write(a, 'a')
    const client = new Session('client', a)
    client.open()
    client.frame(text({ t: 'ready', vector: {} }))
    write(a, 'a')
    client.grew()
    expect(client.progress()).toEqual({ done: 0, total: 1 })
  })

  it('reaches its total when both sides hold the same records', () => {
    const a = new RecordSet()
    const s = new RecordSet()
    for (let i = 0; i < 7; i++) write(a, 'a')
    for (let i = 0; i < 5; i++) write(s, 'b')
    const p = pair(a, s, 2)
    p.open()
    expect(p.client.progress()).toEqual({ done: 12, total: 12 })
    expect(p.server.progress()).toEqual({ done: 12, total: 12 })
  })
})

describe('a server session resumed after the object slept', () => {
  const live = () => {
    const set = new RecordSet()
    write(set, 'a')
    write(set, 'b')
    return set
  }

  it('sends nothing and is live when the peer held everything', () => {
    const set = live()
    const server = Session.resume(set, set.vector())
    expect(server.role).toBe('server')
    expect(server.open()).toEqual([])
    expect(server.phase).toBe('live')
    expect(server.awaiting()).toBe(false)
  })

  it('sends on open what a lower bound says the peer may lack, in delta order', () => {
    const set = live()
    const server = Session.resume(set, { b: 1 }, { chunk: 5 })
    expect(sent(server.open())).toEqual([{ t: 'records', records: set.delta({ b: 1 }) }])
    expect(server.awaiting()).toBe(true)
    expect(server.phase).toBe('catching-up')
  })

  it('relays a new record, takes an ack and receives records as a fresh session would', () => {
    const set = live()
    const server = Session.resume(set, set.vector())
    server.open()
    const record = write(set, 'a')
    expect(sent(server.grew())).toEqual([{ t: 'records', records: [record] }])
    expect(sent(server.frame(text({ t: 'ack', vector: set.vector() })))).toEqual([])
    expect(server.awaiting()).toBe(false)
    const other = new RecordSet()
    other.merge(set)
    const theirs = write(other, 'c')
    expect(receives(server.frame(text({ t: 'records', records: [theirs] })))).toEqual([[theirs]])
    expect(sent(server.received(apply(set, [theirs])))).toEqual([{ t: 'ack', vector: set.vector() }])
  })

  it('ignores a hello: the handshake on this connection already happened', () => {
    const set = live()
    const server = Session.resume(set, set.vector())
    expect(server.frame(text({ t: 'hello', protocol: PROTOCOL, vector: {} }))).toEqual([])
    expect(server.phase).toBe('live')
  })

  it('brings a client to the same records from any lower bound of what it held', () => {
    for (const keep of [[], ['a'], ['b'], ['a', 'b']]) {
      const serverSet = live()
      const clientSet = new RecordSet()
      clientSet.merge(serverSet)
      const before = serverSet.vector()
      const client = new Session('client', clientSet, { chunk: 1 })
      client.frame(text({ t: 'ready', vector: before }))
      client.frame(text({ t: 'ack', vector: before }))
      write(serverSet, 'a')
      write(clientSet, 'c')
      const held = clientSet.vector()
      const bound = Object.fromEntries(keep.map((replica) => [replica, seqOf(held, replica)]))
      const server = Session.resume(serverSet, bound, { chunk: 1 })
      const wire = (from: Session, out: readonly Output[]): void => {
        const to = from === server ? client : server
        const set = from === server ? serverSet : clientSet
        for (const o of out) {
          if (o.kind === 'send') wire(to, to.frame(o.text))
          else if (o.kind === 'receive') wire(from, [...from.received(apply(set, o.records)), ...from.grew()])
          else throw new Error(`closed: ${o.reason}`)
        }
      }
      wire(server, server.open())
      wire(client, client.grew())
      expect(clientSet.vector()).toEqual(serverSet.vector())
      expect(server.phase).toBe('live')
      expect(client.awaiting()).toBe(false)
    }
  })
})
