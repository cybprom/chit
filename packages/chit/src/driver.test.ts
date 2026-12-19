import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { Signer } from './adapters.ts'
import { authMessage, toBase64Url } from './auth.ts'
import { BACKOFF, backoffDelay, HEARTBEAT_MS, PING_MS, PONG_MS, SyncDriver, type SyncDriverOptions, type SyncStatus } from './driver.ts'
import { type Faults as HubFaults, ManualRuntime, MemoryHub, MemorySigner, MemoryStorage } from './memory.ts'
import { PING, PONG, PRESENCE_TTL_MS, presenceFrame } from './presence.ts'
import type { Record } from './record.ts'
import { genesisKey, identityKey, Replica, syncPort } from './replica.ts'
import { PROTOCOL } from './sync.ts'

declare const console: { info(text: string): void }

const STEP = 50

const hubWith =
  (faults: HubFaults = {}) =>
  (rt: ManualRuntime) =>
    new MemoryHub(rt, { faults, chunk: 4, stallMs: 1000 })

type Device = { replica: Replica; storage: MemoryStorage; driver: SyncDriver }

// One group: the first device creates it, the others start empty with the same member.
const world = async (devices: number, hub: (rt: ManualRuntime) => MemoryHub, seed = 1, over: Partial<SyncDriverOptions> = {}) => {
  const runtime = new ManualRuntime(seed)
  const h = hub(runtime)
  const make = (replica: Replica, storage: MemoryStorage): Device => ({
    replica,
    storage,
    driver: new SyncDriver(replica, { transport: h.transport(), runtime, url: 'memory://group', stallMs: 1000, backoff: { base: 100, cap: 2000 }, chunk: 4, ...over }),
  })
  const firstStorage = new MemoryStorage()
  const first = await Replica.createGroup({ storage: firstStorage, runtime, signer: new MemorySigner('r0') }, { name: 'Lisbon', currency: 'EUR', member: 'Maya' })
  const out = [make(first, firstStorage)]
  for (let i = 1; i < devices; i++) {
    const storage = new MemoryStorage()
    await storage.setMeta(identityKey(first.group), first.member)
    out.push(make(await Replica.open({ storage, runtime, signer: new MemorySigner(`r${i}`) }, first.group), storage))
  }
  const settle = async () => {
    for (const d of out) await d.driver.idle()
  }
  const advance = async (steps: number) => {
    for (let i = 0; i < steps; i++) {
      runtime.advance(STEP)
      await settle()
    }
  }
  const converged = () => {
    const views = out.map((d) => JSON.stringify(d.replica.getSnapshot()))
    const vectors = out.map((d) => JSON.stringify(syncPort(d.replica).vector()))
    return views.every((v) => v === views[0]) && vectors.every((v) => v === JSON.stringify(h.set.vector()))
  }
  // Steps until every device holds what the hub holds, or the limit.
  const until = async (limit: number): Promise<number> => {
    for (let i = 0; i < limit; i++) {
      if (converged()) return i
      await advance(1)
    }
    return converged() ? limit : -1
  }
  return { runtime, hub: h, devices: out, group: first.group, member: first.member, advance, settle, until, converged }
}

const expense = (member: string, amountMinor: number) => ({
  amountMinor,
  payers: [{ member, amountMinor }],
  split: { kind: 'equal' as const, members: [member] },
  description: `x${amountMinor}`,
  date: '2026-11-20',
})

describe('backoffDelay (ADR-0013)', () => {
  it('stays between zero and the exponential cap', () => {
    fc.assert(
      fc.property(fc.nat(40), fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }), (attempt, r) => {
        const delay = backoffDelay(attempt, r, { base: 100, cap: 2000 })
        expect(Number.isInteger(delay)).toBe(true)
        expect(delay).toBeGreaterThanOrEqual(0)
        expect(delay).toBeLessThan(Math.min(2000, 100 * 2 ** attempt))
      }),
    )
  })

  it('spreads retries across the whole window rather than bunching them', () => {
    const runtime = new ManualRuntime(7)
    const delays: number[] = []
    for (let i = 0; i < 4000; i++) {
      const [a = 0, b = 0, c = 0, d = 0] = runtime.randomBytes(4)
      delays.push(backoffDelay(5, (((a << 24) | (b << 16) | (c << 8) | d) >>> 0) / 2 ** 32, { base: 100, cap: 2000 }))
    }
    const buckets = [0, 0, 0, 0]
    for (const delay of delays) buckets[Math.floor(delay / 500)] = (buckets[Math.floor(delay / 500)] ?? 0) + 1
    for (const count of buckets) expect(count).toBeGreaterThan(850)
  })
})

// Many drivers lose the server at the same instant and every attempt is refused. Times
// are the fake clock's, in ms, of each driver's connects.
const storm = async (drivers: number, backoff: { base: number; cap: number }, until: number) => {
  const runtime = new ManualRuntime(11)
  const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('r0') }, { name: 'Lisbon', currency: 'EUR', member: 'Maya' })
  const times: number[][] = []
  for (let i = 0; i < drivers; i++) {
    const mine: number[] = []
    times.push(mine)
    const transport = {
      connect: (_url: string, on: { open(): void; message(text: string): void; close(reason: string): void }) => {
        mine.push(runtime.now())
        later(() => on.close('going away'))
        return { send: () => undefined, close: () => undefined }
      },
    }
    new SyncDriver(replica, { transport, runtime, url: 'x', backoff, stallMs: 10_000_000 }).start()
  }
  for (let t = 0; t < until; t++) {
    runtime.advance(1)
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }
  return times
}

