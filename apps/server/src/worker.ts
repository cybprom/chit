// Routes /g/:group to that group's Durable Object, which authenticates the socket in-band
// (ARCHITECTURE §10, ADR-0018), and GET /rates/:code to the rate proxy (ADR-0006).
import { type Env, GroupObject } from './group-object.ts'
import { ratesResponse } from './rates.ts'
import { groupFrom } from './route.ts'

export { GroupObject }

export default {
  async fetch(request, env): Promise<Response> {
    const cache = caches.default
    const rates = await ratesResponse(request, new Date().toISOString().slice(0, 10), (url) => fetch(url), { match: (key) => cache.match(key), put: (key, response) => cache.put(key, response) })
    if (rates !== undefined) return rates
    const group = groupFrom(request.url)
    if (group === undefined) return new Response('not found', { status: 404 })
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 })
    return env.GROUPS.get(env.GROUPS.idFromName(group)).fetch(request)
  },
} satisfies ExportedHandler<Env>
