import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { compareText, covers, dominates, seqOf } from './clock.ts'
import type { Record } from './record.ts'
import { RecordSet } from './set.ts'

// What a replica does when it writes: next seq, deps = all it holds.
const next = (set: RecordSet, replica: string): Record => ({
  dot: { replica, seq: seqOf(set.vector(), replica) + 1 },
  deps: set.vector(),
  author: `member-${replica}`,
  wall: 0,
  body: { type: 'test.note' },
})

const write = (set: RecordSet, replica: string): Record => {
  const record = next(set, replica)
  expect(set.ingest(record)).toBe('added')
  return record
}

const copy = (set: RecordSet): RecordSet => {
  const out = new RecordSet()
  out.merge(set)
  return out
}

const union = (a: RecordSet, b: RecordSet): RecordSet => {
  const out = copy(a)
  out.merge(b)
  return out
}

const expectSame = (a: RecordSet, b: RecordSet): void => {
  expect(a.records()).toEqual(b.records())
  expect(a.vector()).toEqual(b.vector())
}

// I2 and I17, checked from the outside: the vector describes the set exactly, and every
// record's deps are held.
const expectClosed = (set: RecordSet): void => {
  const vector = set.vector()
  const records = set.records()
  expect(records.length).toBe(Object.values(vector).reduce((sum, seq) => sum + seq, 0))
  expect(set.size).toBe(records.length)
  for (const record of records) {
    expect(covers(vector, record.dot)).toBe(true)
    expect(set.get(record.dot)).toBe(record)
    for (const [replica, seq] of Object.entries(record.deps)) expect(set.has({ replica, seq })).toBe(true)
  }
}

const lamportOf = (set: RecordSet, record: Record): number => {
  const lamport = set.lamportOf(record.dot)
  if (lamport === undefined) throw new Error('unreachable')
  return lamport
}

const expectDeltaOrder = (set: RecordSet, records: readonly Record[]): void => {
  for (let i = 1; i < records.length; i++) {
    const a = records[i - 1]
    const b = records[i]
    if (a === undefined || b === undefined) throw new Error('unreachable')
    const order = lamportOf(set, a) - lamportOf(set, b) || compareText(a.dot.replica, b.dot.replica) || a.dot.seq - b.dot.seq
    expect(order).toBeLessThan(0)
  }
}

// ---------- generated histories ----------

const PEERS = ['a', 'b', 'c', 'd'] as const

type Op = { kind: 'write'; peer: number } | { kind: 'send'; from: number; to: number; take: number | undefined }

const peerIndex = fc.nat(PEERS.length - 1)
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('write' as const), peer: peerIndex }) },
  {
    weight: 2,
    // take: how much of the delta gets through. undefined is all of it.
    arbitrary: fc.record({
      kind: fc.constant('send' as const),
      from: peerIndex,
      to: peerIndex,
      take: fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
    }),
  },
)
// size 'max': without it fast-check keeps arrays near ten long and most histories trivial.
const ops = fc.array(op, { maxLength: 60, size: 'max' })

// Four peers that write and send each other whole or cut-off deltas. Each ends with a
// different, causally closed set.
const play = (script: readonly Op[]): RecordSet[] => {
  const sets = PEERS.map(() => new RecordSet())
  const at = (i: number): RecordSet => {
    const set = sets[i]
    if (set === undefined) throw new Error('unreachable')
    return set
  }
  for (const step of script) {
    if (step.kind === 'write') {
      const name = PEERS[step.peer]
      if (name === undefined) throw new Error('unreachable')
      write(at(step.peer), name)
    } else {
      const to = at(step.to)
      for (const record of at(step.from).delta(to.vector()).slice(0, step.take)) expect(to.ingest(record)).toBe('added')
    }
  }
  return sets
}

const three = (sets: readonly RecordSet[]): [RecordSet, RecordSet, RecordSet] => {
  const [a, b, c] = sets
  if (a === undefined || b === undefined || c === undefined) throw new Error('unreachable')
  return [a, b, c]
}

const everything = (sets: readonly RecordSet[]): RecordSet => sets.reduce(union, new RecordSet())

const RUNS = { numRuns: 300 }

// ---------- cases ----------

