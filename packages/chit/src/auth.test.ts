import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  answerChallenge,
  answerInvite,
  authMessage,
  deviceIdOf,
  fromBase64Url,
  groupIdOf,
  inviteOf,
  revokeOf,
  parseAuth,
  parseChallenge,
  parseJoined,
  parseRedeem,
  redeemMessage,
  sha256,
  tokenHashOf,
  toBase64Url,
} from './auth.ts'
import type { Signer } from './adapters.ts'

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0))
const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

describe('sha256', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    // 56 bytes: the length no longer fits in the first block.
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
    [
      'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
      'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1',
    ],
  ])('matches the published vector for %j', (text, digest) => {
    expect(hex(sha256(ascii(text)))).toBe(digest)
  })

  it('matches the published vector for a million a', () => {
    expect(hex(sha256(new Uint8Array(1_000_000).fill(0x61)))).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0')
  })
})

describe('deviceIdOf', () => {
  it('is the first 16 bytes of the key hash, as hex', () => {
    const key = new Uint8Array(65).fill(4)
    expect(deviceIdOf(key)).toBe(hex(sha256(key)).slice(0, 32))
  })
})

describe('groupIdOf', () => {
  it('is the first 16 bytes of the hash of the key then the salt, as hex', () => {
    const key = new Uint8Array(65).fill(4)
    const salt = new Uint8Array(16).fill(7)
    const joined = new Uint8Array(81)
    joined.set(key)
    joined.set(salt, 65)
    expect(groupIdOf(key, salt)).toBe(hex(sha256(joined)).slice(0, 32))
    expect(groupIdOf(key, new Uint8Array(16).fill(8))).not.toBe(groupIdOf(key, salt))
  })
})

describe('base64url', () => {
  it('round-trips any bytes, with no padding and no + or /', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 100 }), (bytes) => {
        const text = toBase64Url(bytes)
        expect(text).toMatch(/^[A-Za-z0-9_-]*$/)
        expect(fromBase64Url(text)).toEqual(bytes)
      }),
    )
  })

  it.each(['a', 'ab=c', 'a+bc', 'a/bc', 'ab c', 'Ab'])('refuses %j', (text) => {
    expect(fromBase64Url(text)).toBeUndefined()
  })
})

describe('frames', () => {
  const key = toBase64Url(new Uint8Array(65).fill(4))
  const signature = toBase64Url(new Uint8Array(64).fill(1))

  it('parses a challenge and an auth, exactly', () => {
    expect(parseChallenge(JSON.stringify({ t: 'challenge', nonce: 'AAAA' }))).toEqual({ t: 'challenge', nonce: 'AAAA' })
    const auth = { t: 'auth', publicKey: key, member: 'm1', signature }
    expect(parseAuth(JSON.stringify(auth))).toEqual(auth)
    const creating = { ...auth, genesis: { salt: toBase64Url(new Uint8Array(16).fill(7)) } }
    expect(parseAuth(JSON.stringify(creating))).toEqual(creating)
  })

  it.each([
    ['not JSON', '{'],
    ['another frame', JSON.stringify({ t: 'ready', vector: {} })],
    ['an extra field', JSON.stringify({ t: 'auth', publicKey: key, member: 'm1', signature, deviceId: 'x' })],
    ['a short key', JSON.stringify({ t: 'auth', publicKey: toBase64Url(new Uint8Array(33)), member: 'm1', signature })],
    ['a long signature', JSON.stringify({ t: 'auth', publicKey: key, member: 'm1', signature: toBase64Url(new Uint8Array(72)) })],
    ['a member with a newline', JSON.stringify({ t: 'auth', publicKey: key, member: 'm1\nm2', signature })],
    ['a member outside ASCII', JSON.stringify({ t: 'auth', publicKey: key, member: 'mé', signature })],
    ['an empty member', JSON.stringify({ t: 'auth', publicKey: key, member: '', signature })],
    ['a genesis with a short salt', JSON.stringify({ t: 'auth', publicKey: key, member: 'm1', signature, genesis: { salt: toBase64Url(new Uint8Array(8)) } })],
    ['a genesis with an extra field', JSON.stringify({ t: 'auth', publicKey: key, member: 'm1', signature, genesis: { salt: toBase64Url(new Uint8Array(16)), x: 1 } })],
    ['a genesis that is not an object', JSON.stringify({ t: 'auth', publicKey: key, member: 'm1', signature, genesis: 'AAAA' })],
  ])('refuses an auth that is %s', (_, text) => {
    expect(parseAuth(text)).toBeUndefined()
  })

  it.each([
    ['an empty nonce', JSON.stringify({ t: 'challenge', nonce: '' })],
    ['a nonce that is not base64url', JSON.stringify({ t: 'challenge', nonce: 'a+b/' })],
    ['an extra field', JSON.stringify({ t: 'challenge', nonce: 'AAAA', x: 1 })],
  ])('refuses a challenge with %s', (_, text) => {
    expect(parseChallenge(text)).toBeUndefined()
  })

  it('signs the nonce and the member, domain-separated', () => {
    expect(authMessage('AAAA', 'm1')).toEqual(ascii('chit-auth-1\nAAAA\nm1'))
  })

  it('answers a challenge with the signer key and its signature over the message', async () => {
    const signed: Uint8Array[] = []
    const signer: Signer = {
      publicKey: async () => new Uint8Array(65).fill(4),
      sign: async (bytes) => {
        signed.push(bytes)
        return new Uint8Array(64).fill(1)
      },
    }
    const text = await answerChallenge(signer, 'AAAA', 'm1')
    expect(parseAuth(text)).toEqual({ t: 'auth', publicKey: key, member: 'm1', signature })
    expect(signed).toEqual([authMessage('AAAA', 'm1')])
    const salt = toBase64Url(new Uint8Array(16).fill(7))
    expect(parseAuth(await answerChallenge(signer, 'AAAA', 'm1', salt))).toEqual({ t: 'auth', publicKey: key, member: 'm1', signature, genesis: { salt } })
  })
})

