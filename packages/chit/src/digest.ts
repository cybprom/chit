// A record's fingerprint, the same on every device whatever order its keys were written
// in (ADR-0009, fourth amendment).
import { sha256 } from './auth.ts'
import { compareText } from './clock.ts'
import { isObject, type Record } from './record.ts'

// JSON with keys sorted; arrays keep their order. Agrees with sameContent.
export const canonical = (x: unknown): string => {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`
  if (isObject(x)) {
    const keys = Object.keys(x).sort(compareText)
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(x[key])}`).join(',')}}`
  }
  return JSON.stringify(x)
}

// TextEncoder is not in the core's runtime (I14). Lone surrogates cannot occur: canonical
// text comes from JSON.stringify, which escapes them.
export const utf8 = (text: string): Uint8Array => {
  const out = new Uint8Array(text.length * 3)
  let n = 0
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i)
    if (c < 0x80) out[n++] = c
    else if (c < 0x800) {
      out[n++] = 0xc0 | (c >> 6)
      out[n++] = 0x80 | (c & 0x3f)
    } else if (c >= 0xd800 && c < 0xdc00 && i + 1 < text.length) {
      c = 0x10000 + ((c - 0xd800) << 10) + (text.charCodeAt(++i) - 0xdc00)
      out[n++] = 0xf0 | (c >> 18)
      out[n++] = 0x80 | ((c >> 12) & 0x3f)
      out[n++] = 0x80 | ((c >> 6) & 0x3f)
      out[n++] = 0x80 | (c & 0x3f)
    } else {
      out[n++] = 0xe0 | (c >> 12)
      out[n++] = 0x80 | ((c >> 6) & 0x3f)
      out[n++] = 0x80 | (c & 0x3f)
    }
  }
  return out.subarray(0, n)
}

export const recordHash = (record: Record): Uint8Array => sha256(utf8(canonical(record)))