describe('RecordSet', () => {
  it('starts empty', () => {
    const set = new RecordSet()
    expect(set.size).toBe(0)
    expect(set.vector()).toEqual({})
    expect(set.records()).toEqual([])
    expect(set.delta({})).toEqual([])
  })

  it('adds a record and then holds it', () => {
    const set = new RecordSet()
    const record = next(set, 'a')
    expect(set.ingest(record)).toBe('added')
    expect(set.ingest(record)).toBe('held')
    expect(set.size).toBe(1)
    expect(set.vector()).toEqual({ a: 1 })
    expect(set.lamportOf(record.dot)).toBe(1)
    expect(set.lamportOf({ replica: 'a', seq: 2 })).toBeUndefined()
    expect(set.has(record.dot)).toBe(true)
    expect(set.get(record.dot)).toBe(record)
    expect(set.has({ replica: 'a', seq: 2 })).toBe(false)
    expect(set.get({ replica: 'b', seq: 1 })).toBeUndefined()
  })

  it('declines a seq gap, and takes the record once the gap is filled (I2)', () => {
    const author = new RecordSet()
    const a1 = write(author, 'a')
    const a2 = write(author, 'a')
    const set = new RecordSet()
    expect(set.ingest(a2)).toBe('gap')
    expect(set.size).toBe(0)
    expect(set.vector()).toEqual({})
    expect(set.ingest(a1)).toBe('added')
    expect(set.ingest(a2)).toBe('added')
  })

  // ADR-0009 amendment: B:2 had seen A:2. Holding A:1 and B:1 there is no gap, and B:2
  // must still wait.
  it('declines a contiguous record whose deps are not all held (I17)', () => {
    const a = new RecordSet()
    const b = new RecordSet()
    const a1 = write(a, 'a')
    b.ingest(a1)
    const b1 = write(b, 'b')
    const a2 = write(a, 'a')
    b.ingest(a2)
    const b2 = write(b, 'b')
    expect(b2.deps).toEqual({ a: 2, b: 1 })

    const set = new RecordSet()
    expect(set.ingest(a1)).toBe('added')
    expect(set.ingest(b1)).toBe('added')
    expect(set.ingest(b2)).toBe('missing-deps')
    expect(set.vector()).toEqual({ a: 1, b: 1 })
    expect(set.ingest(a2)).toBe('added')
    expect(set.ingest(b2)).toBe('added')
    expectClosed(set)
  })

  it('reports a held dot offered with different content, and keeps its own (I1)', () => {
    const set = new RecordSet()
    const record = write(set, 'a')
    expect(set.ingest({ ...record, body: { type: 'test.other' } })).toBe('mismatch')
    expect(set.ingest({ ...record, wall: 5 })).toBe('mismatch')
    expect(set.ingest({ ...record, author: 'member-z' })).toBe('mismatch')
    expect(set.get(record.dot)).toBe(record)
    expect(set.size).toBe(1)
  })

  it('holds a record offered again as a different object with the same content', () => {
    const set = new RecordSet()
    write(set, 'b')
    const record = write(set, 'a')
    const again = { body: { type: 'test.note' }, wall: 0, author: 'member-a', deps: { b: 1 }, dot: { seq: 1, replica: 'a' } }
    expect(set.ingest(again)).toBe('held')
    expect(set.ingest(JSON.parse(JSON.stringify(record)))).toBe('held')
  })

  it('derives lamport as one more than the highest among the records the deps point at', () => {
    const a = new RecordSet()
    const b = new RecordSet()
    const b1 = write(b, 'b')
    const b2 = write(b, 'b')
    const b3 = write(b, 'b')
    const a1 = write(a, 'a')
    a.merge(b)
    const a2 = write(a, 'a')
    expect([a1, b1, b2, b3, a2].map((record) => a.lamportOf(record.dot))).toEqual([1, 1, 2, 3, 4])
  })

  // ingest trusts shape, so a record may reach it without its own previous seq in deps.
  it('puts a record after its own previous one even if its deps leave it out', () => {
    const set = new RecordSet()
    write(set, 'a')
    write(set, 'a')
    expect(set.ingest({ ...next(set, 'a'), deps: {} })).toBe('added')
    expect(set.lamportOf({ replica: 'a', seq: 3 })).toBe(3)
  })

  it('orders a delta by lamport, then replica, then seq', () => {
    const a = new RecordSet()
    const b = new RecordSet()
    const b1 = write(b, 'b')
    const b2 = write(b, 'b')
    const a1 = write(a, 'a')
    a.merge(b)
    const a2 = write(a, 'a')
    expect(a.delta({})).toEqual([a1, b1, b2, a2])
    expect(a.delta({ b: 1 })).toEqual([a1, b2, a2])
    expect(a.delta({ a: 1, b: 2 })).toEqual([a2])
    expect(a.records()).toEqual(a.delta({}))
  })

  it('breaks a lamport tie by replica before seq', () => {
    const a = new RecordSet()
    const b = new RecordSet()
    const c = new RecordSet()
    const a1 = write(a, 'a')
    const a2 = write(a, 'a')
    const c1 = write(c, 'c')
    b.merge(c)
    const b1 = write(b, 'b')
    a.merge(b)
    expect(a.lamportOf(a2.dot)).toBe(a.lamportOf(b1.dot))
    expect(a.records()).toEqual([a1, c1, a2, b1])
  })

  it('has nothing for a vector that is ahead of it', () => {
    const set = new RecordSet()
    write(set, 'a')
    expect(set.delta({ a: 5, z: 2 })).toEqual([])
  })

  it('treats a replica named like an inherited property as any other', () => {
    const a = new RecordSet()
    for (const replica of ['constructor', '__proto__', 'toString', 'constructor']) write(a, replica)
    expect(a.size).toBe(4)
    expectClosed(a)
    const b = new RecordSet()
    for (const record of a.delta(b.vector())) expect(b.ingest(record)).toBe('added')
    expect(b.records()).toEqual(a.records())
    expect(a.delta(b.vector())).toEqual([])
    expect(Object.keys(b.vector())).toEqual(['__proto__', 'constructor', 'toString'])
  })
})