describe('reconnecting after the server goes away (ADR-0013)', () => {
  const backoff = { base: 100, cap: 1600 }

  it('waits less than the exponential cap before each retry, growing until it is reached', async () => {
    const times = await storm(50, backoff, 12_000)
    let attempts = 0
    for (const mine of times) {
      for (let k = 1; k < mine.length; k++) {
        const gap = (mine[k] ?? 0) - (mine[k - 1] ?? 0)
        expect(gap).toBeLessThanOrEqual(Math.min(backoff.cap, backoff.base * 2 ** (k - 1)))
        attempts += 1
      }
    }
    // Retries that reached the cap: the window grew through every attempt before it.
    const late = times.flatMap((mine) => mine.slice(6).map((t, k) => t - (mine[k + 5] ?? 0)))
    expect(late.length).toBeGreaterThan(100)
    expect(Math.max(...late)).toBeGreaterThan(backoff.cap * 0.9)
    expect(attempts).toBeGreaterThan(50 * 8)
  })

  it('spreads the first retries of a crowd across the whole window instead of a wave', async () => {
    const n = 400
    const times = await storm(n, backoff, 120)
    const first = times.map((mine) => (mine[1] ?? Number.NaN) - (mine[0] ?? 0))
    expect(first.every((gap) => gap >= 0 && gap <= backoff.base)).toBe(true)
    const buckets = [0, 0, 0, 0]
    for (const gap of first) buckets[Math.min(3, Math.floor(gap / 25))] = (buckets[Math.min(3, Math.floor(gap / 25))] ?? 0) + 1
    for (const count of buckets) expect(count).toBeGreaterThan(n * 0.18)
    // No single millisecond takes more than a small share of the crowd.
    const perMs = new Map<number, number>()
    for (const gap of first) perMs.set(gap, (perMs.get(gap) ?? 0) + 1)
    expect(Math.max(...perMs.values())).toBeLessThan(n * 0.04)
  })
})

describe('two devices through the hub', () => {
  it('converge, writing before and after connecting', async () => {
    const w = await world(2, hubWith())
    const [a, b] = w.devices
    if (a === undefined || b === undefined) throw new Error('unreachable')
    await a.replica.addExpense(expense(w.member, 300))
    for (const d of w.devices) d.driver.start()
    expect(await w.until(100)).toBeGreaterThanOrEqual(0)
    await b.replica.addExpense(expense(w.member, 500))
    await a.replica.addExpense(expense(w.member, 700))
    expect(await w.until(100)).toBeGreaterThanOrEqual(0)
    expect(b.replica.getSnapshot().expenses).toHaveLength(3)
    for (const d of w.devices) expect(d.driver.status().state).toBe('live')
  })

  it('catch up in chunks no bigger than the bound', async () => {
    const out: number[] = []
    const w = await world(2, hubWith(), 1, { metrics: { syncRecords: (direction, n) => direction === 'out' && out.push(n) } })
    const [a] = w.devices
    if (a === undefined) throw new Error('unreachable')
    // With the three records that create the group, twelve: three full chunks.
    for (let i = 1; i <= 9; i++) await a.replica.addExpense(expense(w.member, i * 100))
    for (const d of w.devices) d.driver.start()
    expect(await w.until(200)).toBeGreaterThanOrEqual(0)
    expect(out).toEqual([4, 4, 4])
    expect(w.hub.stats.chunks).toEqual([4, 4, 4])
  })

})

const later = (fn: () => void): void => {
  Promise.resolve().then(fn)
}

// A server that sends what it is told to, to test what the driver does with a bad one.
const scripted = (
  respond: (frame: { t: string; protocol?: number; records?: unknown[] }, send: (text: string) => void, close: (reason: string) => void) => void,
  timing?: { runtime: ManualRuntime; ms: number },
  ready: { readonly [replica: string]: number } = {},
) => {
  let connects = 0
  const open = new Set<(reason: string) => void>()
  const transport = {
    connect: (_url: string, on: { open(): void; message(text: string): void; close(reason: string): void }) => {
      connects += 1
      let alive = true
      later(() => {
        on.open()
        on.message(JSON.stringify({ t: 'ready', vector: ready }))
      })
      const send = (text: string) =>
        timing === undefined ? later(() => alive && on.message(text)) : timing.runtime.setTimer(timing.ms, () => alive && on.message(text))
      const close = (reason: string) => later(() => alive && on.close(reason))
      open.add(close)
      return { send: (text: string) => respond(JSON.parse(text), send, close), close: () => (alive = false) }
    },
  }
  const closeAll = (reason: string) => {
    for (const close of open) close(reason)
    open.clear()
  }
  return { transport, connects: () => connects, closeAll }
}

