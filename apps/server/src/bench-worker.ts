// Benchmarks only: the real Worker, plus `DELETE /g/:group` with the BENCH_TOKEN bearer, which
// closes the group's sockets and deletes its storage, so a benchmark leaves nothing behind.
// Only wrangler.bench.jsonc names this file; scripts/check-dev-only.ts fails if the
// production bundle or config does.
import { type Env, GroupObject as RealGroupObject } from './group-object.ts'
import { groupFrom } from './route.ts'
import worker from './worker.ts'

type BenchEnv = Env & { readonly BENCH_TOKEN?: string }

const allowed = (request: Request, token: string | undefined): boolean => {
  if (token === undefined || token.length < 32) return false
  const given = new TextEncoder().encode(request.headers.get('authorization') ?? '')
  const expected = new TextEncoder().encode(`Bearer ${token}`)
  return given.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(given, expected)
}

export class GroupObject extends RealGroupObject {
  override async fetch(request: Request): Promise<Response> {
    if (request.method !== 'DELETE') return super.fetch(request)
    for (const socket of this.ctx.getWebSockets()) socket.close(1001, 'deleted')
    await this.ctx.storage.deleteAll()
    // What is left, read without creating anything: an empty list means nothing.
    const tables = [...this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '_cf_%'")].map((row) => String(row.name))
    return Response.json({ tables })
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    if (request.method !== 'DELETE') return worker.fetch(request, env)
    if (!allowed(request, env.BENCH_TOKEN)) return new Response('forbidden', { status: 403 })
    const group = groupFrom(request.url)
    if (group === undefined) return new Response('not found', { status: 404 })
    return env.GROUPS.get(env.GROUPS.idFromName(group)).fetch(request)
  },
} satisfies ExportedHandler<BenchEnv>