describe('merge (I3)', () => {
  it('is commutative', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const [a, b] = three(play(script))
        expectSame(union(a, b), union(b, a))
      }),
      RUNS,
    )
  })

  it('is associative', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const [a, b, c] = three(play(script))
        expectSame(union(union(a, b), c), union(a, union(b, c)))
      }),
      RUNS,
    )
  })

  it('is idempotent', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const [a, b] = three(play(script))
        expectSame(union(a, a), a)
        expectSame(union(union(a, b), b), union(a, b))
      }),
      RUNS,
    )
  })

  it('is a union: it holds exactly what either side held, and stays closed', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const [a, b] = three(play(script))
        const both = union(a, b)
        expectClosed(both)
        for (const record of [...a.records(), ...b.records()]) expect(both.get(record.dot)).toBe(record)
        for (const record of both.records()) expect(a.has(record.dot) || b.has(record.dot)).toBe(true)
      }),
      RUNS,
    )
  })
})

describe('ingest (I2, I17)', () => {
  it('adds a record exactly when it is next in its sequence and its deps are held; otherwise changes nothing', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const sets = play(script)
        const [target] = three(sets)
        for (const record of everything(sets).records()) {
          const set = copy(target)
          const vector = set.vector()
          const have = seqOf(vector, record.dot.replica)
          const expected =
            record.dot.seq <= have ? 'held' : record.dot.seq > have + 1 ? 'gap' : dominates(vector, record.deps) ? 'added' : 'missing-deps'
          expect(set.ingest(record)).toBe(expected)
          if (expected === 'added') expect(set.size).toBe(target.size + 1)
          else expectSame(set, target)
          expectClosed(set)
        }
      }),
      RUNS,
    )
  })

  // About 2.5 s alone; under the parallel full suite it may hit the 5 s default.
  it('takes every record offered in a random order, when the declined ones are offered again', () => {
    const shuffled = ops.chain((script) => {
      const all = everything(play(script)).records()
      // Some records are offered twice.
      return fc.tuple(fc.constant(all), fc.shuffledSubarray([...all, ...all], { minLength: all.length }))
    })
    fc.assert(
      fc.property(shuffled, ([all, offers]) => {
        const set = new RecordSet()
        let queue = [...offers, ...all]
        while (queue.length > 0) {
          const declined: Record[] = []
          for (const record of queue) {
            const result = set.ingest(record)
            expect(result).not.toBe('mismatch')
            if (result === 'gap' || result === 'missing-deps') declined.push(record)
            expectClosed(set)
          }
          // Each pass must place at least one record, or the offers would never drain.
          expect(declined.length).toBeLessThan(queue.length)
          queue = declined
        }
        expect(set.records()).toEqual(all)
      }),
      RUNS,
    )
  }, 30_000)
})

