// Full fold time and JSON size at 1k and 10k records, from the seeded workload the
// convergence suite uses (ARCHITECTURE §11), then simplification at the exact limit
// (ADR-0005, budget 50 ms). Run: pnpm bench:fold
import { execSync } from 'node:child_process'
import { cpus } from 'node:os'
import { seqOf } from '../packages/chit/src/clock.ts'
import type { Balance } from '../packages/chit/src/fold/balances.ts'
import { fold } from '../packages/chit/src/fold/index.ts'
import { EXACT_LIMIT, simplify } from '../packages/chit/src/fold/simplify.ts'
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

function measure(run: () => unknown, runs: number): number {
  for (let i = 0; i < 3; i++) run()
  const times: number[] = []
  for (let i = 0; i < runs; i++) {
    const start = performance.now()
    run()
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
  const ms = measure(() => fold(set), size < 5_000 ? 21 : 7)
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

// Positions at the exact limit: no zero-sum part but the whole (one long search), many
// zero-sum parts (most candidates per step), and mixed.
const positions = (amounts: readonly number[]): Balance[] => {
  const last = -amounts.reduce((sum, v) => sum + v, 0)
  return [...amounts, last].map((amountMinor, i) => ({ member: `m${String(i).padStart(2, '0')}`, amountMinor }))
}
const SHAPES: [string, Balance[]][] = [
  ['one part', positions([1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024])],
  ['six pairs', positions([1, -1, 1, -1, 1, -1, 1, -1, 1, -1, 1])],
  ['mixed', positions([500, -300, -200, 750, -750, 120, 80, -199, 1, -20, 18])],
]
console.log(`\nsimplify at ${EXACT_LIMIT} non-zero positions (budget 50 ms)`)
console.log('shape        transfers  ms (median)')
for (const [name, net] of SHAPES) {
  const plan = simplify(net, [])
  if (!plan.exact || net.length !== EXACT_LIMIT) throw new Error(`${name} is not at the exact limit`)
  if (name === 'one part' && plan.transfers.length !== EXACT_LIMIT - 1) throw new Error('one part split')
  const ms = measure(() => simplify(net, []), 51)
  console.log([name.padEnd(12), String(plan.transfers.length).padStart(10), ms.toFixed(2).padStart(13)].join(' '))
}