describe('a server that misbehaves', () => {
  const device = async () => {
    const runtime = new ManualRuntime(1)
    const storage = new MemoryStorage()
    const replica = await Replica.createGroup({ storage, runtime, signer: new MemorySigner('r0') }, { name: 'Lisbon', currency: 'EUR', member: 'Maya' })
    return { runtime, replica }
  }
  const flush = async (driver: SyncDriver) => {
    for (let i = 0; i < 20; i++) await driver.idle()
  }

  it('stops after a mismatch and does not offer the record again (ADR-0009)', async () => {
    const { runtime, replica } = await device()
    const [own] = syncPort(replica).delta({})
    if (own === undefined) throw new Error('unreachable')
    const s = scripted((frame, send) => {
      if (frame.t === 'hello') send(JSON.stringify({ t: 'records', records: [{ ...own, body: { type: 'test.forged' } }] }))
    })
    const driver = new SyncDriver(replica, { transport: s.transport, runtime, url: 'x' })
    driver.start()
    await flush(driver)
    expect(driver.status()).toMatchObject({ state: 'stopped', reason: 'mismatch' })
    runtime.advance(120_000)
    await flush(driver)
    expect(s.connects()).toBe(1)
  })

  it.each(['protocol', 'mismatch'])('stops when the server closes with %s', async (reason) => {
    const { runtime, replica } = await device()
    const s = scripted((frame, _send, close) => {
      if (frame.t === 'hello') close(reason)
    })
    const driver = new SyncDriver(replica, { transport: s.transport, runtime, url: 'x' })
    driver.start()
    await flush(driver)
    expect(driver.status()).toMatchObject({ state: 'stopped', reason })
    runtime.advance(120_000)
    expect(s.connects()).toBe(1)
  })

  it("says hello with a digest of only its own replica's records that the server holds (ADR-0009, fourth amendment)", async () => {
    const { runtime, replica } = await device()
    const port = syncPort(replica)
    const own = port.vector()[port.replica] ?? 0
    expect(own).toBeGreaterThan(1)
    const other = 'f'.repeat(32)
    expect(await port.receive([{ dot: { replica: other, seq: 1 }, deps: port.vector(), author: 'x', wall: 0, body: { type: 'test.note' } }])).toBe('ok')
    const hellos: unknown[] = []
    const s = scripted(
      (frame) => {
        if (frame.t === 'hello') hellos.push(frame)
      },
      undefined,
      { [port.replica]: own - 1, [other]: 4 },
    )
    const driver = new SyncDriver(replica, { transport: s.transport, runtime, url: 'x' })
    driver.start()
    await flush(driver)
    expect(hellos).toEqual([{ t: 'hello', protocol: PROTOCOL, vector: port.vector(), common: { [port.replica]: own - 1 }, digest: port.digest({ [port.replica]: own - 1 }) }])
  })

  it('retries after any other close, and says hello with the protocol number', async () => {
    const { runtime, replica } = await device()
    const hellos: unknown[] = []
    const s = scripted((frame, _send, close) => {
      if (frame.t === 'hello') {
        hellos.push(frame.protocol)
        close('going away')
      }
    })
    const driver = new SyncDriver(replica, { transport: s.transport, runtime, url: 'x' })
    driver.start()
    await flush(driver)
    for (let i = 0; i < 5; i++) {
      runtime.advance(60_000)
      await flush(driver)
    }
    expect(s.connects()).toBe(6)
    expect(hellos.every((p) => p === PROTOCOL)).toBe(true)
    expect(driver.status().state).toBe('offline')
  })
})

describe('a server that challenges (ADR-0018)', () => {
  const KEY = new Uint8Array(65).fill(4)
  const signer = (key = KEY) => {
    const signed: Uint8Array[] = []
    const s: Signer = {
      publicKey: async () => key,
      sign: async (bytes) => {
        signed.push(bytes)
        return new Uint8Array(64).fill(1)
      },
    }
    return { signer: s, signed }
  }
  const device = async () => {
    const runtime = new ManualRuntime(1)
    const storage = new MemoryStorage()
    const { signer: s, signed } = signer()
    const replica = await Replica.createGroup({ storage, runtime, signer: s }, { name: 'Lisbon', currency: 'EUR', member: 'Maya' })
    return { runtime, replica, storage, signed }
  }
  // Challenges on open; sends ready once it hears an auth, and records every frame.
  const challenging = (onAuth: (auth: { [k: string]: unknown }, send: (text: string) => void, close: (reason: string) => void) => void = (_, send) => send(JSON.stringify({ t: 'ready', vector: {} }))) => {
    let connects = 0
    const heard: { [k: string]: unknown }[] = []
    const transport = {
      connect: (_url: string, on: { open(): void; message(text: string): void; close(reason: string): void }) => {
        connects += 1
        let alive = true
        const send = (text: string) => later(() => alive && on.message(text))
        const close = (reason: string) => later(() => alive && on.close(reason))
        later(() => {
          on.open()
          on.message(JSON.stringify({ t: 'challenge', nonce: 'AAAA' }))
        })
        return {
          send: (text: string) => {
            const frame = JSON.parse(text)
            heard.push(frame)
            if (frame.t === 'auth') onAuth(frame, send, close)
          },
          close: () => (alive = false),
        }
      },
    }
    return { transport, heard, connects: () => connects }
  }
  const flush = async (driver: SyncDriver) => {
    for (let i = 0; i < 20; i++) await driver.idle()
  }

  it("answers as the replica's device, with the creator's genesis, then says hello", async () => {
    const { runtime, replica, storage, signed } = await device()
    const c = challenging()
    const driver = new SyncDriver(replica, { transport: c.transport, runtime, url: 'x' })
    driver.start()
    await flush(driver)
    expect(c.heard.map((f) => f.t)).toEqual(['auth', 'hello', 'records'])
    const salt = await storage.getMeta(genesisKey(replica.group))
    expect(c.heard[0]).toEqual({ t: 'auth', publicKey: toBase64Url(KEY), member: replica.member, signature: toBase64Url(new Uint8Array(64).fill(1)), genesis: { salt } })
    expect(signed).toEqual([authMessage('AAAA', replica.member)])
  })

  it('sends no genesis from a device that did not create the group', async () => {
    const { runtime, replica } = await device()
    const storage = new MemoryStorage()
    await storage.setMeta(identityKey(replica.group), replica.member)
    const other = await Replica.open({ storage, runtime, signer: signer(new Uint8Array(65).fill(5)).signer }, replica.group)
    const c = challenging()
    const driver = new SyncDriver(other, { transport: c.transport, runtime, url: 'x' })
    driver.start()
    await flush(driver)
    expect(c.heard[0]).toEqual({ t: 'auth', publicKey: toBase64Url(new Uint8Array(65).fill(5)), member: replica.member, signature: toBase64Url(new Uint8Array(64).fill(1)) })
  })

  it('stops when the server refuses the device', async () => {
    const { runtime, replica } = await device()
    const c = challenging((_, _send, close) => close('unauthorized'))
    const driver = new SyncDriver(replica, { transport: c.transport, runtime, url: 'x' })
    driver.start()
    await flush(driver)
    expect(driver.status()).toMatchObject({ state: 'stopped', reason: 'unauthorized' })
    runtime.advance(120_000)
    await flush(driver)
    expect(c.connects()).toBe(1)
  })

  it('treats a second challenge as a broken server and retries', async () => {
    const { runtime, replica } = await device()
    const c = challenging((_, send) => send(JSON.stringify({ t: 'challenge', nonce: 'BBBB' })))
    const driver = new SyncDriver(replica, { transport: c.transport, runtime, url: 'x' })
    driver.start()
    await flush(driver)
    expect(driver.status().state).toBe('offline')
    expect(c.heard.map((f) => f.t)).toEqual(['auth'])
  })
})

