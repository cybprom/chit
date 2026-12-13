// End to end under `wrangler dev`: a Node device running Replica + SyncDriver over the
// WebSocket transport, against the real Worker and Durable Object with local SQLite, and
// hand-driven sockets for everything a correct device would never send. A second device
// joins by redeeming a real invite (ADR-0019).
// Run: pnpm --filter chit-server test:dev
import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { getRandomValues } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  answerChallenge,
  deviceIdOf,
  type ExpenseInput,
  MemoryStorage,
  MIN_PROTOCOL,
  PING,
  PROTOCOL,
  parseChallenge,
  type Record,
  RecordSet,
  Replica,
  type Runtime,
  type Signer,
  SyncDriver,
  type TransportAdapter,
  toBase64Url,
} from 'chit-ledger'
import { WebSocketTransport } from 'chit-ledger-ws'
// Where a creator keeps its group's salt; read here to play a device that copied it.
import { genesisKey } from '../../../packages/chit/src/replica.ts'

// Never `pnpm dev`'s 8787 or the e2e server's 18787: a browser tested by hand must not sync to
// this check's throwaway store.
const PORT = Number(process.env.PORT ?? 28787 + Math.floor(Math.random() * 1000))
const BASE = `ws://127.0.0.1:${PORT}/g/`
const state = mkdtempSync(join(tmpdir(), 'chit-wrangler-'))

const runtime: Runtime = {
  // Fractional on purpose: the Replica must round it (I18).
  now: () => performance.now(),
  randomBytes: (n) => getRandomValues(new Uint8Array(n)),
  setTimer: (ms, fn) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

let server: ChildProcess | undefined
let log = ''

async function start(): Promise<void> {
  log = ''
  const child = spawn('pnpm', ['exec', 'wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', state, '--log-level', 'warn'], {
    cwd: new URL('..', import.meta.url),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  child.stdout?.on('data', (d) => {
    log += d
  })
  child.stderr?.on('data', (d) => {
    log += d
  })
  server = child
  await until('wrangler dev to answer', async () => {
    try {
      return (await fetch(`http://127.0.0.1:${PORT}/`)).status === 404
    } catch {
      return false
    }
  }, 60_000)
}

async function stop(): Promise<void> {
  const child = server
  server = undefined
  if (child?.pid === undefined) return
  const exited = new Promise((resolve) => child.once('exit', resolve))
  process.kill(-child.pid, 'SIGTERM')
  await exited
}

async function until(what: string, test: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await test()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`timed out waiting for ${what}\n${log}`)
}

type Device = { name: string; storage: MemoryStorage; replica: Replica; driver: SyncDriver }

// A key held in memory, non-extractable, as the web Signer holds one in IndexedDB.
const signer = async (): Promise<Signer & { id: string }> => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return {
    id: deviceIdOf(raw),
    publicKey: async () => raw,
    sign: async (bytes) => new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new Uint8Array(bytes))),
  }
}

const ws = new WebSocketTransport()
// DEBUG=1 prints every close a device sees, with its reason.
const transport: TransportAdapter = {
  connect: (url, on) =>
    ws.connect(url, {
      ...on,
      close: (reason) => {
        if (process.env.DEBUG) console.error(`close ${JSON.stringify(reason)}`)
        on.close(reason)
      },
    }),
}
const connect = (name: string, storage: MemoryStorage, replica: Replica, group = replica.group): Device => {
  const driver = new SyncDriver(replica, { transport, runtime, url: BASE + group, backoff: { base: 100, cap: 1000 } })
  driver.start()
  return { name, storage, replica, driver }
}

const create = async (name: string, key: Signer & { id: string }): Promise<{ storage: MemoryStorage; replica: Replica }> => {
  const storage = new MemoryStorage()
  const replica = await Replica.createGroup({ storage, runtime, signer: key }, { name, currency: 'EUR', member: 'Maya' })
  return { storage, replica }
}

const expense = (d: Device, amountMinor: number): ExpenseInput => ({
  amountMinor,
  payers: [{ member: d.replica.member, amountMinor }],
  split: { kind: 'equal', members: d.replica.getSnapshot().members.map((m) => m.id) },
  description: `${d.name}-${amountMinor}`,
  date: '2026-11-20',
})

