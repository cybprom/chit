import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { compareDots, compareText, concurrent, covers, dominates, inPast, seqOf } from './clock.ts'

describe('compareText', () => {
  it('orders by code unit, not by locale', () => {
    expect(compareText('B', 'a')).toBeLessThan(0)
    expect(compareText('a', 'B')).toBeGreaterThan(0)
    expect(compareText('a', 'a')).toBe(0)
  })
})

describe('compareDots', () => {
  it('orders by replica, then by seq', () => {
    expect(compareDots({ replica: 'a', seq: 9 }, { replica: 'b', seq: 1 })).toBeLessThan(0)
    expect(compareDots({ replica: 'a', seq: 2 }, { replica: 'a', seq: 10 })).toBeLessThan(0)
    expect(compareDots({ replica: 'a', seq: 2 }, { replica: 'a', seq: 2 })).toBe(0)
  })

  it('is a total order', () => {
    const dot = fc.record({ replica: fc.constantFrom('a', 'b', 'c'), seq: fc.integer({ min: 1, max: 5 }) })
    fc.assert(
      fc.property(dot, dot, dot, (x, y, z) => {
        expect(Math.sign(compareDots(x, y)) + Math.sign(compareDots(y, x))).toBe(0)
        if (compareDots(x, y) <= 0 && compareDots(y, z) <= 0) expect(compareDots(x, z)).toBeLessThanOrEqual(0)
      }),
    )
  })
})

describe('seqOf', () => {
  it('is the highest seq seen from a replica, and 0 for one never seen', () => {
    expect(seqOf({ a: 3 }, 'a')).toBe(3)
    expect(seqOf({ a: 3 }, 'b')).toBe(0)
  })

  it('does not read inherited properties', () => {
    expect(seqOf({}, 'constructor')).toBe(0)
    expect(seqOf({}, 'toString')).toBe(0)
    expect(seqOf({}, '__proto__')).toBe(0)
  })
})

describe('covers', () => {
  it('holds for a dot at or below the vector entry', () => {
    expect(covers({ a: 2 }, { replica: 'a', seq: 1 })).toBe(true)
    expect(covers({ a: 2 }, { replica: 'a', seq: 2 })).toBe(true)
    expect(covers({ a: 2 }, { replica: 'a', seq: 3 })).toBe(false)
    expect(covers({ a: 2 }, { replica: 'b', seq: 1 })).toBe(false)
  })
})

describe('dominates', () => {
  it('holds when every entry of the second vector is covered by the first', () => {
    expect(dominates({ a: 2, b: 1 }, { a: 2 })).toBe(true)
    expect(dominates({ a: 2, b: 1 }, {})).toBe(true)
    expect(dominates({ a: 2 }, { a: 2, b: 1 })).toBe(false)
    expect(dominates({ a: 1, b: 5 }, { a: 2 })).toBe(false)
  })
})

describe('causal past', () => {
  const a1 = { dot: { replica: 'a', seq: 1 }, deps: {} }
  const b1 = { dot: { replica: 'b', seq: 1 }, deps: {} }
  const b2 = { dot: { replica: 'b', seq: 2 }, deps: { a: 1, b: 1 } }

  it('A is in the past of B iff B had seen A', () => {
    expect(inPast(a1.dot, b2)).toBe(true)
    expect(inPast(b2.dot, a1)).toBe(false)
  })

  it('a record is not in its own past', () => {
    expect(inPast(b2.dot, b2)).toBe(false)
  })

  it('two records are concurrent iff neither had seen the other', () => {
    expect(concurrent(a1, b1)).toBe(true)
    expect(concurrent(a1, b2)).toBe(false)
    expect(concurrent(b2, a1)).toBe(false)
  })
})
