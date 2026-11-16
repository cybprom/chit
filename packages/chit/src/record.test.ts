import { describe, expect, it } from 'vitest'
import { isRecord, sameContent } from './record.ts'

const valid = () => ({
  dot: { replica: 'b', seq: 2 },
  deps: { a: 3, b: 1 },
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
    expect(isRecord({ ...valid(), dot: { replica: 'b', seq: 1 }, deps: {} })).toBe(true)
  })

  it('accepts what JSON carries back', () => {
    expect(isRecord(JSON.parse(JSON.stringify(valid())))).toBe(true)
  })

  it.each([null, undefined, 'record', 7, [], [valid()]])('rejects %j', (input) => {
    expect(isRecord(input)).toBe(false)
  })

  it.each(['dot', 'deps', 'author', 'wall', 'body'])('rejects an envelope without %s', (field) => {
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

  // Derived at ingest, never carried (ADR-0002, second amendment).
  it('rejects an envelope that carries a lamport', () => {
    expect(isRecord({ ...valid(), lamport: 4 })).toBe(false)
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

  it('accepts a body type it does not know (I11)', () => {
    expect(isRecord({ ...valid(), body: { type: 'not.a.known.type', anything: [1, 2] } })).toBe(true)
  })

  it('reads a replica named like an inherited property as any other', () => {
    const input = JSON.parse('{"dot":{"replica":"__proto__","seq":2},"deps":{"__proto__":1},"author":"m","wall":0,"body":{"type":"x"}}')
    expect(isRecord(input)).toBe(true)
    expect(isRecord({ ...valid(), dot: { replica: 'constructor', seq: 1 }, deps: {} })).toBe(true)
    expect(isRecord({ ...valid(), dot: { replica: 'constructor', seq: 2 }, deps: {} })).toBe(false)
  })
})

describe('sameContent', () => {
  it('holds for the same values whatever the key order', () => {
    const a = valid()
    const b = { body: { name: 'Ada', memberId: 'member-2', type: 'member.add' }, wall: a.wall, author: a.author, deps: { b: 1, a: 3 }, dot: { seq: 2, replica: 'b' } }
    expect(sameContent(a, b)).toBe(true)
    expect(sameContent(a, JSON.parse(JSON.stringify(a)))).toBe(true)
  })

  it.each([
    ['a different body value', { body: { type: 'member.add', memberId: 'member-2', name: 'Bea' } }],
    ['a missing body field', { body: { type: 'member.add', memberId: 'member-2' } }],
    ['an extra body field', { body: { type: 'member.add', memberId: 'member-2', name: 'Ada', note: null } }],
    ['a different author', { author: 'member-9' }],
    ['a different wall', { wall: 1 }],
    ['different deps', { deps: { a: 2, b: 1 } }],
  ])('fails for %s', (_name, change) => {
    expect(sameContent(valid(), { ...valid(), ...change })).toBe(false)
  })

  it('keeps array order, and tells an array from an object', () => {
    expect(sameContent([1, 2], [2, 1])).toBe(false)
    expect(sameContent([1, 2], [1, 2])).toBe(true)
    expect(sameContent([1, 2], [1, 2, 3])).toBe(false)
    expect(sameContent([1, 2, 3], [1, 2])).toBe(false)
    expect(sameContent([], {})).toBe(false)
    expect(sameContent(null, {})).toBe(false)
    expect(sameContent({ a: undefined }, { b: undefined })).toBe(false)
  })
})
