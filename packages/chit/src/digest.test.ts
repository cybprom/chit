import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { canonical, utf8 } from './digest.ts'
import { sameContent } from './record.ts'

declare const TextEncoder: { new (): { encode(text: string): Uint8Array } }

// A JSON value with its object keys in another order, at every depth.
const shuffle = (x: unknown, flip: boolean): unknown => {
  if (Array.isArray(x)) return x.map((item) => shuffle(item, !flip))
  if (typeof x !== 'object' || x === null) return x
  const keys = Object.keys(x)
  if (flip) keys.reverse()
  return Object.fromEntries(keys.map((key) => [key, shuffle((x as { [k: string]: unknown })[key], !flip)]))
}

describe('utf8', () => {
  it('encodes as TextEncoder does, for every well-formed string', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (text) => {
      expect(utf8(text)).toEqual(new TextEncoder().encode(text))
    }), { numRuns: 1000 })
  })

  it('encodes one of each width', () => {
    expect([...utf8('aé€\u{1f600}')]).toEqual([0x61, 0xc3, 0xa9, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80])
  })
})

describe('canonical', () => {
  it('is JSON with keys sorted at every depth, arrays in order', () => {
    expect(canonical({ b: [{ z: 1, a: null }, 'x'], a: { d: true, c: -1.5 } })).toBe('{"a":{"c":-1.5,"d":true},"b":[{"a":null,"z":1},"x"]}')
  })

  it('agrees with sameContent: the same text exactly when the same content', () => {
    let different = 0
    fc.assert(
      fc.property(fc.jsonValue(), fc.jsonValue(), fc.boolean(), (a, b, flip) => {
        expect(canonical(shuffle(a, flip))).toBe(canonical(a))
        if (!sameContent(a, b)) different += 1
        expect(canonical(a) === canonical(b)).toBe(sameContent(a, b))
      }),
      { numRuns: 1000 },
    )
    expect(different).toBeGreaterThan(500)
  })
})
