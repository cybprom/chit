// Checks a device's answer to its socket's challenge (ADR-0018, ADR-0019). WebCrypto,
// which both workerd and Node provide.
import { type Auth, authMessage, fromBase64Url, type Redeem, redeemMessage } from 'chit-ledger'

// The verified key, or undefined for anything that does not verify.
const verify = async (publicKey: string, signature: string, message: Uint8Array): Promise<Uint8Array | undefined> => {
  const key = fromBase64Url(publicKey)
  const sig = fromBase64Url(signature)
  if (key === undefined || sig === undefined) return undefined
  try {
    const imported = await crypto.subtle.importKey('raw', new Uint8Array(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, imported, new Uint8Array(sig), new Uint8Array(message))
    return ok ? key : undefined
  } catch {
    // Not a point on the curve.
    return undefined
  }
}

export const verifyAuth = (auth: Auth, nonce: string): Promise<Uint8Array | undefined> => verify(auth.publicKey, auth.signature, authMessage(nonce, auth.member))

export const verifyRedeem = (redeem: Redeem, nonce: string): Promise<Uint8Array | undefined> =>
  verify(redeem.publicKey, redeem.signature, redeemMessage(nonce, redeem.token))