describe('timing', () => {
  const device = async (records: number) => {
    const runtime = new ManualRuntime(3)
    const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('r0') }, { name: 'L', currency: 'EUR', member: 'M' })
    for (let i = 1; i < records; i++) await replica.addMember(`m${i}`)
    return { runtime, replica }
  }
  const step = async (runtime: ManualRuntime, driver: SyncDriver, ms: number) => {
    runtime.advance(ms)
    for (let i = 0; i < 10; i++) await driver.idle()
  }

  it('does not call a slow session stalled while each frame comes within the limit', async () => {
    const { runtime, replica } = await device(10)
    let held: { [r: string]: number } = {}
    const s = scripted(
      (frame, send) => {
        if (frame.t === 'records') for (const r of frame.records ?? []) { const { replica, seq } = (r as Record).dot; held = { [replica]: Math.max(held[replica] ?? 0, seq) } }
        if (frame.t === 'hello' || frame.t === 'records') send(JSON.stringify({ t: 'ack', vector: held }))
      },
      { runtime, ms: 600 },
    )
    const driver = new SyncDriver(replica, { transport: s.transport, runtime, url: 'x', chunk: 2, stallMs: 1000 })
    driver.start()
    for (let i = 0; i < 80; i++) await step(runtime, driver, 50)
    expect(driver.status()).toEqual({ state: 'live', held: 0 })
    expect(s.connects()).toBe(1)
  })

  it('starts backing off from the beginning again after a session reached live', async () => {
    const { runtime, replica } = await device(1)
    let fail = 6
    const s = scripted((frame, send, close) => {
      if (frame.t !== 'hello') return
      if (fail-- > 0) close('going away')
      else send(JSON.stringify({ t: 'ack', vector: { [syncPort(replica).replica]: 3 } }))
    })
    const base = 100
    const driver = new SyncDriver(replica, { transport: s.transport, runtime, url: 'x', backoff: { base, cap: 1_000_000 }, stallMs: 10_000_000 })
    driver.start()
    for (let i = 0; i < 2000 && driver.status().state !== 'live'; i++) await step(runtime, driver, 10)
    expect(driver.status().state).toBe('live')
    const connects = s.connects()
    // The server goes away; the first retry comes within one base delay.
    s.closeAll('going away')
    await step(runtime, driver, 0)
    await step(runtime, driver, base)
    expect(s.connects()).toBe(connects + 1)
  })
})

