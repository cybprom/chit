// The app's Content Security Policy, built from the sync server's URL. Rates come through
// that server too (ADR-0006), so it is the only other origin. A meta tag carries it in
// every build; deployed builds also send it as a header, adding frame-ancestors.
const wsToHttp = { 'ws:': 'http:', 'wss:': 'https:' } as const

export function policy(syncUrl: string): string {
  const url = new URL(syncUrl)
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') throw new Error(`csp: not a websocket URL: ${syncUrl}`)
  const http = `${wsToHttp[url.protocol]}//${url.host}`
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    `connect-src 'self' ${url.protocol}//${url.host} ${http}`,
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ')
}

// Cloudflare's static assets read `_headers` from the build output.
export const headersFile = (syncUrl: string): string => `/*\n  Content-Security-Policy: ${policy(syncUrl)}; frame-ancestors 'none'\n`