describe('invites (ADR-0019)', () => {
  const key = toBase64Url(new Uint8Array(65).fill(4))
  const signature = toBase64Url(new Uint8Array(64).fill(1))
  const token = toBase64Url(new Uint8Array(16).fill(5))

  it('hashes a token as the SHA-256 of its ASCII, in hex', () => {
    expect(tokenHashOf(token)).toBe(hex(sha256(ascii(token))))
    expect(tokenHashOf(token)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('parses a redeem and a joined, exactly', () => {
    const redeem = { t: 'redeem', publicKey: key, token, signature }
    expect(parseRedeem(JSON.stringify(redeem))).toEqual(redeem)
    expect(parseJoined(JSON.stringify({ t: 'joined', member: 'm2' }))).toEqual({ t: 'joined', member: 'm2' })
  })

  it.each([
    ['not JSON', '{'],
    ['an auth', JSON.stringify({ t: 'auth', publicKey: key, member: 'm1', signature })],
    ['an extra field', JSON.stringify({ t: 'redeem', publicKey: key, token, signature, member: 'm1' })],
    ['a field missing', JSON.stringify({ t: 'redeem', publicKey: key, token })],
    ['a short token', JSON.stringify({ t: 'redeem', publicKey: key, token: toBase64Url(new Uint8Array(8)), signature })],
    ['a token that is not base64url', JSON.stringify({ t: 'redeem', publicKey: key, token: 'a+b/a+b/a+b/a+b/a+b/aa', signature })],
    ['a short key', JSON.stringify({ t: 'redeem', publicKey: toBase64Url(new Uint8Array(33)), token, signature })],
  ])('refuses a redeem that is %s', (_, text) => {
    expect(parseRedeem(text)).toBeUndefined()
  })

  it.each([
    ['an extra field', JSON.stringify({ t: 'joined', member: 'm2', x: 1 })],
    ['a member with a space', JSON.stringify({ t: 'joined', member: 'm 2' })],
    ['another frame', JSON.stringify({ t: 'ready', vector: {} })],
  ])('refuses a joined with %s', (_, text) => {
    expect(parseJoined(text)).toBeUndefined()
  })

  it('signs the nonce and the token, separated from an auth signature', () => {
    expect(redeemMessage('AAAA', token)).toEqual(ascii(`chit-redeem-1\nAAAA\n${token}`))
    expect(redeemMessage('AAAA', 'm1')).not.toEqual(authMessage('AAAA', 'm1'))
  })

  it('answers a challenge with an invite: the signer key and its signature over the message', async () => {
    const signed: Uint8Array[] = []
    const signer: Signer = {
      publicKey: async () => new Uint8Array(65).fill(4),
      sign: async (bytes) => {
        signed.push(bytes)
        return new Uint8Array(64).fill(1)
      },
    }
    expect(parseRedeem(await answerInvite(signer, 'AAAA', token))).toEqual({ t: 'redeem', publicKey: key, token, signature })
    expect(signed).toEqual([redeemMessage('AAAA', token)])
  })

  it('reads an invite.create the server can learn, and nothing else', () => {
    const tokenHash = tokenHashOf(token)
    expect(inviteOf({ type: 'invite.create', memberId: 'm2', tokenHash })).toEqual({ member: 'm2', tokenHash })
    expect(inviteOf({ type: 'invite.create', memberId: 'm2', tokenHash, hint: { group: 'Lisbon' } })).toEqual({ member: 'm2', tokenHash })
    for (const body of [
      { type: 'device.bind', memberId: 'm2', tokenHash },
      { type: 'invite.create', memberId: 'm2', tokenHash: tokenHash.toUpperCase() },
      { type: 'invite.create', memberId: 'm2', tokenHash: tokenHash.slice(1) },
      { type: 'invite.create', memberId: 'm 2', tokenHash },
      { type: 'invite.create', memberId: 7, tokenHash },
      { type: 'invite.create', memberId: 'm2' },
    ])
      expect(inviteOf(body)).toBeUndefined()
  })

  it('reads a device.revoke or invite.revoke the server acts on, and nothing else (ADR-0022)', () => {
    const tokenHash = tokenHashOf(token)
    const deviceId = 'a'.repeat(32)
    expect(revokeOf({ type: 'device.revoke', deviceId })).toEqual({ device: deviceId })
    expect(revokeOf({ type: 'invite.revoke', tokenHash })).toEqual({ tokenHash })
    for (const body of [
      { type: 'device.revoke', deviceId, extra: 1 },
      { type: 'device.revoke', deviceId: deviceId.toUpperCase() },
      { type: 'device.revoke', deviceId: deviceId.slice(1) },
      { type: 'device.revoke', tokenHash },
      { type: 'invite.revoke', tokenHash, extra: 1 },
      { type: 'invite.revoke', tokenHash: tokenHash.toUpperCase() },
      { type: 'invite.revoke', tokenHash: tokenHash.slice(1) },
      { type: 'invite.revoke', deviceId },
      { type: 'invite.create', memberId: 'm2', tokenHash },
    ])
      expect(revokeOf(body)).toBeUndefined()
  })
})