describe('held offline', () => {
  it('counts own records the hub has not acknowledged, and only those', async () => {
    const w = await world(2, hubWith())
    const [a, b] = w.devices
    if (a === undefined || b === undefined) throw new Error('unreachable')
    expect(a.driver.status()).toEqual({ state: 'offline', held: 3 })
    a.driver.start()
    b.driver.start()
    expect(await w.until(100)).toBeGreaterThanOrEqual(0)
    expect(a.driver.status().held).toBe(0)
    w.hub.online = false
    await w.advance(2)
    await a.replica.addExpense(expense(w.member, 100))
    await a.replica.addExpense(expense(w.member, 200))
    await b.replica.addMember('Sam')
    await w.advance(20)
    expect(a.driver.status()).toEqual({ state: 'offline', held: 2 })
    expect(b.driver.status()).toEqual({ state: 'offline', held: 1 })
    const held: number[] = []
    a.driver.subscribe(() => held.push(a.driver.status().held))
    w.hub.online = true
    expect(await w.until(400)).toBeGreaterThanOrEqual(0)
    // Never more than were written offline, even before the server's ready arrives.
    expect(Math.max(...held)).toBe(2)
    expect(a.driver.status()).toEqual({ state: 'live', held: 0 })
    expect(b.driver.status()).toEqual({ state: 'live', held: 0 })
  })

  it("gives the oldest held record's own clock, and nothing once all are acknowledged (ADR-0014)", async () => {
    const w = await world(1, hubWith())
    const [a] = w.devices
    if (a === undefined) throw new Error('unreachable')
    const created = w.runtime.now()
    expect(a.driver.heldSince()).toBe(Math.floor(created))
    a.driver.start()
    expect(await w.until(100)).toBeGreaterThanOrEqual(0)
    expect(a.driver.heldSince()).toBeUndefined()
    w.hub.online = false
    await w.advance(2)
    const first = Math.floor(w.runtime.now())
    await a.replica.addExpense(expense(w.member, 100))
    await w.advance(40)
    await a.replica.addExpense(expense(w.member, 200))
    expect(a.driver.heldSince()).toBe(first)
    w.hub.online = true
    expect(await w.until(400)).toBeGreaterThanOrEqual(0)
    expect(a.driver.heldSince()).toBeUndefined()
  })

  it('is right straight after a reload with no connection', async () => {
    const w = await world(1, hubWith())
    const [a] = w.devices
    if (a === undefined) throw new Error('unreachable')
    a.driver.start()
    expect(await w.until(100)).toBeGreaterThanOrEqual(0)
    await a.replica.addMember('Sam')
    expect(await w.until(100)).toBeGreaterThanOrEqual(0)
    expect(a.driver.status().held).toBe(0)
    await w.settle()
    a.driver.stop()
    const options = { storage: a.storage, runtime: w.runtime, signer: new MemorySigner('r0') }
    const offline = { transport: new MemoryHub(w.runtime).transport(), runtime: w.runtime, url: 'x' }
    const reopened = await Replica.open(options, w.group)
    expect(new SyncDriver(reopened, offline).status()).toEqual({ state: 'offline', held: 0 })
    await reopened.addMember('Ola')
    const again = await Replica.open(options, w.group)
    expect(new SyncDriver(again, offline).status()).toEqual({ state: 'offline', held: 1 })
  })

  it('tells subscribers when it changes', async () => {
    const w = await world(1, hubWith())
    const [a] = w.devices
    if (a === undefined) throw new Error('unreachable')
    const seen: string[] = []
    a.driver.subscribe(() => seen.push(`${a.driver.status().state}:${a.driver.status().held}`))
    a.driver.start()
    await w.until(100)
    expect(seen.at(-1)).toBe('live:0')
    expect(new Set(seen).size).toBe(seen.length)
  })
})

describe('catching up', () => {
  it('carries the session’s progress while catching up, tells subscribers as it grows, and drops it when live', async () => {
    const w = await world(2, hubWith())
    const [a, b] = w.devices
    if (a === undefined || b === undefined) throw new Error('unreachable')
    for (let i = 0; i < 9; i++) await a.replica.addMember(`m${i}`)
    a.driver.start()
    await w.advance(50)
    expect(a.driver.status()).toEqual({ state: 'live', held: 0 })
    const seen: SyncStatus[] = []
    b.driver.subscribe(() => seen.push(b.driver.status()))
    b.driver.start()
    expect(await w.until(400)).toBeGreaterThanOrEqual(0)
    const catching = seen.filter((s) => s.state === 'catching-up')
    const done = catching.map((s) => s.progress?.done)
    // Twelve records in chunks of four: each stored chunk is heard.
    expect(catching.map((s) => s.progress?.total)).toEqual(done.map(() => 12))
    // The last chunk is stored, and heard, a moment before the ack that makes the session live.
    expect(done).toEqual([0, 4, 8, 12])
    expect(seen.filter((s) => s.state !== 'catching-up').every((s) => s.progress === undefined)).toBe(true)
    expect(b.driver.status()).toEqual({ state: 'live', held: 0 })
  })
})

describe('the hub as a server', () => {
  it('closes with mismatch when offered a held dot with different content', async () => {
    const runtime = new ManualRuntime(1)
    const hub = new MemoryHub(runtime)
    const record: Record = { dot: { replica: 'x', seq: 1 }, deps: {}, author: 'm', wall: 0, body: { type: 'test.note' } }
    hub.set.ingest(record)
    const events: string[] = []
    const link = hub.transport().connect('memory://group', {
      open: () => events.push('open'),
      message: (text) => events.push(JSON.parse(text).t),
      close: (reason) => events.push(`close:${reason}`),
    })
    runtime.advance(5)
    link.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL, vector: { x: 1 } }))
    runtime.advance(5)
    link.send(JSON.stringify({ t: 'records', records: [{ ...record, body: { type: 'test.forged' } }] }))
    runtime.advance(5)
    expect(events).toEqual(['open', 'ready', 'ack', 'close:mismatch'])
    expect(hub.set.get(record.dot)).toEqual(record)
  })

  it('keeps sockets open across a sleep and still relays and catches up (ADR-0017)', async () => {
    const w = await world(3, hubWith())
    for (let i = 0; i < 9; i++) await w.devices[0]?.replica.addExpense(expense(w.member, 100 + i))
    for (const d of w.devices) d.driver.start()
    await w.advance(2)
    w.hub.hibernate()
    await w.devices[1]?.replica.addExpense(expense(w.member, 7))
    w.hub.hibernate()
    expect(await w.until(400)).toBeGreaterThanOrEqual(0)
    expect(w.hub.stats.connects).toBe(3)
    expect(w.hub.stats.hibernations).toBe(2)
  })
})

describe('the hub as the platform', () => {
  it('answers pings and ignores activity, so an idle live device stays connected', async () => {
    const w = await world(1, hubWith(), 1, { stallMs: 1000 })
    const [a] = w.devices
    if (a === undefined) throw new Error('unreachable')
    a.driver.start()
    await w.until(100)
    a.driver.adding(true)
    await w.advance((PING_MS * 4) / STEP)
    expect(a.driver.status().state).toBe('live')
    expect(w.hub.stats.connects).toBe(1)
  })
})

