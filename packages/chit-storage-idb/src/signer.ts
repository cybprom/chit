// The web Signer: a P-256 key pair made once per browser profile. The private key is a
// non-extractable CryptoKey, stored as an object in IndexedDB, so no script can read its
// bytes (ADR-0007). Its own database, so identity is never mixed into exported records.
import type { Signer } from 'chit-ledger'
import { type DBSchema, openDB } from 'idb'

interface Schema extends DBSchema {
  keys: { key: string; value: CryptoKeyPair }
}

const SLOT = 'device'

export class IdbSigner implements Signer {
  readonly privateKey: CryptoKey
  readonly #publicKey: Uint8Array

  private constructor(privateKey: CryptoKey, publicKey: Uint8Array) {
    this.privateKey = privateKey
    this.#publicKey = publicKey
  }

  static async open(name = 'chit-device'): Promise<IdbSigner> {
    const db = await openDB<Schema>(name, 1, {
      upgrade(db) {
        db.createObjectStore('keys')
      },
    })
    try {
      let pair = await db.get('keys', SLOT)
      if (pair === undefined) {
        const made = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
        try {
          // add, not put: when two tabs race on first run, the second keeps the first's key.
          await db.add('keys', made, SLOT)
          pair = made
        } catch {
          pair = await db.get('keys', SLOT)
        }
      }
      if (pair === undefined) throw new Error('chit-ledger-idb: no device key after creating one')
      // The public half of a generated pair is always exportable.
      const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
      return new IdbSigner(pair.privateKey, raw)
    } finally {
      db.close()
    }
  }

  async publicKey(): Promise<Uint8Array> {
    return this.#publicKey.slice()
  }

  async sign(bytes: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.privateKey, new Uint8Array(bytes)))
  }
}