describe('preview', () => {
  const altered = (record: Record): Record => ({ ...record, body: { type: 'test.altered' } })

  it('says what ingesting the records in turn would say, and changes nothing', () => {
    const offered = ops.chain((script) => {
      const sets = play(script)
      const all = everything(sets).records()
      const [target] = three(sets)
      const pool = [...all, ...all, ...all.slice(0, 2).map(altered)]
      return fc.tuple(fc.constant(target), fc.shuffledSubarray(pool, { minLength: 0 }))
    })
    let mismatches = 0
    let declines = 0
    fc.assert(
      fc.property(offered, ([target, offers]) => {
        const before = target.records()
        const results = target.preview(offers)
        expectSame(target, copy(target))
        expect(target.records()).toEqual(before)
        const set = copy(target)
        expect(results).toEqual(offers.map((record) => set.ingest(record)))
        mismatches += results.filter((r) => r === 'mismatch').length
        declines += results.filter((r) => r === 'gap' || r === 'missing-deps').length
      }),
      RUNS,
    )
    expect(mismatches).toBeGreaterThan(10)
    expect(declines).toBeGreaterThan(10)
  })

  it('counts records earlier in the same batch as held', () => {
    const set = new RecordSet()
    const source = new RecordSet()
    const a1 = write(source, 'a')
    const b1 = write(source, 'b')
    const a2 = write(source, 'a')
    expect(set.preview([a1, b1, a2, a1, altered(b1)])).toEqual(['added', 'added', 'added', 'held', 'mismatch'])
    expect(set.preview([a2, b1, a1])).toEqual(['gap', 'missing-deps', 'added'])
    expect(set.size).toBe(0)
  })
})

describe('delta', () => {
  it('returns exactly the records the vector lacks, in (lamport, replica, seq) order', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const [a, b] = three(play(script))
        const vector = b.vector()
        const delta = a.delta(vector)
        expectDeltaOrder(a, delta)
        expect(delta.length).toBe(a.records().filter((record) => !covers(vector, record.dot)).length)
        for (const record of delta) {
          expect(a.get(record.dot)).toBe(record)
          expect(covers(vector, record.dot)).toBe(false)
        }
      }),
      RUNS,
    )
  })

  it('leaves the receiver causally closed after any prefix (I17)', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const [a, b] = three(play(script))
        const receiver = copy(b)
        for (const record of a.delta(receiver.vector())) {
          expect(receiver.ingest(record)).toBe('added')
          expectClosed(receiver)
        }
      }),
      RUNS,
    )
  })

  it('puts every record after its whole causal past', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const all = everything(play(script)).records()
        all.forEach((record, i) => {
          for (const earlier of all.slice(i + 1)) expect(covers(record.deps, earlier.dot)).toBe(false)
        })
      }),
      RUNS,
    )
  })

  it('gives a record the same lamport in every set that holds it, above its whole past', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const sets = play(script)
        const all = everything(sets)
        for (const record of all.records()) {
          const lamport = lamportOf(all, record)
          for (const set of sets) if (set.has(record.dot)) expect(set.lamportOf(record.dot)).toBe(lamport)
          const past = all.records().filter((other) => covers(record.deps, other.dot))
          expect(lamport).toBe(1 + Math.max(0, ...past.map((other) => lamportOf(all, other))))
        }
      }),
      RUNS,
    )
  })

  it('makes two sets equal when they exchange deltas', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const sets = play(script)
        const a = copy(three(sets)[0])
        const b = copy(three(sets)[1])
        const toB = a.delta(b.vector())
        const toA = b.delta(a.vector())
        for (const record of toB) expect(b.ingest(record)).toBe('added')
        for (const record of toA) expect(a.ingest(record)).toBe('added')
        expectSame(a, b)
        expect(a.delta(b.vector())).toEqual([])
        expect(b.delta(a.vector())).toEqual([])
      }),
      RUNS,
    )
  })
})

