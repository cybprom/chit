import { describe, expect, it } from 'vitest'
import { headersFile, policy } from './csp.ts'

describe('the Content Security Policy', () => {
  it('allows only the app itself, and connections to the sync server, which also proxies rates', () => {
    expect(policy('wss://sync.example.dev/g/')).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self' wss://sync.example.dev https://sync.example.dev; base-uri 'none'; form-action 'none'; object-src 'none'",
    )
    expect(policy('ws://127.0.0.1:18787/g/')).toContain("connect-src 'self' ws://127.0.0.1:18787 http://127.0.0.1:18787;")
  })

  it("never allows inline script or style, or eval", () => {
    expect(policy('wss://x.dev/g/')).not.toMatch(/unsafe-|nonce-|sha256-|\*/)
  })

  it('refuses a sync URL that is not a websocket URL', () => {
    expect(() => policy('https://x.dev/g/')).toThrow()
    expect(() => policy('nonsense')).toThrow()
  })

  it("sends the same policy as a header for every path, adding frame-ancestors, which a meta tag can't carry", () => {
    expect(headersFile('wss://x.dev/g/')).toBe(`/*\n  Content-Security-Policy: ${policy('wss://x.dev/g/')}; frame-ancestors 'none'\n`)
  })
})
