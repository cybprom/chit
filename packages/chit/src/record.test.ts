import { describe, expect, it } from 'vitest'
import { isRecord } from './record.ts'

const valid = () => ({
  dot: { replica: 'b', seq: 2 },
  deps: { a: 3, b: 1 },
  lamport: 4,
  author: 'member-1',
  wall: 1_800_000_000_000,
  body: { type: 'member.add', memberId: 'member-2', name: 'Ada' },
})

const without = (field: string) => Object.fromEntries(Object.entries(valid()).filter(([k]) => k !== field))

describe('isRecord', () => {
  it('accepts a well-formed envelope', () => {
    expect(isRecord(valid())).toBe(true)
  })

  it('accepts a first record with empty deps', () => {
    expect(isRecord({ ...valid(), dot: { replica: 'b', seq: 1 }, deps: {}, lamport: 1 })).toBe(true)
  })

  it('accepts what JSON carries back', () => {
    expect(isRecord(JSON.parse(JSON.stringify(valid())))).toBe(true)
  })

  it.each([null, undefined, 'record', 7, [], [valid()]])('rejects %j', (input) => {
    expect(isRecord(input)).toBe(false)
  })

  it.each(['dot', 'deps', 'lamport', 'author', 'wall', 'body'])('rejects an envelope without %s', (field) => {
    expect(isRecord(without(field))).toBe(false)
  })

  it('rejects a field the envelope does not have', () => {
    expect(isRecord({ ...valid(), parents: [] })).toBe(false)
    expect(isRecord({ ...valid(), dot: { replica: 'b', seq: 2, extra: 1 } })).toBe(false)
  })

  it.each([
    ['an empty replica', { replica: '', seq: 2 }],
    ['a non-string replica', { replica: 5, seq: 2 }],
    ['seq 0', { replica: 'b', seq: 0 }],
    ['a negative seq', { replica: 'b', seq: -1 }],
    ['a fractional seq', { replica: 'b', seq: 1.5 }],
    ['a seq beyond safe integers', { replica: 'b', seq: 2 ** 53 }],
    ['a string seq', { replica: 'b', seq: '2' }],
    ['no dot object', 'b:2'],
  ])('rejects a dot with %s', (_name, dot) => {
    expect(isRecord({ ...valid(), dot })).toBe(false)
  })

  it.each([
    ['an array', []],
    ['null', null],
    ['a zero entry', { a: 0, b: 1 }],
    ['a negative entry', { a: -1, b: 1 }],
    ['a fractional entry', { a: 1.5, b: 1 }],
    ['a string entry', { a: '3', b: 1 }],
    ['an empty replica id', { '': 1, b: 1 }],
  ])('rejects deps that are %s', (_name, deps) => {
    expect(isRecord({ ...valid(), deps })).toBe(false)
  })

  // deps is what the author had seen, and seqs are contiguous (I2): the author of seq n
  // had seen exactly its own n - 1.
  it.each([
    ['it had not seen its own previous record', { a: 3 }],
    ['it skipped one of its own records', { a: 3, b: 0 }],
    ['it had seen itself', { a: 3, b: 2 }],
    ['it had seen its own future', { a: 3, b: 7 }],
  ])('rejects a record that says %s', (_name, deps) => {
    expect(isRecord({ ...valid(), dot: { replica: 'b', seq: 2 }, deps })).toBe(false)
  })

  it('rejects a first record that claims an earlier one of its own', () => {
    expect(isRecord({ ...valid(), dot: { replica: 'b', seq: 1 }, deps: { b: 1 } })).toBe(false)
  })

  it.each([0, -1, 1.5, 2 ** 53, '4', null])('rejects lamport %j', (lamport) => {
    expect(isRecord({ ...valid(), lamport })).toBe(false)
  })

  it.each(['', 5, null])('rejects author %j', (author) => {
    expect(isRecord({ ...valid(), author })).toBe(false)
  })

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, '1800000000000', null])('rejects wall %j', (wall) => {
    expect(isRecord({ ...valid(), wall })).toBe(false)
  })

  it.each([
    ['null', null],
    ['an array', []],
    ['a string', 'member.add'],
    ['without a type', { memberId: 'member-2' }],
    ['with an empty type', { type: '' }],
    ['with a non-string type', { type: 3 }],
  ])('rejects a body that is %s', (_name, body) => {
    expect(isRecord({ ...valid(), body })).toBe(false)
  })

  it('does not judge what a body means', () => {
    expect(isRecord({ ...valid(), body: { type: 'not.a.known.type', anything: [1, 2] } })).toBe(true)
  })

  it('reads a replica named like an inherited property as any other', () => {
    const input = JSON.parse('{"dot":{"replica":"__proto__","seq":2},"deps":{"__proto__":1},"lamport":2,"author":"m","wall":0,"body":{"type":"x"}}')
    expect(isRecord(input)).toBe(true)
    expect(isRecord({ ...valid(), dot: { replica: 'constructor', seq: 1 }, deps: {} })).toBe(true)
    expect(isRecord({ ...valid(), dot: { replica: 'constructor', seq: 2 }, deps: {} })).toBe(false)
  })
})