describe('a link that loses every frame', () => {
  it('closes as stalled and reconnects with backoff, then recovers', async () => {
    const w = await world(2, hubWith({ drop: 1 }))
    const [a] = w.devices
    if (a === undefined) throw new Error('unreachable')
    a.driver.start()
    await w.advance(400)
    expect(w.hub.stats.connects).toBeGreaterThan(3)
    expect(w.hub.stats.connects).toBeLessThan(40)
    expect(a.driver.status().state).not.toBe('stopped')
    w.hub.faults = {}
    for (const d of w.devices) d.driver.start()
    expect(await w.until(400)).toBeGreaterThanOrEqual(0)
  })

  it('stop() closes and does not reconnect', async () => {
    const w = await world(1, hubWith())
    const [a] = w.devices
    if (a === undefined) throw new Error('unreachable')
    a.driver.start()
    await w.until(100)
    a.driver.stop()
    const connects = w.hub.stats.connects
    await w.advance(400)
    expect(w.hub.stats.connects).toBe(connects)
    expect(a.driver.status().state).toBe('offline')
  })
})

describe('convergence over a faulty link', () => {
  const stats = { runs: 0, hibernations: 0, frames: 0, dropped: 0, duplicated: 0, overtaken: 0, restarts: 0, faultyRuns: 0, restartedRuns: 0, maxRecords: 0, records: 0, closes: {} as { [r: string]: number } }

  it('converges when frames are dropped, duplicated and reordered', async () => {
    const scenario = fc.record({
      seed: fc.integer({ min: 1, max: 2 ** 31 - 1 }),
      devices: fc.integer({ min: 2, max: 4 }),
      drop: fc.constantFrom(0, 0.05, 0.15, 0.3),
      duplicate: fc.constantFrom(0, 0.1, 0.3),
      delay: fc.constantFrom(0, 40, 200),
      hibernate: fc.constantFrom(0, 0.02, 0.1),
      writes: fc.array(fc.record({ device: fc.nat(3), amount: fc.integer({ min: 1, max: 99 }), wait: fc.nat(6) }), { minLength: 4, maxLength: 60, size: 'max' }),
    })
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const w = await world(s.devices, hubWith({ drop: s.drop, duplicate: s.duplicate, delay: s.delay, hibernate: s.hibernate }), s.seed)
        // Some write before anyone connects, the rest while connected.
        const half = Math.floor(s.writes.length / 2)
        const write = async ({ device, amount }: { device: number; amount: number }) => {
          // A device that has not yet received the group cannot write; its creator does instead.
          const picked = w.devices[device % s.devices]
          const d = picked !== undefined && picked.replica.getSnapshot().group !== null ? picked : w.devices[0]
          await d?.replica.addExpense(expense(w.member, amount * 100))
        }
        for (const op of s.writes.slice(0, half)) await write(op)
        for (const d of w.devices) d.driver.start()
        for (const op of s.writes.slice(half)) {
          await write(op)
          await w.advance(op.wait)
        }
        const steps = await w.until(6000)
        expect(steps).toBeGreaterThanOrEqual(0)
        for (const d of w.devices) expect(d.driver.status().state).not.toBe('stopped')
        const h = w.hub.stats
        stats.runs += 1
        stats.frames += h.frames
        stats.hibernations += h.hibernations
        stats.dropped += h.dropped
        stats.duplicated += h.duplicated
        stats.overtaken += h.overtaken
        stats.restarts += h.connects - s.devices
        if (h.dropped + h.duplicated + h.overtaken > 0) stats.faultyRuns += 1
        if (h.connects > s.devices) stats.restartedRuns += 1
        stats.maxRecords = Math.max(stats.maxRecords, w.hub.set.size)
        stats.records += w.hub.set.size
        for (const [reason, n] of Object.entries(h.closes)) stats.closes[reason] = (stats.closes[reason] ?? 0) + n
      }),
      { numRuns: 200, seed: 20261120 },
    )
    console.info(`faulty link ${JSON.stringify(stats)}`)
    // The faults must actually happen, and force restarts, for this to mean anything.
    expect(stats.faultyRuns).toBeGreaterThan(stats.runs * 0.6)
    expect(stats.restartedRuns).toBeGreaterThan(stats.runs * 0.3)
    expect(stats.dropped).toBeGreaterThan(stats.frames * 0.05)
    expect(stats.duplicated).toBeGreaterThan(stats.frames * 0.05)
    expect(stats.overtaken).toBeGreaterThan(stats.frames * 0.02)
    expect(stats.closes.stalled ?? 0).toBeGreaterThan(50)
    expect(stats.closes.malformed ?? 0).toBeGreaterThan(50)
    expect(stats.hibernations).toBeGreaterThan(500)
  }, 120_000)
})

// A server that keeps a session live, answers pings as the platform does, and can go
// silent with its socket still open, as a dead link looks from the phone.
const pinged = (runtime: ManualRuntime) => {
  let connects = 0
  let silent = false
  const heard: { t: string; adding?: boolean }[] = []
  let push: (text: string) => void = () => undefined
  let drop: () => void = () => undefined
  let down = false
  const transport = {
    connect: (_url: string, on: { open(): void; message(text: string): void; close(reason: string): void }) => {
      connects += 1
      // No network: the attempt fails, as a socket opened in airplane mode does.
      if (down) {
        runtime.setTimer(1, () => on.close('going away'))
        return { send: () => undefined, close: () => undefined }
      }
      let alive = true
      let held: { [replica: string]: number } = {}
      const send = (text: string) => runtime.setTimer(1, () => alive && !silent && on.message(text))
      push = send
      drop = () => runtime.setTimer(1, () => alive && on.close('going away'))
      runtime.setTimer(1, () => {
        on.open()
        send(JSON.stringify({ t: 'ready', vector: {} }))
      })
      return {
        send: (text: string) => {
          if (!alive || silent) return
          if (text === PING) return send(PONG)
          const frame = JSON.parse(text) as { t: string; adding?: boolean; records?: Record[] }
          heard.push(frame)
          for (const r of frame.records ?? []) held = { ...held, [r.dot.replica]: Math.max(held[r.dot.replica] ?? 0, r.dot.seq) }
          if (frame.t === 'hello' || frame.t === 'records') send(JSON.stringify({ t: 'ack', vector: held }))
        },
        close: () => {
          alive = false
        },
      }
    },
  }
  return {
    transport,
    connects: () => connects,
    heard,
    activity: () => heard.filter((f) => f.t === 'activity').map((f) => f.adding),
    silence: (on: boolean) => {
      silent = on
    },
    push: (text: string) => push(text),
    drop: () => drop(),
    down: (on: boolean) => {
      down = on
    },
  }
}

