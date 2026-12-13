import { describe, expect, it } from 'vitest'
import { policy } from '../apps/web/src/build/csp.ts'
import { check, expected } from './check-csp.ts'

const SYNC = 'wss://sync.example.dev/g/'
const page = `<meta http-equiv="Content-Security-Policy" content="${policy(SYNC).replaceAll("'", '&#39;')}">`
const serve = (header: string | null, body = page) => async () => new Response(body, { headers: header === null ? {} : { 'content-security-policy': header } })

describe('check-csp', () => {
  it('passes a deployment that sends the policy with frame-ancestors, and the meta tag', async () => {
    expect(await check('https://app.example.dev', SYNC, serve(expected(SYNC)))).toEqual([])
  })

  it('fails without the header, with a header lacking frame-ancestors, or without the meta tag', async () => {
    expect(await check('https://app.example.dev', SYNC, serve(null))).toHaveLength(2)
    expect(await check('https://app.example.dev', SYNC, serve(policy(SYNC)))).toHaveLength(2)
    expect(await check('https://app.example.dev', SYNC, serve(expected(SYNC), '<html></html>'))).toHaveLength(2)
  })
})
