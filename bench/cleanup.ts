// Deletes a benchmark's group from the benchmarks' Worker (apps/server/src/bench-worker.ts)
// and fails unless nothing is left. BENCH_TOKEN must be set to the Worker's secret.
export async function deleteGroup(url: string, group: string): Promise<void> {
  const token = process.env.BENCH_TOKEN
  if (token === undefined || token === '') throw new Error('BENCH_TOKEN is not set')
  const response = await fetch(new URL(group, url.replace(/^ws/, 'http')), { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error(`delete ${group}: ${response.status} ${await response.text()}`)
  const { tables } = (await response.json()) as { tables: string[] }
  if (tables.length > 0) throw new Error(`delete ${group}: tables left ${tables.join(', ')}`)
}

// SQLite rows written for `records` records: each row and its unique index, measured at
// 2.1 per record on the deployed server (ADR-0013), plus what deleting them costs.
export const rowsFor = (records: number, perRecord: number): number => Math.ceil(records * perRecord)
