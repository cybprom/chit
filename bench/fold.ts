// Full fold time and JSON size at 1k and 10k records, from the seeded workload the
// convergence suite uses (ARCHITECTURE §11). Run: pnpm bench:fold
import { execSync } from 'node:child_process'
import { cpus } from 'node:os'
import { seqOf } from '../packages/chit/src/clock.ts'
import { fold } from '../packages/chit/src/fold/index.ts'
import type { RecordSet } from '../packages/chit/src/set.ts'
import { operations, World } from '../packages/chit/test/workload.ts'

const SEED = 20261120
const PEERS = 4
const SIZES = [1_000, 10_000]

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

// Records held anywhere in the world.
const held = (world: World): number => {
  const replicas = new Set(world.peers.flatMap((p) => Object.keys(p.set.vector())))
  return [...replicas].reduce((sum, r) => sum + Math.max(...world.peers.map((p) => seqOf(p.set.vector(), r))), 0)
}

function build(target: number): RecordSet {
  const world = new World(PEERS, 'steady')
  const ops = operations(SEED, 'steady')
  while (held(world) < target) {
    const op = ops.next().value
    if (op !== undefined) world.apply(op)
  }
  world.settle(SEED)
  const first = world.peers[0]
  if (first === undefined) throw new Error('no peers')
  return first.set
}

const median = (xs: readonly number[]): number => {
  const sorted = [...xs].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN
}

function measure(set: RecordSet, runs: number): number {
  for (let i = 0; i < 3; i++) fold(set)
  const times: number[] = []
  for (let i = 0; i < runs; i++) {
    const start = performance.now()
    fold(set)
    times.push(performance.now() - start)
  }
  return median(times)
}

const commit = (): string => {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

console.log(`machine ${cpus()[0]?.model ?? 'unknown'}, node ${process.version} ${process.platform}-${process.arch}`)
console.log(`workload 'steady', seed ${SEED}, ${PEERS} peers, commit ${commit()}\n`)
console.log('records  expenses  most versions  fold ms (median)  records JSON bytes  bytes/record  view JSON bytes')
for (const size of SIZES) {
  const set = build(size)
  const records = set.records()
  const view = fold(set)
  const perExpense = new Map<string, number>()
  for (const { body } of records) {
    if (typeof body.expenseId === 'string') perExpense.set(body.expenseId, (perExpense.get(body.expenseId) ?? 0) + 1)
  }
  const ms = measure(set, size < 5_000 ? 21 : 7)
  const json = bytes(records)
  console.log(
    [
      String(set.size).padStart(7),
      String(view.expenses.length).padStart(9),
      String(Math.max(...perExpense.values())).padStart(14),
      ms.toFixed(1).padStart(17),
      String(json).padStart(19),
      (json / set.size).toFixed(0).padStart(13),
      String(bytes(view)).padStart(16),
    ].join(''),
  )
}
