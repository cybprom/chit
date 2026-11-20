// The two things the relay needs from a Durable Object's storage, so it runs under Node's
// SQLite in tests. Both are synchronous, as `ctx.storage.sql` is.
export type SqlValue = string | number | null

export interface Sql {
  exec(query: string, ...bindings: SqlValue[]): Iterable<{ [column: string]: SqlValue }>
  transaction<T>(fn: () => T): T
}

// What the relay needs from a hibernatable WebSocket.
export interface Socket {
  send(text: string): void
  close(code: number, reason: string): void
  serializeAttachment(value: unknown): void
  deserializeAttachment(): unknown
}
