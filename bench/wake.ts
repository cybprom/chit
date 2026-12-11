// Hibernation and wake cost (ADR-0017): one device fills a group with N records over one
// socket, then leaves it idle long enough for the object to sleep, and writes again. The
// socket must survive (one connect throughout), and the first ack after the idle is the
// wake: the object rebuilt from SQLite and the session resumed from its attachment.
// Server side, `wrangler tail` shows a `start` line per wake.
// Run: node bench/wake.ts --url wss://host/g/ [--records 10000] [--idle 70] [--wakes 3]
import { execSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import type { Runtime, Signer } from '../packages/chit/src/adapters.ts'
import { SyncDriver } from '../packages/chit/src/driver.ts'
import { MemoryStorage } from '../packages/chit/src/memory.ts'
import { Replica, syncPort } from '../packages/chit/src/replica.ts'
import { WebSocketTransport } from '../packages/chit-transport-ws/src/index.ts'
import { deleteGroup } from './cleanup.ts'
import { Light, zero } from './light.ts'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (test: () => boolean, ms: number) => {
  const end = performance.now() + ms
  while (!test()) {
    if (performance.now() > end) throw new Error('timed out')
    await sleep(2)
  }
}

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    records: { type: 'string', default: '10000' },
    idle: { type: 'string', default: '70' },
    wakes: { type: 'string', default: '3' },
    delete: { type: 'boolean', default: false },
  },
})
const url = values.url
if (url === undefined) throw new Error('--url is required: a wake needs a real Durable Object')
const total = Number(values.records)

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
const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer }, { name: 'Wake', currency: 'EUR', member: 'P0' })
const driver = new SyncDriver(replica, { transport: new WebSocketTransport(), runtime, url: url + replica.group })
driver.start()
await until(() => driver.status().state === 'live' && driver.status().held === 0, 30_000)
driver.stop()

const counts = zero()
const port = syncPort(replica)
const light = new Light(url + replica.group, signer, replica.member, port.replica, port.delta({}), counts)
light.start()
await until(() => light.live(), 30_000)

// About the size of a real expense record (bench/fold.ts: ~400 bytes).
const body = { type: 'bench.note', text: 'x'.repeat(300) }
const t0 = performance.now()
let last = 0
while (light.set.size < total) last = light.write(body)
await until(() => light.acked(last), 600_000)
console.log(`commit ${execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()}; ${light.set.size} records uploaded over one socket in ${((performance.now() - t0) / 1000).toFixed(1)} s`)

const ack = async (): Promise<number> => {
  const at = performance.now()
  const seq = light.write()
  await until(() => light.acked(seq), 120_000)
  return performance.now() - at
}
const warm = async () => {
  const xs: number[] = []
  for (let i = 0; i < 5; i++) xs.push(await ack())
  return xs.map((x) => x.toFixed(0)).join(', ')
}
console.log(`warm acks: ${await warm()} ms`)
for (let i = 0; i < Number(values.wakes); i++) {
  await sleep(Number(values.idle) * 1000)
  const open = light.connected()
  const cold = await ack()
  console.log(`after ${values.idle} s idle: socket ${open ? 'still open' : 'CLOSED'}; first ack ${cold.toFixed(0)} ms; then ${await warm()} ms; connects so far ${counts.connects}`)
}
light.stop()
if (values.delete) {
  await deleteGroup(url, replica.group)
  console.log(`group deleted; nothing left in its storage`)
}
process.exit(0)
