// An idle open tab against the deployed relay (ADR-0013, ADR-0017): one real driver fills a
// group, then sits live and idle, pinging as the app does, and writes once at the end.
// The pings must be answered and the socket must stay up. Whether the pings cost requests
// or duration, and whether the object slept, is read afterwards from Cloudflare's
// per-minute analytics for the minutes printed here: an idle minute should show no inbound
// message and no active time, and the final write should rebuild the set (rows read ≈ the
// group's records), which happens only after a sleep.
// Run: node bench/idle.ts --url wss://host/g/ [--records 300] [--idle 180] [--delete]
import { parseArgs } from 'node:util'
import type { Runtime, Signer, TransportAdapter } from '../packages/chit/src/adapters.ts'
import { SyncDriver } from '../packages/chit/src/driver.ts'
import { MemoryStorage } from '../packages/chit/src/memory.ts'
import { PING, PONG } from '../packages/chit/src/presence.ts'
import { Replica, syncPort } from '../packages/chit/src/replica.ts'
import { WebSocketTransport } from '../packages/chit-transport-ws/src/index.ts'
import { deleteGroup } from './cleanup.ts'

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    records: { type: 'string', default: '300' },
    idle: { type: 'string', default: '180' },
    delete: { type: 'boolean', default: false },
  },
})
const url = values.url
if (url === undefined) throw new Error('--url is required')

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (test: () => boolean, ms: number) => {
  const end = performance.now() + ms
  while (!test()) {
    if (performance.now() > end) throw new Error('timed out')
    await sleep(5)
  }
}
const minute = () => new Date().toISOString().slice(0, 16)

const runtime: Runtime = {
  now: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  setTimer: (ms, fn) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
const signer: Signer = {
  publicKey: async () => raw,
  sign: async (bytes) => new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new Uint8Array(bytes))),
}

// Counts what crosses the socket: connects, pings out, pongs and other frames in.
const counts = { connects: 0, pings: 0, pongs: 0, other: 0 }
const ws = new WebSocketTransport()
const transport: TransportAdapter = {
  connect: (u, on) => {
    counts.connects += 1
    const link = ws.connect(u, {
      ...on,
      message: (text) => {
        if (text === PONG) counts.pongs += 1
        else counts.other += 1
        on.message(text)
      },
    })
    return {
      send: (text) => {
        if (text === PING) counts.pings += 1
        link.send(text)
      },
      close: () => link.close(),
    }
  },
}

const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer }, { name: 'Idle', currency: 'EUR', member: 'P0' })
for (let i = 1; i < Number(values.records); i++) await replica.addMember(`m${i}`)
const driver = new SyncDriver(replica, { transport, runtime, url: url + replica.group })
driver.start()
await until(() => driver.status().state === 'live' && driver.status().held === 0, 60_000)
const records = syncPort(replica).delta({}).length
console.log(`${minute()} uploaded ${records} records; live`)

// Let the object's last event pass before the window starts.
await sleep(15_000)
const before = { ...counts }
const from = minute()
await sleep(Number(values.idle) * 1000)
const to = minute()
const live = driver.status().state === 'live'
console.log(`idle window ${from} to ${to} UTC: ${counts.pings - before.pings} pings, ${counts.pongs - before.pongs} pongs, ${counts.other - before.other} other frames in; ${counts.connects} connect(s) in all; ${live ? 'still live' : 'NOT LIVE'}`)

const at = performance.now()
await replica.addMember('after')
await until(() => driver.status().held === 0, 60_000)
console.log(`${minute()} one write after the idle: acknowledged in ${(performance.now() - at).toFixed(0)} ms (a wake rebuilds ${records} rows)`)
driver.stop()
if (!live || counts.connects !== 1 || counts.pongs - before.pongs === 0) process.exitCode = 1

if (values.delete) {
  await sleep(5000)
  await deleteGroup(url, replica.group)
  console.log('group deleted; nothing left in its storage')
}
