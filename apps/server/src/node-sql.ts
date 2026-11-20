// Node's built-in SQLite behind the relay's Sql interface. Tests only.
import { DatabaseSync } from 'node:sqlite'
import type { Sql, SqlValue } from './sql.ts'

export const nodeSql = (db: DatabaseSync = new DatabaseSync(':memory:')): Sql & { db: DatabaseSync } => ({
  db,
  exec: (query, ...bindings) => db.prepare(query).all(...bindings) as { [column: string]: SqlValue }[],
  transaction: (fn) => {
    db.exec('BEGIN')
    try {
      const out = fn()
      db.exec('COMMIT')
      return out
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  },
})