const synced = (d: Device) => () => d.driver.status().held === 0 && d.driver.status().state === 'live'

const records = async (d: Device): Promise<Record[]> => {
  const out: Record[] = []
  for await (const batch of d.storage.load(d.replica.group)) out.push(...batch)
  return out
}

type Script = (send: (frame: unknown) => void, frames: { t: string; [k: string]: unknown }[]) => void

// A socket driven by hand. With `as`, it answers the challenge as that device and member
// before the script sees anything. Resolves with every frame it got and how it closed.
function raw(group: string, script: Script, options: { ms?: number; as?: { key: Signer; member: string; genesis?: string | undefined } } = {}) {
  return new Promise<{ frames: { t: string; [k: string]: unknown }[]; close?: { code: number; reason: string } }>((resolve) => {
    const frames: { t: string; [k: string]: unknown }[] = []
    const ws = new WebSocket(BASE + group)
    const send = (frame: unknown) => ws.send(typeof frame === 'string' ? frame : JSON.stringify(frame))
    const timer = setTimeout(() => {
      ws.close()
      resolve({ frames })
    }, options.ms ?? 3000)
    ws.onmessage = (e) => {
      const text = String(e.data)
      frames.push(JSON.parse(text))
      const challenge = frames.length === 1 ? parseChallenge(text) : undefined
      if (challenge !== undefined && options.as !== undefined) answerChallenge(options.as.key, challenge.nonce, options.as.member, options.as.genesis).then(send)
      else script(send, frames)
    }
    ws.onclose = (e) => {
      clearTimeout(timer)
      resolve({ frames, close: { code: e.code, reason: e.reason } })
    }
  })
}

const step = (text: string) => console.log(`✓ ${text}`)

const kinds = (frames: { t: string }[]) => frames.map((f) => f.t)

