// Reconnect storm (ADR-0013): 30 phones, each with an hour of writes made offline, connect
// within one second; time until every one holds what all of them wrote, the frames and
// bytes that took, and how quickly a 31st phone, live throughout, has its writes
// acknowledged meanwhile. Each phone is a worker thread with its own Replica, SyncDriver
// and WebSocket, so their folds run in parallel as on real phones.
// Run: pnpm bench:storm [--url wss://host/g/] [--runs 20] [--clients 30] [--rate 60]
// Without --url it starts its own `wrangler dev` on a throwaway store.
import { type ChildProcess, execSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Runtime, Signer } from '../packages/chit/src/adapters.ts'
import { dominates, type VersionVector } from '../packages/chit/src/clock.ts'
import { BACKOFF, SyncDriver } from '../packages/chit/src/driver.ts'
import { MemoryStorage } from '../packages/chit/src/memory.ts'
import type { Metrics } from '../packages/chit/src/metrics.ts'
import { Replica, syncPort } from '../packages/chit/src/replica.ts'
import { CHUNK } from '../packages/chit/src/sync.ts'
import { WebSocketTransport } from '../packages/chit-transport-ws/src/index.ts'
import { deleteGroup, rowsFor } from './cleanup.ts'
import { type Counts, Light, zero } from './light.ts'

const now = (): number => performance.timeOrigin + performance.now()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))


type Command =
  | { readonly cmd: 'create'; readonly invites: number }
  | { readonly cmd: 'join'; readonly group: string; readonly token: string }
  | { readonly cmd: 'offline'; readonly writes: number }
  | { readonly cmd: 'storm'; readonly at: number; readonly target: VersionVector }
  | { readonly cmd: 'observe'; readonly every: number }
  | { readonly cmd: 'report' }

type Reply =
  | { readonly kind: 'created'; readonly group: string; readonly tokens: string[]; readonly vector: VersionVector }
  | { readonly kind: 'joined'; readonly vector: VersionVector }
  | { readonly kind: 'written'; readonly vector: VersionVector }
  | { readonly kind: 'converged'; readonly at: number }
  | { readonly kind: 'report'; readonly counts: Counts; readonly acks: { readonly at: number; readonly ms: number }[] }
  | { readonly kind: 'error'; readonly message: string }

// `light`: the phone syncs as a bare protocol client, without a fold, once it has joined.
type Setup = { readonly url: string; readonly seed: number; readonly light: boolean }

// ---- one phone ----

