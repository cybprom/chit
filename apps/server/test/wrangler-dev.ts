// End to end under `wrangler dev`: Node devices running Replica + SyncDriver over the
// WebSocket transport, against the real Worker and Durable Object with local SQLite.
// Run: pnpm --filter chit-server test:dev
import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { getRandomValues } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type ExpenseInput, MemoryStorage, PROTOCOL, type Record, RecordSet, Replica, type Runtime, SyncDriver, type TransportAdapter } from 'chit-ledger'
import { WebSocketTransport } from 'chit-ledger-ws'
// Joining has no public API yet (ADR-0007): a device is given its member directly.
import { identityKey } from '../../../packages/chit/src/replica.ts'

const PORT = Number(process.env.PORT ?? 8787 + Math.floor(Math.random() * 1000))
const BASE = `ws://127.0.0.1:${PORT}/g/`
const state = mkdtempSync(join(tmpdir(), 'chit-wrangler-'))

const runtime: Runtime = {
  // Whole ms: the envelope requires an integer wall, and the Replica does not round.
  now: () => Date.now(),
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
const connect = (name: string, storage: MemoryStorage, replica: Replica): Device => {
  const driver = new SyncDriver(replica, { transport, runtime, url: BASE + replica.group, backoff: { base: 100, cap: 1000 } })
  driver.start()
  return { name, storage, replica, driver }
}

const join_ = async (name: string, group: string, member: string): Promise<Device> => {
  const storage = new MemoryStorage()
  await storage.setMeta(identityKey(group), member)
  return connect(name, storage, await Replica.open({ storage, runtime, replica: name }, group))
}

const expense = (d: Device, amountMinor: number): ExpenseInput => ({
  amountMinor,
  paidBy: d.replica.member,
  split: { kind: 'equal', members: d.replica.getSnapshot().members.map((m) => m.id) },
  description: `${d.name}-${amountMinor}`,
  date: '2026-11-20',
})

const view = (d: Device) => JSON.stringify(d.replica.getSnapshot())
const converged = (devices: Device[]) => () =>
  devices.every((d) => view(d) === view(devices[0] as Device) && d.driver.status().held === 0 && d.driver.status().state === 'live')

const records = async (d: Device): Promise<Record[]> => {
  const out: Record[] = []
  for await (const batch of d.storage.load(d.replica.group)) out.push(...batch)
  return out
}

// A socket driven by hand. Resolves with every frame it got and how it was closed.
function raw(group: string, script: (send: (frame: unknown) => void, frames: { t: string; [k: string]: unknown }[]) => void, ms = 3000) {
  return new Promise<{ frames: { t: string; [k: string]: unknown }[]; close?: { code: number; reason: string } }>((resolve) => {
    const frames: { t: string; [k: string]: unknown }[] = []
    const ws = new WebSocket(BASE + group)
    const send = (frame: unknown) => ws.send(typeof frame === 'string' ? frame : JSON.stringify(frame))
    const timer = setTimeout(() => {
      ws.close()
      resolve({ frames })
    }, ms)
    ws.onmessage = (e) => {
      frames.push(JSON.parse(String(e.data)))
      script(send, frames)
    }
    ws.onclose = (e) => {
      clearTimeout(timer)
      resolve({ frames, close: { code: e.code, reason: e.reason } })
    }
  })
}

const step = (text: string) => console.log(`✓ ${text}`)

async function main(): Promise<void> {
  await start()

  const aStorage = new MemoryStorage()
  const aReplica = await Replica.createGroup({ storage: aStorage, runtime, replica: 'a' }, { name: 'Lisbon', currency: 'EUR', member: 'Maya' })
  const group = aReplica.group
  const writer: Device = { name: 'a', storage: aStorage, replica: aReplica, driver: new SyncDriver(aReplica, { transport, runtime, url: '' }) }
  for (let i = 0; i < 300; i++) await aReplica.addExpense(expense(writer, 100 + i))
  const a = connect('a', aStorage, aReplica)
  const b = await join_('b', group, aReplica.member)
  await until('a and b to converge', converged([a, b]))
  await Promise.all([...Array.from({ length: 10 }, (_, i) => a.replica.addExpense(expense(a, 1000 + i))), ...Array.from({ length: 10 }, (_, i) => b.replica.addExpense(expense(b, 2000 + i)))])
  await until('concurrent writes to converge', converged([a, b]))
  step(`two Node clients converge through the server (${(await records(a)).length} records, catch-up past one chunk)`)

  await stop()
  await until('a to see the server gone', () => a.driver.status().state !== 'live')
  for (let i = 0; i < 3; i++) await a.replica.addExpense(expense(a, 3000 + i))
  assert.equal(a.driver.status().held, 3)
  await start()
  await until('a and b to converge after a restart', converged([a, b]), 30_000)
  step('records survive the server restarting; writes held offline go through after')

  const c = await join_('c', group, aReplica.member)
  await until('a late joiner to catch up', converged([a, b, c]))
  assert.deepEqual((await records(c)).length, (await records(a)).length)
  step('a late joiner receives everything')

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
    3000,
  )
  const rebuilt = new RecordSet()
  for (const record of received) assert.equal(rebuilt.ingest(record), 'added', `${record.dot.replica}:${record.dot.seq} arrived before its past`)
  assert.deepEqual(received, rebuilt.delta({}))
  assert.equal(received.length, (await records(a)).length)
  step(`the delta arrives in (lamport, replica, seq) order (${received.length} records)`)

  const first = (await records(a))[0] as Record
  const vectorBefore = JSON.stringify(c.replica.getSnapshot())
  const handshake = (then: unknown) => (send: (f: unknown) => void, frames: { t: string }[]) => {
    const last = frames.at(-1)
    if (last?.t === 'ready') send({ t: 'hello', protocol: PROTOCOL, vector: Object.fromEntries(received.map((r) => [r.dot.replica, r.dot.seq])) })
    if (last?.t === 'ack' && frames.filter((f) => f.t === 'ack').length === 1) send(then)
  }
  const cases: [string, Parameters<typeof raw>[1], string][] = [
    ['a frame that is not JSON', handshake('{'), 'malformed'],
    ['a record with an extra envelope field', handshake({ t: 'records', records: [{ dot: { replica: 'z', seq: 1 }, deps: {}, author: 'm', wall: 0, body: { type: 't' }, lamport: 9 }] }), 'malformed'],
    ['a seq gap', handshake({ t: 'records', records: [{ dot: { replica: 'z', seq: 2 }, deps: { z: 1 }, author: 'm', wall: 0, body: { type: 't' } }] }), 'declined'],
    ['deps not held', handshake({ t: 'records', records: [{ dot: { replica: 'z', seq: 1 }, deps: { nobody: 4 }, author: 'm', wall: 0, body: { type: 't' } }] }), 'declined'],
    ['a held dot with different content', handshake({ t: 'records', records: [{ ...first, body: { type: 'forged' } }] }), 'mismatch'],
    ['an older protocol', (send, frames) => frames.at(-1)?.t === 'ready' && send({ t: 'hello', protocol: PROTOCOL - 1, vector: {} }), 'protocol'],
  ]
  for (const [what, script, reason] of cases) {
    const result = await raw(group, script)
    assert.deepEqual(result.close, { code: 4000, reason }, what)
    if (reason === 'protocol') assert.deepEqual(result.frames.map((f) => f.t), ['ready'], 'no record before the protocol check')
    step(`refuses ${what}: closed with ${reason}`)
  }
  const d = await join_('d', group, aReplica.member)
  await until('a late joiner after the refusals', converged([a, b, c, d]))
  assert.equal(JSON.stringify(c.replica.getSnapshot()), vectorBefore)
  assert.equal((await records(d)).length, (await records(a)).length)
  step('nothing refused was stored or relayed')

  for (const x of [a, b, c, d]) x.driver.stop()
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
