// The connection handshake both sides share (ADR-0018): frames, the signed message, and
// the device id. Pure, so the server and every client derive the same id from a key.
import type { Signer } from './adapters.ts'
import type { ReplicaId } from './clock.ts'
import { type Body, hasExactly, isObject, type MemberId } from './record.ts'

export type Challenge = { readonly t: 'challenge'; readonly nonce: string }
// `genesis`: sent by the device that created the group, whose id commits to its key.
export type Auth = {
  readonly t: 'auth'
  readonly publicKey: string
  readonly member: string
  readonly signature: string
  readonly genesis?: { readonly salt: string }
}

// Answers the challenge in place of `auth`, from a device no group has bound yet (ADR-0019).
export type Redeem = { readonly t: 'redeem'; readonly publicKey: string; readonly token: string; readonly signature: string }
export type Joined = { readonly t: 'joined'; readonly member: MemberId }
// Close reasons of a redeem only. 'not-known' means wait, not fail (ADR-0007); 'cancelled',
// a revoked link (ADR-0022 amendment).
export type RedeemRefusal = 'not-known' | 'expired' | 'cancelled'

// Uncompressed P-256 point; ECDSA signature as r ‖ s (IEEE P1363).
export const PUBLIC_KEY_BYTES = 65
export const SIGNATURE_BYTES = 64
export const SALT_BYTES = 16
export const TOKEN_BYTES = 16

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export const toBase64Url = (bytes: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 8) / 6))
    for (let c = 0; c < chars; c++) out += ALPHABET[(n >> (18 - 6 * c)) & 63]
  }
  return out
}

// Canonical only: no padding, and unused trailing bits must be zero.
export const fromBase64Url = (text: string): Uint8Array | undefined => {
  if (text.length % 4 === 1) return undefined
  const out = new Uint8Array(Math.floor((text.length * 6) / 8))
  let bits = 0
  let value = 0
  let o = 0
  for (const char of text) {
    const v = ALPHABET.indexOf(char)
    if (v < 0) return undefined
    value = ((value << 6) | v) & 0xffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[o++] = (value >> bits) & 0xff
    }
  }
  return (value & ((1 << bits) - 1)) === 0 ? out : undefined
}

const isBase64Url = (x: unknown, bytes?: number): x is string => {
  if (typeof x !== 'string' || x.length === 0) return false
  const decoded = fromBase64Url(x)
  return decoded !== undefined && (bytes === undefined || decoded.length === bytes)
}

// Printable ASCII without spaces, so the signed message has one encoding and no ambiguity.
const isMember = (x: unknown): x is string => typeof x === 'string' && /^[\x21-\x7e]+$/.test(x)

const parse = (text: string): { [field: string]: unknown } | undefined => {
  try {
    const x: unknown = JSON.parse(text)
    return isObject(x) ? x : undefined
  } catch {
    return undefined
  }
}

export const parseChallenge = (text: string): Challenge | undefined => {
  const x = parse(text)
  return x !== undefined && x.t === 'challenge' && hasExactly(x, ['t', 'nonce']) && isBase64Url(x.nonce) ? { t: 'challenge', nonce: x.nonce } : undefined
}

export const parseAuth = (text: string): Auth | undefined => {
  const x = parse(text)
  if (x === undefined || x.t !== 'auth') return undefined
  const fields = ['t', 'publicKey', 'member', 'signature']
  if (!hasExactly(x, 'genesis' in x ? [...fields, 'genesis'] : fields)) return undefined
  const { publicKey, member, signature, genesis } = x
  if (!isBase64Url(publicKey, PUBLIC_KEY_BYTES) || !isMember(member) || !isBase64Url(signature, SIGNATURE_BYTES)) return undefined
  if (genesis === undefined) return { t: 'auth', publicKey, member, signature }
  if (!isObject(genesis) || !hasExactly(genesis, ['salt']) || !isBase64Url(genesis.salt, SALT_BYTES)) return undefined
  return { t: 'auth', publicKey, member, signature, genesis: { salt: genesis.salt } }
}

export const parseRedeem = (text: string): Redeem | undefined => {
  const x = parse(text)
  if (x === undefined || x.t !== 'redeem' || !hasExactly(x, ['t', 'publicKey', 'token', 'signature'])) return undefined
  const { publicKey, token, signature } = x
  if (!isBase64Url(publicKey, PUBLIC_KEY_BYTES) || !isToken(token) || !isBase64Url(signature, SIGNATURE_BYTES)) return undefined
  return { t: 'redeem', publicKey, token, signature }
}

export const parseJoined = (text: string): Joined | undefined => {
  const x = parse(text)
  return x !== undefined && x.t === 'joined' && hasExactly(x, ['t', 'member']) && isMember(x.member) ? { t: 'joined', member: x.member } : undefined
}

