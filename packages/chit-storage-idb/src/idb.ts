// StorageAdapter over IndexedDB (ADR-0010). One object store of rows keyed by an
// auto-increment id, which is append order; a unique index on the dot makes append
// idempotent. Each append is one transaction, so it lands whole or not at all.
import type { GroupId, Record, StorageAdapter } from 'chit-ledger'
import { type DBSchema, type IDBPDatabase, openDB } from 'idb'

type Row = { id?: number; group: GroupId; replica: string; seq: number; record: Record }

interface Schema extends DBSchema {
  records: { key: number; value: Row; indexes: { order: [GroupId, number]; dot: [GroupId, string, number] } }
  meta: { key: string; value: string }
}

// Durable on disk, not only in the OS cache, before append resolves (I15).
const STRICT = { durability: 'strict' } as const

export class IdbStorage implements StorageAdapter {
  readonly name: string
  readonly #db: IDBPDatabase<Schema>
  readonly #batch: number

  private constructor(name: string, db: IDBPDatabase<Schema>, batch: number) {
    this.name = name
    this.#db = db
    this.#batch = batch
  }

  static async open(name = 'chit', options: { readonly batch?: number } = {}): Promise<IdbStorage> {
    const db = await openDB<Schema>(name, 1, {
      upgrade(db) {
        const records = db.createObjectStore('records', { keyPath: 'id', autoIncrement: true })
        records.createIndex('order', ['group', 'id'])
        records.createIndex('dot', ['group', 'replica', 'seq'], { unique: true })
        db.createObjectStore('meta')
      },
    })
    return new IdbStorage(name, db, options.batch ?? 500)
  }

  close(): void {
    this.#db.close()
  }

  async groups(): Promise<GroupId[]> {
    const out: GroupId[] = []
    let cursor = await this.#db.transaction('records').store.index('order').openKeyCursor()
    while (cursor) {
      const [group] = cursor.key
      out.push(group)
      // Infinity sorts after every id: the next key is the next group's first.
      cursor = await cursor.continue([group, Number.POSITIVE_INFINITY])
    }
    return out
  }

  // A transaction per batch: one cannot stay open while the caller works on a batch.
  async *load(group: GroupId): AsyncIterable<Record[]> {
    let after = 0
    for (;;) {
      const range = IDBKeyRange.bound([group, after], [group, Number.MAX_SAFE_INTEGER], true)
      const rows = await this.#db.getAllFromIndex('records', 'order', range, this.#batch)
      const last = rows.at(-1)
      if (last?.id === undefined) return
      yield rows.map((row) => row.record)
      after = last.id
      if (rows.length < this.#batch) return
    }
  }

  async append(group: GroupId, records: Record[]): Promise<void> {
    if (records.length === 0) return
    const tx = this.#db.transaction('records', 'readwrite', STRICT)
    const done = tx.done
    try {
      const dot = tx.store.index('dot')
      const held = await Promise.all(records.map((r) => dot.getKey([group, r.dot.replica, r.dot.seq])))
      const seen = new Set<string>()
      records.forEach((record, i) => {
        const key = `${record.dot.replica}:${record.dot.seq}`
        if (held[i] !== undefined || seen.has(key)) return
        seen.add(key)
        // A value that cannot be cloned throws here, before the request exists.
        void tx.store.add({ group, replica: record.dot.replica, seq: record.dot.seq, record }).catch(() => undefined)
      })
      await done
    } catch (error) {
      try {
        tx.abort()
      } catch {
        // Already finished or aborted.
      }
      await done.catch(() => undefined)
      throw error
    }
  }

  async getMeta(key: string): Promise<string | undefined> {
    return this.#db.get('meta', key)
  }

  async setMeta(key: string, value: string): Promise<void> {
    const tx = this.#db.transaction('meta', 'readwrite', STRICT)
    await Promise.all([tx.store.put(value, key), tx.done])
  }
}