async function phone({ url, seed, light }: Setup): Promise<void> {
  const port = parentPort
  if (port === null) return
  let state = seed >>> 0 || 1
  const random = (): number => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    state >>>= 0
    return state / 2 ** 32
  }
  const runtime: Runtime = {
    now: () => Date.now(),
    randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
    setTimer: (ms, fn) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }
  const counts: Counts = zero()
  let counting = false
  const metrics: Metrics = {
    syncBytes: (direction, n) => {
      if (!counting) return
      if (direction === 'in') {
        counts.framesIn += 1
        counts.bytesIn += n
      } else {
        counts.framesOut += 1
        counts.bytesOut += n
      }
    },
    syncRecords: (direction, n) => {
      if (counting && direction === 'in') counts.recordsIn += n
      else if (counting) counts.recordsOut += n
    },
    foldMs: (_records, ms) => {
      if (!counting) return
      counts.foldMs += ms
      counts.folds += 1
    },
  }
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const signer: Signer = {
    publicKey: async () => raw,
    sign: async (bytes) => new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new Uint8Array(bytes))),
  }
  const ws = new WebSocketTransport()
  const transport = {
    connect: (u: string, on: Parameters<WebSocketTransport['connect']>[1]) => {
      if (counting) counts.connects += 1
      return ws.connect(u, on)
    },
  }
  const storage = new MemoryStorage()
  const options = { storage, runtime, signer, metrics }
  let replica: Replica | undefined
  let driver: SyncDriver | undefined
  let bare: Light | undefined
  const bareOf = (r: Replica): Light => new Light(url + r.group, signer, r.member, syncPort(r).replica, syncPort(r).delta({}), counts)
  const acks: { at: number; ms: number }[] = []
  let observing: ReturnType<typeof setInterval> | undefined

  const reply = (r: Reply) => port.postMessage(r)
  const vector = (): VersionVector => bare?.set.vector() ?? (replica === undefined ? {} : syncPort(replica).vector())
  const drive = (r: Replica): SyncDriver => new SyncDriver(r, { transport, runtime, url: url + r.group, metrics })
  const until = async (test: () => boolean, ms = 60_000) => {
    const end = now() + ms
    while (!test()) {
      if (now() > end) throw new Error('timed out')
      await sleep(5)
    }
  }
  const settled = () => driver?.status().state === 'live' && driver.status().held === 0
  const expense = (r: Replica, amountMinor: number) => {
    const ids = r.getSnapshot().members.map((m) => m.id)
    const others = ids.filter((id) => id !== r.member)
    const split = [r.member]
    const extra = 1 + Math.floor(random() * 5)
    for (let i = 0; i < extra && others.length > 0; i++) split.push(...others.splice(Math.floor(random() * others.length), 1))
    return r.addExpense({
      amountMinor,
      payers: [{ member: r.member, amountMinor }],
      split: { kind: 'equal', members: split },
      description: `storm ${amountMinor}`,
      date: '2026-12-11',
    })
  }

  port.on('message', async (c: Command) => {
    try {
      switch (c.cmd) {
        case 'create': {
          const r = await Replica.createGroup(options, { name: 'Storm', currency: 'EUR', member: 'P0' })
          const tokens: string[] = []
          for (let i = 1; i <= c.invites; i++) tokens.push(await r.createInvite(await r.addMember(`P${i}`)))
          replica = r
          driver = drive(r)
          driver.start()
          await until(settled)
          return reply({ kind: 'created', group: r.group, tokens, vector: vector() })
        }
        case 'join': {
          const result = await Replica.join({ ...options, transport, url: url + c.group }, { group: c.group, token: c.token })
          if (result.status !== 'joined') throw new Error(`join: ${JSON.stringify(result)}`)
          replica = result.replica
          driver = drive(result.replica)
          driver.start()
          await until(settled)
          return reply({ kind: 'joined', vector: vector() })
        }
        case 'offline': {
          const r = replica
          if (r === undefined || driver === undefined) throw new Error('no replica')
          driver.stop()
          for (let i = 0; i < c.writes; i++) await expense(r, 100 + Math.floor(random() * 20_000))
          if (light) bare = bareOf(r)
          return reply({ kind: 'written', vector: vector() })
        }
        case 'storm': {
          const target = c.target
          counting = true
          await sleep(Math.max(0, c.at - now()))
          if (bare !== undefined) bare.start()
          else driver?.start()
          await until(() => dominates(vector(), target), 600_000)
          return reply({ kind: 'converged', at: now() })
        }
        case 'observe': {
          // Always bare: its own fold would be measured, not the server.
          const r = replica
          if (r === undefined || driver === undefined) throw new Error('no replica')
          driver.stop()
          const probe = bareOf(r)
          bare = probe
          probe.start()
          await until(() => probe.live())
          let busy = false
          observing = setInterval(async () => {
            if (busy) return
            busy = true
            const at = now()
            const seq = probe.write()
            await until(() => probe.acked(seq), 120_000).catch(() => undefined)
            acks.push({ at, ms: now() - at })
            busy = false
          }, c.every)
          return
        }
        case 'report':
          if (observing !== undefined) clearInterval(observing)
          driver?.stop()
          bare?.stop()
          return reply({ kind: 'report', counts, acks })
      }
    } catch (error) {
      reply({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  })
}

// ---- the harness ----

class Phone {
  readonly worker: Worker
  readonly #waiting: ((r: Reply) => void)[] = []

  constructor(setup: Setup) {
    this.worker = new Worker(new URL(import.meta.url), { workerData: setup })
    this.worker.on('message', (r: Reply) => this.#waiting.shift()?.(r))
    this.worker.on('error', (e) => this.#waiting.shift()?.({ kind: 'error', message: String(e) }))
  }

  ask<K extends Reply['kind']>(c: Command, kind: K): Promise<Extract<Reply, { kind: K }>> {
    return new Promise((resolve, reject) => {
      this.#waiting.push((r) => (r.kind === kind ? resolve(r as Extract<Reply, { kind: K }>) : reject(new Error(r.kind === 'error' ? r.message : `got ${r.kind}`))))
      this.worker.postMessage(c)
    })
  }

  tell(c: Command): void {
    this.worker.postMessage(c)
  }
}

const union = (vectors: readonly VersionVector[]): VersionVector => {
  const out: { [replica: string]: number } = {}
  for (const v of vectors) for (const [replica, seq] of Object.entries(v)) out[replica] = Math.max(out[replica] ?? 0, seq)
  return out
}

const quantile = (xs: readonly number[], q: number): number => {
  const sorted = [...xs].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? Number.NaN
}

type Run = {
  readonly ms: number
  readonly firstMs: number
  readonly records: number
  readonly frames: { readonly in: number; readonly out: number }
  readonly bytes: { readonly in: number; readonly out: number }
  readonly maxBytesInPerPhone: number
  readonly connects: number
  readonly foldMsPerPhone: number
  readonly before: readonly number[]
  readonly during: readonly number[]
  readonly group: string
}

async function run(url: string, clients: number, writes: number, seed: number, light: boolean, remove: boolean): Promise<Run> {
  let group: string | undefined
  const phones = Array.from({ length: clients + 1 }, (_, i) => new Phone({ url, seed: seed * 1000 + i, light }))
  try {
    const [creator, ...rest] = phones
    if (creator === undefined) throw new Error('no phones')
    const created = await creator.ask({ cmd: 'create', invites: clients }, 'created')
    group = created.group
    // Joined a few at a time: this is enrolment, not the storm.
    const joined: VersionVector[] = [created.vector]
    for (let i = 0; i < rest.length; i += 6) {
      const batch = rest.slice(i, i + 6)
      joined.push(...(await Promise.all(batch.map((p, j) => p.ask({ cmd: 'join', group: created.group, token: created.tokens[i + j] ?? '' }, 'joined')))).map((r) => r.vector))
    }
    const observer = phones[clients]
    const storm = phones.slice(0, clients)
    if (observer === undefined) throw new Error('no observer')
    // The observer stays live; the others go offline and write.
    const written = await Promise.all(storm.map((p) => p.ask({ cmd: 'offline', writes }, 'written')))
    const target = union([...joined, ...written.map((w) => w.vector)])
    const records = Object.values(target).reduce((a, b) => a + b, 0)
    observer.tell({ cmd: 'observe', every: 250 })
    await sleep(3000)
    const start = now() + 200
    const converged = await Promise.all(storm.map((p) => p.ask({ cmd: 'storm', at: start + Math.random() * 1000, target }, 'converged')))
    await sleep(1000)
    const reports = await Promise.all(phones.map((p) => p.ask({ cmd: 'report' }, 'report')))
    const stormReports = reports.slice(0, clients)
    const acks = reports[clients]?.acks ?? []
    const end = Math.max(...converged.map((c) => c.at))
    const sum = (f: (c: Counts) => number) => stormReports.reduce((s, r) => s + f(r.counts), 0)
    return {
      group: created.group,
      ms: end - start,
      firstMs: Math.min(...converged.map((c) => c.at)) - start,
      records,
      frames: { in: sum((c) => c.framesIn), out: sum((c) => c.framesOut) },
      bytes: { in: sum((c) => c.bytesIn), out: sum((c) => c.bytesOut) },
      maxBytesInPerPhone: Math.max(...stormReports.map((r) => r.counts.bytesIn)),
      connects: sum((c) => c.connects),
      foldMsPerPhone: sum((c) => c.foldMs) / clients,
      before: acks.filter((a) => a.at < start).map((a) => a.ms),
      during: acks.filter((a) => a.at >= start && a.at <= end).map((a) => a.ms),
    }
  } finally {
    await Promise.all(phones.map((p) => p.worker.terminate()))
    if (remove && group !== undefined) await deleteGroup(url, group)
  }
}

let server: ChildProcess | undefined

async function wranglerDev(): Promise<{ url: string; stop: () => Promise<void> }> {
  const port = 38787 + Math.floor(Math.random() * 1000)
  const state = mkdtempSync(join(tmpdir(), 'chit-storm-'))
  const child = spawn('pnpm', ['exec', 'wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', state, '--log-level', 'warn'], {
    cwd: new URL('../apps/server/', import.meta.url),
    stdio: 'ignore',
    detached: true,
  })
  server = child
  const end = now() + 60_000
  for (;;) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/`)).status === 404) break
    } catch {}
    if (now() > end) throw new Error('wrangler dev did not answer')
    await sleep(200)
  }
  return {
    url: `ws://127.0.0.1:${port}/g/`,
    stop: async () => {
      if (child.pid !== undefined) {
        const exited = new Promise((resolve) => child.once('exit', resolve))
        process.kill(-child.pid, 'SIGTERM')
        await exited
      }
      server = undefined
      rmSync(state, { recursive: true, force: true })
    },
  }
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KiB`
const ms = (n: number) => `${n.toFixed(0)} ms`

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      url: { type: 'string' },
      runs: { type: 'string', default: '20' },
      clients: { type: 'string', default: '30' },
      rate: { type: 'string', default: '60' },
      seed: { type: 'string', default: '20261211' },
      light: { type: 'boolean', default: false },
      // Delete each run's group afterwards (the benchmarks' Worker only; needs BENCH_TOKEN).
      delete: { type: 'boolean', default: false },
      // Stop before a run that could take the SQLite rows written past this many.
      budget: { type: 'string' },
      'rows-per-record': { type: 'string', default: '4.2' },
    },
  })
  const runs = Number(values.runs)
  const clients = Number(values.clients)
  const writes = Number(values.rate)
  const seed = Number(values.seed)
  const local = values.url === undefined ? await wranglerDev() : undefined
  const url = values.url ?? local?.url ?? ''
  const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  const dirty = execSync('git status --porcelain -- packages apps bench', { encoding: 'utf8' }).trim() === '' ? '' : ' (uncommitted changes)'
  console.log(`machine ${cpus()[0]?.model ?? '?'} ×${cpus().length}, node ${process.version} ${process.platform}-${process.arch}`)
  console.log(`server ${local === undefined ? url.replace(/^wss?:\/\/([^/]+).*/, '$1 (deployed)') : 'wrangler dev (local)'}; commit ${commit}${dirty}`)
  console.log(`${clients} phones + 1 live observer; ${writes} expenses each written offline (one a minute for an hour); connect within 1 s; ${values.light ? 'phones sync as bare protocol clients (no fold)' : 'phones are full Replicas'}; the observer is bare`)
  console.log(`client chunk ${CHUNK}, backoff base ${BACKOFF.base} cap ${BACKOFF.cap}; seed ${seed}\n`)
  console.log('run   converge  first  records  frames in/out   bytes in/out        max in/phone  connects  fold/phone  ack before p95  ack during p95/max')
  const results: Run[] = []
  try {
    const budget = values.budget === undefined ? Number.POSITIVE_INFINITY : Number(values.budget)
    const perRecord = Number(values['rows-per-record'])
    let spent = 0
    for (let i = 0; i < runs; i++) {
      // Until a run has, a run's size from its workload: offline writes, joins, the observer's.
      const next = rowsFor(results[0]?.records ?? clients * (writes + 3) + 100, perRecord)
      if (spent + next > budget) {
        console.log(`stopped before run ${i + 1}: ~${spent} rows written so far, the next would pass the budget of ${budget}`)
        break
      }
      const r = await run(url, clients, writes, seed + i, values.light, values.delete)
      spent += rowsFor(r.records, perRecord)
      results.push(r)
      console.log(
        `${String(i + 1).padStart(3)}  ${ms(r.ms).padStart(9)} ${ms(r.firstMs).padStart(7)} ${String(r.records).padStart(7)}  ${`${r.frames.in}/${r.frames.out}`.padStart(13)}  ${`${kb(r.bytes.in)}/${kb(r.bytes.out)}`.padStart(18)}  ${kb(r.maxBytesInPerPhone).padStart(12)}  ${String(r.connects).padStart(8)}  ${ms(r.foldMsPerPhone).padStart(10)}  ${ms(quantile(r.before, 0.95)).padStart(14)}  ${`${ms(quantile(r.during, 0.95))}/${ms(Math.max(...r.during))}`.padStart(18)}`,
      )
    }
  } finally {
    await local?.stop()
  }
  const all = (f: (r: Run) => number) => results.map(f)
  if (values.delete) console.log(`\nevery run's group deleted; nothing left in its storage`)
  console.log(`\nover ${results.length} runs (median / p95):`)
  console.log(`  time to convergence     ${ms(quantile(all((r) => r.ms), 0.5))} / ${ms(quantile(all((r) => r.ms), 0.95))}`)
  console.log(`  frames, all phones      in ${quantile(all((r) => r.frames.in), 0.5)}, out ${quantile(all((r) => r.frames.out), 0.5)} (median)`)
  console.log(`  bytes, all phones       in ${kb(quantile(all((r) => r.bytes.in), 0.5))}, out ${kb(quantile(all((r) => r.bytes.out), 0.5))} (median)`)
  const during = results.flatMap((r) => r.during)
  const before = results.flatMap((r) => r.before)
  console.log(`  31st phone's write acked before the storm  p50 ${ms(quantile(before, 0.5))}, p95 ${ms(quantile(before, 0.95))}, max ${ms(Math.max(...before))} (${before.length} writes)`)
  console.log(`  31st phone's write acked during the storm  p50 ${ms(quantile(during, 0.5))}, p95 ${ms(quantile(during, 0.95))}, max ${ms(Math.max(...during))} (${during.length} writes)`)
}

if (isMainThread) {
  main().catch(async (error) => {
    console.error(error)
    if (server?.pid !== undefined) process.kill(-server.pid, 'SIGTERM')
    process.exit(1)
  })
} else {
  void phone(workerData as Setup)
}