async function main(): Promise<void> {
  await start()

  const aKey = await signer()
  const { storage: aStorage, replica: aReplica } = await create('Lisbon', aKey)
  const group = aReplica.group
  const writer: Device = { name: 'a', storage: aStorage, replica: aReplica, driver: new SyncDriver(aReplica, { transport, runtime, url: '' }) }
  for (let i = 0; i < 300; i++) await aReplica.addExpense(expense(writer, 100 + i))
  const a = connect('a', aStorage, aReplica)
  await until('a to register the group and upload past one chunk', synced(a))
  step(`the first device registers a new group by trust on first use and uploads (${(await records(a)).length} records)`)

  await stop()
  await until('a to see the server gone', () => a.driver.status().state !== 'live')
  for (let i = 0; i < 3; i++) await a.replica.addExpense(expense(a, 3000 + i))
  assert.equal(a.driver.status().held, 3)
  await start()
  await until('a to sync after a restart', synced(a), 30_000)
  step('the binding and the records survive the server restarting; writes held offline go through after')

  const as = { key: aKey, member: aReplica.member }
  // Held open past the timeout while the device writes. The server closes at 10 s; Node's
  // WebSocket reports a close only once TCP closes, which here is ~10 s later (browsers
  // report it at 10–12 s).
  const silent = raw(group, () => undefined, { ms: 30_000 })
  for (let i = 0; i < 3; i++) await a.replica.addExpense(expense(a, 4000 + i))
  await until('a to sync while a socket waits unauthenticated', synced(a))
  const heard = await silent
  assert.deepEqual(kinds(heard.frames), ['challenge'], 'an unauthenticated socket hears only the challenge')
  assert.deepEqual(heard.close, { code: 4000, reason: 'stalled' }, 'and is closed as stalled')
  step('an unauthenticated socket receives only the challenge while the group is written to, then is closed as stalled')

  const stranger = await signer()
  const unbound = await raw(group, () => undefined, { as: { key: stranger, member: aReplica.member } })
  assert.deepEqual(kinds(unbound.frames), ['challenge'])
  assert.deepEqual(unbound.close, { code: 4000, reason: 'unauthorized' })
  const wrongMember = await raw(group, () => undefined, { as: { key: aKey, member: 'someone-else' } })
  assert.deepEqual(wrongMember.close, { code: 4000, reason: 'unauthorized' })
  step('an unbound device, and a bound device claiming another member, are refused before any record')

  // A group made offline that has never synced; another key holds its id and salt.
  const cKey = await signer()
  const c = await create('Faro', cKey)
  const salt = await c.storage.getMeta(genesisKey(c.replica.group))
  const squat = await raw(c.replica.group, () => undefined, { as: { key: stranger, member: c.replica.member, genesis: salt } })
  assert.deepEqual(kinds(squat.frames), ['challenge'])
  assert.deepEqual(squat.close, { code: 4000, reason: 'unauthorized' })
  const cDevice = connect('c', c.storage, c.replica)
  await until('the creator to register its group after the attempt', synced(cDevice))
  step("another key with an empty group's id and salt is refused; the creator then registers it")

  const bKey = await signer()
  const b = await create('Porto', bKey)
  const bDevice = connect('b', b.storage, b.replica)
  await until('b to register group B', synced(bDevice))
  const aInB = connect('a-in-b', aStorage, aReplica, b.replica.group)
  await until('a to be refused by group B', () => aInB.driver.status().state === 'stopped')
  assert.equal(aInB.driver.status().reason, 'unauthorized')
  step('a device of group A is refused by group B, and its driver stops')

  const received: Record[] = []
  await raw(
    group,
    (send, frames) => {
      const last = frames.at(-1)
      if (last?.t === 'ready') send({ t: 'hello', protocol: PROTOCOL, vector: {} })
      if (last?.t === 'records') {
        received.push(...(last.records as Record[]))
        send({ t: 'ack', vector: Object.fromEntries(received.map((r) => [r.dot.replica, r.dot.seq])) })
      }
    },
    { as },
  )
  const rebuilt = new RecordSet()
  for (const record of received) assert.equal(rebuilt.ingest(record), 'added', `${record.dot.replica}:${record.dot.seq} arrived before its past`)
  assert.deepEqual(received, rebuilt.delta({}))
  assert.equal(received.length, (await records(a)).length)
  step(`the delta arrives in (lamport, replica, seq) order (${received.length} records)`)

  const held = Object.fromEntries(received.map((r) => [r.dot.replica, r.dot.seq]))
  const first = received[0] as Record
  const next = (fields: Partial<Record>): Record => ({ dot: { replica: aKey.id, seq: (held[aKey.id] ?? 0) + 1 }, deps: held, author: aReplica.member, wall: 0, body: { type: 't' }, ...fields })
  const handshake = (then: unknown): Script => (send, frames) => {
    const last = frames.at(-1)
    if (last?.t === 'ready') send({ t: 'hello', protocol: PROTOCOL, vector: held })
    if (last?.t === 'ack' && frames.filter((f) => f.t === 'ack').length === 1) send(then)
  }
  const cases: [string, Script, string][] = [
    ['a frame that is not JSON', handshake('{'), 'malformed'],
    ['a record with an extra envelope field', handshake({ t: 'records', records: [{ ...next({}), lamport: 9 }] }), 'malformed'],
    ['a seq gap', handshake({ t: 'records', records: [next({ dot: { replica: aKey.id, seq: (held[aKey.id] ?? 0) + 2 }, deps: { ...held, [aKey.id]: (held[aKey.id] ?? 0) + 1 } })] }), 'declined'],
    ['deps not held', handshake({ t: 'records', records: [next({ deps: { ...held, nobody: 4 } })] }), 'declined'],
    ['a held dot with different content', handshake({ t: 'records', records: [{ ...first, body: { type: 'forged' } }] }), 'mismatch'],
    ['a record under another member as author', handshake({ t: 'records', records: [next({ author: 'someone-else' })] }), 'unauthorized'],
    ["a record from a device it is not", handshake({ t: 'records', records: [next({ dot: { replica: stranger.id, seq: 1 } })] }), 'unauthorized'],
    ['an older protocol', (send, frames) => frames.at(-1)?.t === 'ready' && send({ t: 'hello', protocol: MIN_PROTOCOL - 1, vector: {} }), 'protocol'],
    // As a second profile with the same key would say it (ADR-0009, fourth amendment).
    ['a hello whose digest disagrees with what the server holds', (send, frames) => frames.at(-1)?.t === 'ready' && send({ t: 'hello', protocol: PROTOCOL, vector: held, common: { [aKey.id]: held[aKey.id] ?? 0 }, digest: '0'.repeat(64) }), 'mismatch'],
  ]
  for (const [what, script, reason] of cases) {
    const result = await raw(group, script, { as })
    assert.deepEqual(result.close, { code: 4000, reason }, what)
    if (reason === 'protocol' || what.includes('digest')) assert.deepEqual(kinds(result.frames), ['challenge', 'ready'], 'no record before the hello is checked')
    step(`refuses ${what}: closed with ${reason}`)
  }

  const after: Record[] = []
  await raw(
    group,
    (send, frames) => {
      const last = frames.at(-1)
      if (last?.t === 'ready') send({ t: 'hello', protocol: PROTOCOL, vector: {} })
      if (last?.t === 'records') {
        after.push(...(last.records as Record[]))
        send({ t: 'ack', vector: Object.fromEntries(after.map((r) => [r.dot.replica, r.dot.seq])) })
      }
    },
    { as },
  )
  assert.deepEqual(after, received)
  step('nothing refused was stored')

  const join = async (token: string, name?: string) => {
    const storage = new MemoryStorage()
    return { storage, result: await Replica.join({ storage, runtime, signer: await signer(), transport, url: BASE + group }, { group, token, ...(name === undefined ? {} : { name }) }) }
  }
  const unknown = await join(toBase64Url(getRandomValues(new Uint8Array(16))))
  assert.deepEqual({ ...unknown.result, since: 0 }, { status: 'waiting', reason: 'not-known', since: 0 })
  step('a token the server has not learned answers not-known')

  const ben = await a.replica.addMember('Ben')
  const token = await a.replica.createInvite(ben)
  await until('a to upload the invite', synced(a))
  const { storage: dStorage, result } = await join(token, 'Ben K.')
  if (result.status !== 'joined') throw new Error(`join: ${result.status}`)
  assert.equal(result.replica.member, ben)
  const d = connect('d', dStorage, result.replica)
  await until('d to catch up', synced(d))
  for (let i = 0; i < 5; i++) {
    await a.replica.addExpense(expense(a, 5000 + i))
    await d.replica.addExpense(expense(d, 6000 + i))
  }
  const total = async () => (await records(a)).length === (await records(d)).length
  await until('a and d to converge', async () => synced(a)() && synced(d)() && (await total()))
  assert.deepEqual(d.replica.getSnapshot(), a.replica.getSnapshot())
  // Its bind names the invite, and its own name replaced the inviter's label (ADR-0021).
  assert.equal(a.replica.getSnapshot().members.find((m) => m.id === ben)?.name, 'Ben K.')
  const phone = a.replica.getSnapshot().people.find((p) => p.member === ben)?.phones[0]
  assert.equal(phone?.invite?.by, a.replica.member)
  assert.equal(phone?.was, 'Ben')
  step(`a second device joins by redeeming an invite; both write and converge (${(await records(d)).length} records)`)

  // The relay closes an unauthenticated socket's ping as malformed; only the platform's
  // auto-response answers it, without waking the object (ADR-0013).
  const pinged = await raw(group, (send, frames) => frames.length === 1 && send(PING), { ms: 2000 })
  assert.deepEqual(kinds(pinged.frames), ['challenge', 'pong'])
  assert.equal(pinged.close, undefined)
  step('the platform answers a ping by itself, before auth and without the relay')

  d.driver.adding(true)
  await until('a to hear that Ben is adding', () => a.driver.presence().includes(ben), 5000)
  assert.deepEqual(d.driver.presence(), [])
  d.driver.adding(false)
  await until('a to hear that Ben stopped', () => a.driver.presence().length === 0, 5000)
  step('one device adding is told to the other at once, and its stopping too')

  for (const x of [a, bDevice, aInB, cDevice, d]) x.driver.stop()
}

main()
  .then(async () => {
    await stop()
    rmSync(state, { recursive: true, force: true })
    console.log('wrangler dev: all checks passed')
  })
  .catch(async (error) => {
    console.error(error)
    await stop()
    rmSync(state, { recursive: true, force: true })
    process.exit(1)
  })
