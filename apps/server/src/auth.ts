// Checks a device's answer to its socket's challenge (ADR-0018). WebCrypto, which both
// workerd and Node provide.
import { type Auth, authMessage, fromBase64Url } from 'chit-ledger'

// The verified key, or undefined for anything that does not verify.
export const verifyAuth = async (auth: Auth, nonce: string): Promise<Uint8Array | undefined> => {
  const key = fromBase64Url(auth.publicKey)
  const signature = fromBase64Url(auth.signature)
  if (key === undefined || signature === undefined) return undefined
  try {
    const imported = await crypto.subtle.importKey('raw', new Uint8Array(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, imported, new Uint8Array(signature), new Uint8Array(authMessage(nonce, auth.member)))
    return ok ? key : undefined
  } catch {
    // Not a point on the curve.
    return undefined
  }
}