describe('a live link, heartbeat and presence (ADR-0013)', () => {
  const setup = async () => {
    const runtime = new ManualRuntime(5)
    const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('r0') }, { name: 'L', currency: 'EUR', member: 'M' })
    const server = pinged(runtime)
    const driver = new SyncDriver(replica, { transport: server.transport, runtime, url: 'x' })
    const step = async (ms: number) => {
      for (let t = 0; t < ms; t += 10) {
        runtime.advance(Math.min(10, ms - t))
        for (let i = 0; i < 5; i++) await driver.idle()
      }
    }
    return { runtime, replica, server, driver, step }
  }

  it('pings while live and stays live as long as each ping is answered', async () => {
    const { server, driver, step } = await setup()
    driver.start()
    await step(100)
    expect(driver.status().state).toBe('live')
    await step(PING_MS * 6)
    expect(driver.status().state).toBe('live')
    expect(server.connects()).toBe(1)
  })

  it('leaves live within one ping and its wait once the link goes silent, and reconnects', async () => {
    const { server, driver, step } = await setup()
    driver.start()
    await step(100)
    expect(driver.status().state).toBe('live')
    server.silence(true)
    let left = -1
    for (let t = 0; t <= PING_MS + PONG_MS; t += 100) {
      if (driver.status().state !== 'live') {
        left = t
        break
      }
      await step(100)
    }
    expect(left).toBeGreaterThan(PONG_MS - 200)
    expect(left).toBeLessThanOrEqual(PING_MS + PONG_MS)
    server.silence(false)
    await step(BACKOFF.cap + 1000)
    expect(driver.status().state).toBe('live')
    expect(server.connects()).toBeGreaterThan(1)
  })

  describe('a nudge from the platform: online, tab shown again, page restored', () => {
    // Fails every attempt for two minutes, so the backoff has grown to its cap.
    const outage = async (seed = 5) => {
      const runtime = new ManualRuntime(seed)
      const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('r0') }, { name: 'L', currency: 'EUR', member: 'M' })
      const server = pinged(runtime)
      const driver = new SyncDriver(replica, { transport: server.transport, runtime, url: 'x' })
      const step = async (ms: number) => {
        for (let t = 0; t < ms; t += 10) {
          runtime.advance(Math.min(10, ms - t))
          for (let i = 0; i < 5; i++) await driver.idle()
        }
      }
      driver.start()
      await step(100)
      expect(driver.status().state).toBe('live')
      server.down(true)
      server.drop()
      await step(120_000)
      expect(driver.status().state).toBe('offline')
      server.down(false)
      return { server, driver, step }
    }
    const timeToLive = async (driver: SyncDriver, step: (ms: number) => Promise<void>, within: number) => {
      for (let t = 0; t <= within; t += 10) {
        if (driver.status().state === 'live') return t
        await step(10)
      }
      return -1
    }

    it('goes live within about a second once the network is back, however far the backoff grew', async () => {
      for (let seed = 1; seed <= 20; seed++) {
        const { driver, step } = await outage(seed)
        driver.nudge()
        const t = await timeToLive(driver, step, 1000)
        expect(t).toBeGreaterThanOrEqual(0)
        expect(t).toBeLessThanOrEqual(BACKOFF.base + 100)
      }
    })

    it('without one, the same outages are mostly still waiting out their backoff a second later', async () => {
      let waiting = 0
      for (let seed = 1; seed <= 20; seed++) {
        const { driver, step } = await outage(seed)
        if ((await timeToLive(driver, step, 1000)) < 0) waiting += 1
      }
      expect(waiting).toBeGreaterThan(15)
    })

    it('says nothing by itself: the state stays offline until the socket opens', async () => {
      const { driver } = await outage()
      driver.nudge()
      expect(driver.status().state).toBe('offline')
    })

    it('pings at once while live, so a dead link leaves live within the pong wait', async () => {
      const { server, driver, step } = await setup()
      driver.start()
      await step(100)
      server.silence(true)
      driver.nudge()
      await step(PONG_MS + 100)
      expect(driver.status().state).not.toBe('live')
    })

    it('leaves a live link alone, and many nudges make one ping and no new attempt', async () => {
      const { server, driver, step } = await setup()
      driver.start()
      await step(100)
      for (let i = 0; i < 10; i++) driver.nudge()
      await step(PONG_MS * 2)
      expect(driver.status().state).toBe('live')
      expect(server.connects()).toBe(1)
    })

    it('many nudges while offline make one attempt', async () => {
      const { server, driver, step } = await outage()
      const before = server.connects()
      for (let i = 0; i < 10; i++) driver.nudge()
      await step(BACKOFF.base + 100)
      expect(server.connects()).toBe(before + 1)
      expect(driver.status().state).toBe('live')
    })

    it('replaces an attempt whose socket never opened', async () => {
      const runtime = new ManualRuntime(5)
      const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('r0') }, { name: 'L', currency: 'EUR', member: 'M' })
      const server = pinged(runtime)
      let hang = true
      const transport = {
        connect: (url: string, on: Parameters<typeof server.transport.connect>[1]) =>
          hang ? { send: () => undefined, close: () => undefined } : server.transport.connect(url, on),
      }
      const driver = new SyncDriver(replica, { transport, runtime, url: 'x' })
      driver.start()
      runtime.advance(60_000)
      await driver.idle()
      expect(driver.status().state).toBe('connecting')
      hang = false
      driver.nudge()
      for (let t = 0; t < BACKOFF.base + 100; t += 10) {
        runtime.advance(10)
        for (let i = 0; i < 5; i++) await driver.idle()
      }
      expect(driver.status().state).toBe('live')
    })

    it('leaves an open session that is still catching up alone', async () => {
      const runtime = new ManualRuntime(5)
      const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('r0') }, { name: 'L', currency: 'EUR', member: 'M' })
      let connects = 0
      const transport = {
        connect: (_u: string, on: { open(): void }) => {
          connects += 1
          runtime.setTimer(1, () => on.open())
          return { send: () => undefined, close: () => undefined }
        },
      }
      const driver = new SyncDriver(replica, { transport, runtime, url: 'x' })
      driver.start()
      runtime.advance(100)
      await driver.idle()
      expect(driver.status().state).toBe('connecting')
      driver.nudge()
      runtime.advance(BACKOFF.base + 100)
      await driver.idle()
      expect(connects).toBe(1)
    })

    it('does nothing once stopped', async () => {
      const { server, driver, step } = await outage()
      driver.stop()
      const before = server.connects()
      driver.nudge()
      await step(BACKOFF.cap)
      expect(server.connects()).toBe(before)
      expect(driver.status().state).toBe('offline')
    })
  })

  it('sends no ping before the session is live', async () => {
    const { runtime, replica } = await setup()
    const sent: string[] = []
    const transport = {
      connect: (_u: string, on: { open(): void }) => {
        runtime.setTimer(1, () => on.open())
        return { send: (t: string) => void sent.push(t), close: () => undefined }
      },
    }
    const driver = new SyncDriver(replica, { transport, runtime, url: 'x', stallMs: 10 * PING_MS })
    driver.start()
    runtime.advance(PING_MS * 3)
    await driver.idle()
    expect(sent).not.toContain(PING)
  })

  it('says it is adding at once when live, again every heartbeat, and stops once', async () => {
    const { server, driver, step } = await setup()
    driver.start()
    await step(100)
    driver.adding(true)
    await step(10)
    expect(server.activity()).toEqual([true])
    await step(HEARTBEAT_MS * 3)
    expect(server.activity()).toEqual([true, true, true, true])
    driver.adding(false)
    driver.adding(false)
    await step(HEARTBEAT_MS * 3)
    expect(server.activity()).toEqual([true, true, true, true, false])
  })

  // A form unmounted and mounted again in one task (React StrictMode does it on every mount)
  // must not flicker on the other phones.
  it('says nothing of a change undone before the task ends, and the heartbeat goes on', async () => {
    const { server, driver, step } = await setup()
    driver.start()
    await step(100)
    driver.adding(true)
    driver.adding(false)
    driver.adding(true)
    await step(10)
    expect(server.activity()).toEqual([true])
    driver.adding(false)
    driver.adding(true)
    await step(10)
    expect(server.activity()).toEqual([true])
    await step(HEARTBEAT_MS)
    expect(server.activity()).toEqual([true, true])
    driver.adding(false)
    driver.adding(true)
    driver.adding(false)
    await step(HEARTBEAT_MS * 2)
    expect(server.activity()).toEqual([true, true, false])
  })

  it('says it is adding once the session is live, and again after a reconnect, not while offline', async () => {
    const { server, driver, step } = await setup()
    driver.adding(true)
    driver.start()
    await step(100)
    expect(server.activity()).toEqual([true])
    server.drop()
    await step(5)
    const before = server.activity().length
    expect(driver.status().state).not.toBe('live')
    await step(BACKOFF.cap + 1000)
    expect(driver.status().state).toBe('live')
    expect(server.activity().length).toBeGreaterThan(before)
  })

  it('lists who the server says is adding, tells subscribers, and forgets them one TTL after the last word', async () => {
    const { server, driver, step } = await setup()
    driver.start()
    await step(100)
    let told = 0
    driver.subscribe(() => {
      told += 1
    })
    server.push(presenceFrame(['m2']))
    await step(10)
    expect(driver.presence()).toEqual(['m2'])
    expect(told).toBe(1)
    await step(PRESENCE_TTL_MS - 1000)
    server.push(presenceFrame(['m2']))
    await step(PRESENCE_TTL_MS - 1000)
    expect(driver.presence()).toEqual(['m2'])
    await step(1100)
    expect(driver.presence()).toEqual([])
    expect(told).toBe(2)
    expect(driver.status().state).toBe('live')
    expect(server.connects()).toBe(1)
  })

  it('forgets who is adding when its own link drops', async () => {
    const { server, driver, step } = await setup()
    driver.start()
    await step(100)
    server.push(presenceFrame(['m2']))
    await step(10)
    expect(driver.presence()).toEqual(['m2'])
    server.drop()
    await step(5)
    expect(driver.presence()).toEqual([])
  })
})
