import 'fake-indexeddb/auto'
import { storageContract } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { IdbStorage } from './idb.ts'

let databases = 0

describe('storage contract: IdbStorage under fake-indexeddb', () => {
  const harness = {
    open: async () => IdbStorage.open(`contract-${++databases}`),
    reopen: async (s: unknown) => {
      if (!(s instanceof IdbStorage)) throw new Error('not an IdbStorage')
      s.close()
      return IdbStorage.open(s.name)
    },
    unstorable: () => undefined,
  }
  for (const c of storageContract(harness)) it(c.name, c.run)
})

describe('IdbStorage', () => {
  it('loads a long log in bounded batches', async () => {
    const { causalRecords } = await import('chit-ledger')
    const s = await IdbStorage.open(`batches-${++databases}`, { batch: 100 })
    await s.append('g', causalRecords(250))
    const sizes: number[] = []
    for await (const batch of s.load('g')) sizes.push(batch.length)
    expect(sizes).toEqual([100, 100, 50])
  })
})