export const isToken = (x: unknown): x is string => isBase64Url(x, TOKEN_BYTES)

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0))

export const tokenHashOf = (token: string): string => hex(sha256(ascii(token)))

// What the server learns from an `invite.create`. Anything else is the fold's (I11).
export const inviteOf = (body: Body): { readonly member: MemberId; readonly tokenHash: string } | undefined => {
  const { type, memberId, tokenHash } = body
  if (type !== 'invite.create' || !isMember(memberId) || typeof tokenHash !== 'string' || !/^[0-9a-f]{64}$/.test(tokenHash)) return undefined
  return { member: memberId, tokenHash }
}

// What the server acts on in a `device.revoke` or `invite.revoke` (ADR-0022). Whether a
// device removal is its member's is the server's to check against its table.
export const revokeOf = (body: Body): { readonly device: string } | { readonly tokenHash: string } | undefined => {
  if (body.type === 'device.revoke' && hasExactly(body, ['type', 'deviceId']) && typeof body.deviceId === 'string' && /^[0-9a-f]{32}$/.test(body.deviceId)) return { device: body.deviceId }
  if (body.type === 'invite.revoke' && hasExactly(body, ['type', 'tokenHash']) && typeof body.tokenHash === 'string' && /^[0-9a-f]{64}$/.test(body.tokenHash)) return { tokenHash: body.tokenHash }
  return undefined
}

export const redeemMessage = (nonce: string, token: string): Uint8Array => ascii(`chit-redeem-1\n${nonce}\n${token}`)

export const answerInvite = async (signer: Signer, nonce: string, token: string): Promise<string> => {
  const publicKey = await signer.publicKey()
  const signature = await signer.sign(redeemMessage(nonce, token))
  const frame: Redeem = { t: 'redeem', publicKey: toBase64Url(publicKey), token, signature: toBase64Url(signature) }
  return JSON.stringify(frame)
}

export const authMessage = (nonce: string, member: string): Uint8Array => ascii(`chit-auth-1\n${nonce}\n${member}`)

export const answerChallenge = async (signer: Signer, nonce: string, member: string, genesis?: string): Promise<string> => {
  const publicKey = await signer.publicKey()
  const signature = await signer.sign(authMessage(nonce, member))
  const frame: Auth = { t: 'auth', publicKey: toBase64Url(publicKey), member, signature: toBase64Url(signature), ...(genesis === undefined ? {} : { genesis: { salt: genesis } }) }
  return JSON.stringify(frame)
}

export const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const hex16 = (bytes: Uint8Array): string => hex(bytes.subarray(0, 16))

export const deviceIdOf = (publicKey: Uint8Array): ReplicaId => hex16(sha256(publicKey))

// A group's id commits to its creator's key, so only that key can claim it while it is
// empty (ADR-0018 amendment).
export const groupIdOf = (creatorPublicKey: Uint8Array, salt: Uint8Array): string => {
  const joined = new Uint8Array(creatorPublicKey.length + salt.length)
  joined.set(creatorPublicKey)
  joined.set(salt, creatorPublicKey.length)
  return hex16(sha256(joined))
}

// FIPS 180-4. Constants are the fractional parts of the roots of the first primes.
const primes = (n: number): number[] => {
  const out: number[] = []
  for (let k = 2; out.length < n; k++) if (out.every((p) => k % p !== 0)) out.push(k)
  return out
}
const frac32 = (x: number): number => Math.floor((x - Math.floor(x)) * 2 ** 32) >>> 0
const K = Uint32Array.from(primes(64), (p) => frac32(Math.cbrt(p)))
const H0 = Uint32Array.from(primes(8), (p) => frac32(Math.sqrt(p)))

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n))

export const sha256 = (data: Uint8Array): Uint8Array => {
  const blocks = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64)
  blocks.set(data)
  blocks[data.length] = 0x80
  const view = new DataView(blocks.buffer)
  const bits = data.length * 8
  view.setUint32(blocks.length - 8, Math.floor(bits / 2 ** 32))
  view.setUint32(blocks.length - 4, bits >>> 0)
  const h = Uint32Array.from(H0)
  const w = new Uint32Array(64)
  for (let offset = 0; offset < blocks.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15] ?? 0
      const b = w[i - 2] ?? 0
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10)
      w[i] = (w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1
    }
    let [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, hh = 0] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + (K[i] ?? 0) + (w[i] ?? 0)) | 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      hh = g
      g = f
      f = e
      e = (d + t1) | 0
      d = c
      c = b
      b = a
      a = (t1 + t2) | 0
    }
    const next = [a, b, c, d, e, f, g, hh]
    for (let i = 0; i < 8; i++) h[i] = (h[i] ?? 0) + (next[i] ?? 0)
  }
  const out = new Uint8Array(32)
  const outView = new DataView(out.buffer)
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i] ?? 0)
  return out
}
