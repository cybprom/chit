// Routes /g/:group to that group's Durable Object (ARCHITECTURE §10).
import { authorize } from './auth.ts'
import { type Env, GroupObject } from './group-object.ts'

export { GroupObject }

const GROUP = /^\/g\/([A-Za-z0-9_-]{1,128})$/

export default {
  async fetch(request, env): Promise<Response> {
    const group = GROUP.exec(new URL(request.url).pathname)?.[1]
    if (group === undefined) return new Response('not found', { status: 404 })
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 })
    if (!authorize(request, group)) return new Response('forbidden', { status: 403 })
    return env.GROUPS.get(env.GROUPS.idFromName(group)).fetch(request)
  },
} satisfies ExportedHandler<Env>
