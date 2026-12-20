// Fold time for one expense with many versions (ADR-0016): one phone adds it, then edits it
// N - 1 times, one at a time. The fold is quadratic to cubic in versions per expense; this
// decides whether the history needs memoising. Run: pnpm bench:versions [--json]
import { fold } from '../packages/chit/src/fold/index.ts'
import { ManualRuntime, MemorySigner, MemoryStorage } from '../packages/chit/src/memory.ts'
import { Replica, syncPort } from '../packages/chit/src/replica.ts'
import { RecordSet } from '../packages/chit/src/set.ts'
import { commit, machine } from './about.ts'

export const VERSIONS = { counts: [50, 100, 200, 400, 500], runs: 5 } as const

export type Versions = { versions: number; records: number; ms: number; json: number }

const median = (xs: readonly number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? Number.NaN

export async function versions(count: number): Promise<Versions> {
  const runtime = new ManualRuntime(1)
  const replica = await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('r0') }, { name: 'L', currency: 'EUR', member: 'Maya' })
  const other = await replica.addMember('Theo')
  const members = [replica.member, other]
  const input = (amountMinor: number) => ({ amountMinor, payers: [{ member: replica.member, amountMinor }], split: { kind: 'equal' as const, members }, description: 'Ferry', date: '2026-03-08' })
  const id = await replica.addExpense(input(1000))
  for (let v = 1; v < count; v++) {
    runtime.advance(1000)
    await replica.editExpense(id, input(1000 + v))
  }
  const records = syncPort(replica).delta({})
  const set = new RecordSet()
  for (const record of records) set.ingest(record)
  fold(set)
  const times: number[] = []
  for (let i = 0; i < VERSIONS.runs; i++) {
    const start = performance.now()
    fold(set)
    times.push(performance.now() - start)
  }
  return { versions: count, records: set.size, ms: median(times), json: new TextEncoder().encode(JSON.stringify(records)).length }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows: Versions[] = []
  for (const count of VERSIONS.counts) rows.push(await versions(count))
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows))
  else {
    console.log(`${machine()}; commit ${commit()}; median of ${VERSIONS.runs} after one warm-up`)
    console.log('versions  records  fold ms  records JSON bytes')
    for (const r of rows) console.log([String(r.versions).padStart(8), String(r.records).padStart(8), r.ms.toFixed(1).padStart(8), String(r.json).padStart(19)].join(' '))
  }
}
