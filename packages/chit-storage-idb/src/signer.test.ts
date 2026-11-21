import 'fake-indexeddb/auto'
import { authMessage, deviceIdOf, PUBLIC_KEY_BYTES, SIGNATURE_BYTES } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { IdbSigner } from './signer.ts'

let databases = 0
const name = () => `signer-${++databases}`

const verify = async (publicKey: Uint8Array, signature: Uint8Array, message: Uint8Array): Promise<boolean> => {
  const key = await crypto.subtle.importKey('raw', new Uint8Array(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, new Uint8Array(signature), new Uint8Array(message))
}

describe('IdbSigner (ADR-0007, ADR-0018)', () => {
  it('makes a P-256 key on first open, whose private half cannot be exported', async () => {
    const signer = await IdbSigner.open(name())
    const key = await signer.publicKey()
    expect(key).toHaveLength(PUBLIC_KEY_BYTES)
    expect(key[0]).toBe(4)
    expect(signer.privateKey.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('pkcs8', signer.privateKey)).rejects.toThrow()
  })

  it('signs as r ‖ s, verifiable against its public key', async () => {
    const signer = await IdbSigner.open(name())
    const message = authMessage('AAAA', 'm1')
    const signature = await signer.sign(message)
    expect(signature).toHaveLength(SIGNATURE_BYTES)
    expect(await verify(await signer.publicKey(), signature, message)).toBe(true)
    expect(await verify(await signer.publicKey(), signature, authMessage('AAAA', 'm2'))).toBe(false)
  })

  it('is the same device after a reopen', async () => {
    const db = name()
    const first = await IdbSigner.open(db)
    const again = await IdbSigner.open(db)
    expect(deviceIdOf(await again.publicKey())).toBe(deviceIdOf(await first.publicKey()))
    expect(await verify(await first.publicKey(), await again.sign(authMessage('AAAA', 'm1')), authMessage('AAAA', 'm1'))).toBe(true)
  })

  it('keeps one key when two tabs open it for the first time at once', async () => {
    const db = name()
    const [a, b] = await Promise.all([IdbSigner.open(db), IdbSigner.open(db)])
    expect(deviceIdOf(await a.publicKey())).toBe(deviceIdOf(await b.publicKey()))
    const third = await IdbSigner.open(db)
    expect(deviceIdOf(await third.publicKey())).toBe(deviceIdOf(await a.publicKey()))
  })

  it('makes a different device in a different database', async () => {
    const a = await IdbSigner.open(name())
    const b = await IdbSigner.open(name())
    expect(deviceIdOf(await a.publicKey())).not.toBe(deviceIdOf(await b.publicKey()))
  })
})
