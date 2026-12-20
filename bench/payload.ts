// Sync payload after N minutes offline (ARCHITECTURE §11): two phones of two members share a
// group through the in-memory relay on a manual clock. Phone A goes offline; both keep writing,
// one record a minute each (three in four a new expense, one in four an edit of an earlier one);
// A comes back. Counted: A's frames, bytes and records each way until both hold the same set.
// Run: pnpm bench:payload [--json]
import { dominates } from '../packages/chit/src/clock.ts'
import { SyncDriver } from '../packages/chit/src/driver.ts'
import { ManualRuntime, MemoryHub, MemorySigner, MemoryStorage } from '../packages/chit/src/memory.ts'
import type { Metrics } from '../packages/chit/src/metrics.ts'
import { identityKey, Replica, syncPort } from '../packages/chit/src/replica.ts'
import { commit, machine } from './about.ts'

export const PAYLOAD = { seed: 20261220, minutes: [5, 30, 120], perMinute: 1, editShare: 0.25 } as const

const WORDS = ['Groceries', 'Taxi', 'Dinner at Ramiro', 'Fuel', 'Museum tickets', 'Coffee', 'Ferry to Belém', 'Pharmacy', 'Bakery', 'Tram passes']

export type Payload = { minutes: number; written: { a: number; b: number }; in: { frames: number; bytes: number; records: number }; out: { frames: number; bytes: number; records: number } }

export async function payload(minutes: number, seed: number = PAYLOAD.seed): Promise<Payload> {
  const runtime = new ManualRuntime(seed)
  const hub = new MemoryHub(runtime)
  let state = seed >>> 0 || 1
  const random = (): number => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    state >>>= 0
    return state / 2 ** 32
  }

  const count = { on: false, in: { frames: 0, bytes: 0, records: 0 }, out: { frames: 0, bytes: 0, records: 0 } }
  const metrics: Metrics = {
    syncBytes: (direction, n) => {
      if (!count.on) return
      count[direction].frames += 1
      count[direction].bytes += n
    },
    syncRecords: (direction, n) => {
      if (count.on) count[direction].records += n
    },
  }
  const options = { transport: hub.transport(), runtime, url: 'memory://group' }

  const a = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('a') }, { name: 'Lisbon, March', currency: 'EUR', member: 'Aleks R.' })
  const theo = await a.addMember('Theo B.')
  const bStorage = new MemoryStorage()
  await bStorage.setMeta(identityKey(a.group), theo)
  const b = await Replica.open({ storage: bStorage, runtime, signer: new MemorySigner('b') }, a.group)
  const aDriver = new SyncDriver(a, { ...options, metrics })
  const bDriver = new SyncDriver(b, options)
  const members = [a.member, theo]

  const settle = async (ms: number) => {
    for (let t = 0; t < ms; t += 100) {
      runtime.advance(100)
      for (let i = 0; i < 3; i++) {
        await aDriver.idle()
        await bDriver.idle()
      }
    }
  }
  const same = () => {
    const [va, vb] = [syncPort(a).vector(), syncPort(b).vector()]
    return dominates(va, vb) && dominates(vb, va)
  }

  aDriver.start()
  bDriver.start()
  await settle(2_000)
  if (!same()) throw new Error('phones did not converge before going offline')

  const mine = { a: [] as string[], b: [] as string[] }
  const write = async (replica: Replica, ids: string[]) => {
    const amountMinor = 100 + Math.floor(random() * 19_900)
    const payer = members[Math.floor(random() * members.length)] ?? a.member
    const input = { amountMinor, payers: [{ member: payer, amountMinor }], split: { kind: 'equal' as const, members }, description: WORDS[Math.floor(random() * WORDS.length)] ?? 'Groceries', date: '2026-03-08' }
    const earlier = ids[Math.floor(random() * ids.length)]
    if (earlier !== undefined && random() < PAYLOAD.editShare) await replica.editExpense(earlier, input)
    else ids.push(await replica.addExpense(input))
  }

  aDriver.stop()
  const written = { a: 0, b: 0 }
  for (let minute = 0; minute < minutes; minute++) {
    for (let i = 0; i < PAYLOAD.perMinute; i++) {
      await write(a, mine.a)
      await write(b, mine.b)
      written.a += 1
      written.b += 1
    }
    await settle(60_000)
  }

  count.on = true
  aDriver.start()
  for (let waited = 0; !same() || aDriver.status().state !== 'live'; waited += 100) {
    if (waited > 120_000) throw new Error('A did not converge after reconnecting')
    await settle(100)
  }
  count.on = false
  aDriver.stop()
  bDriver.stop()
  return { minutes, written, in: count.in, out: count.out }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows: Payload[] = []
  for (const minutes of PAYLOAD.minutes) rows.push(await payload(minutes))
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows))
  else {
    console.log(`${machine()}; commit ${commit()}; seed ${PAYLOAD.seed}`)
    console.log('minutes  written A/B   in: frames bytes records    out: frames bytes records')
    for (const r of rows) console.log([String(r.minutes).padStart(7), `${r.written.a}/${r.written.b}`.padStart(12), String(r.in.frames).padStart(11), String(r.in.bytes).padStart(8), String(r.in.records).padStart(8), String(r.out.frames).padStart(13), String(r.out.bytes).padStart(8), String(r.out.records).padStart(8)].join(' '))
  }
}