// A record set's fingerprint over the dots a vector names (ADR-0009, fourth amendment).
describe('digest', () => {
  const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  const meet = (a: { [r: string]: number }, b: { [r: string]: number }) =>
    Object.fromEntries(Object.keys(a).flatMap((r) => (Math.min(seqOf(a, r), seqOf(b, r)) > 0 ? [[r, Math.min(seqOf(a, r), seqOf(b, r))]] : [])))

  it('is the SHA-256 of nothing for an empty set or an empty vector', () => {
    const set = new RecordSet()
    expect(set.digest({})).toBe(EMPTY)
    write(set, 'a')
    expect(set.digest({})).toBe(EMPTY)
  })

  it('is the same for two sets with the same records, whatever order they arrived in', () => {
    fc.assert(
      fc.property(ops, (script) => {
        const all = everything(play(script))
        const reversed = new RecordSet()
        const replicas = Object.keys(all.vector()).sort().reverse()
        // Another causal order: drain replicas in reverse name order, as deps allow.
        let queue = all.records()
        while (queue.length > 0) {
          queue.sort((x, y) => replicas.indexOf(x.dot.replica) - replicas.indexOf(y.dot.replica))
          queue = queue.filter((r) => reversed.ingest(r) !== 'added')
        }
        expect(reversed.digest(all.vector())).toBe(all.digest(all.vector()))
      }),
      RUNS,
    )
  })

  it('counts only the records the vector covers, so two peers agree on what both hold', () => {
    let compared = 0
    fc.assert(
      fc.property(ops, (script) => {
        const [a, b] = three(play(script))
        const common = meet(a.vector(), b.vector())
        if (Object.keys(common).length > 0) compared += 1
        expect(a.digest(common)).toBe(b.digest(common))
      }),
      RUNS,
    )
    // The property means little if most histories share nothing.
    expect(compared).toBeGreaterThan(RUNS.numRuns / 3)
  })

  it('ignores the order keys were written in, as sameContent does', () => {
    const a = new RecordSet()
    const b = new RecordSet()
    a.ingest({ dot: { replica: 'r', seq: 1 }, deps: {}, author: 'm', wall: 5, body: { type: 't', x: 1, y: [1, { p: 'é', q: '😀' }] } })
    b.ingest({ body: { y: [1, { q: '😀', p: 'é' }], x: 1, type: 't' }, wall: 5, author: 'm', deps: {}, dot: { seq: 1, replica: 'r' } } as Record)
    expect(b.digest({ r: 1 })).toBe(a.digest({ r: 1 }))
  })

  it.each([
    ['author', { author: 'other' }],
    ['wall', { wall: 6 }],
    ['body', { body: { type: 't', x: 2, s: 'e' } }],
    ['a string in the body, by one accent', { body: { type: 't', x: 1, s: 'é' } }],
    ['deps', { deps: { q: 1 } }],
  ])('differs when one record under one dot differs in its %s', (_, change) => {
    const base: Record = { dot: { replica: 'r', seq: 1 }, deps: {}, author: 'm', wall: 5, body: { type: 't', x: 1, s: 'e' } }
    const a = new RecordSet()
    const b = new RecordSet()
    for (const set of [a, b]) set.ingest({ dot: { replica: 'q', seq: 1 }, deps: {}, author: 'm', wall: 0, body: { type: 't' } })
    a.ingest(base)
    b.ingest({ ...base, ...change })
    expect(b.digest({ q: 1, r: 1 })).not.toBe(a.digest({ q: 1, r: 1 }))
    expect(b.digest({ q: 1 })).toBe(a.digest({ q: 1 }))
  })

  it('is the same however often it is asked, and after the set grows past the vector', () => {
    const set = new RecordSet()
    write(set, 'a')
    write(set, 'b')
    const vector = set.vector()
    const first = set.digest(vector)
    write(set, 'a')
    expect(set.digest(vector)).toBe(first)
    expect(set.digest(set.vector())).not.toBe(first)
  })

  it('throws for a vector naming a record the set does not hold', () => {
    const set = new RecordSet()
    write(set, 'a')
    expect(() => set.digest({ a: 2 })).toThrow()
    expect(() => set.digest({ b: 1 })).toThrow()
  })
})
