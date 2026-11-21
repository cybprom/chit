// A real Replica over memory adapters, for tests that need a View the fold produced.
import { ManualRuntime, type MemberId, MemorySigner, MemoryStorage, Replica } from 'chit-ledger'

export type TestGroup = {
  readonly replica: Replica
  readonly me: MemberId
  readonly id: (name: string) => MemberId
  member(name: string): Promise<MemberId>
  spend(payer: string, amountMinor: number, among: readonly string[], description?: string): Promise<void>
}

export async function testGroup(you = 'Aleks R.', currency = 'EUR'): Promise<TestGroup> {
  const replica = await Replica.createGroup(
    { storage: new MemoryStorage(), runtime: new ManualRuntime(7), signer: new MemorySigner('me') },
    { name: 'Lisbon, March', currency, member: you },
  )
  const ids = new Map<string, MemberId>([[you, replica.member]])
  const id = (name: string): MemberId => {
    const found = ids.get(name)
    if (found === undefined) throw new Error(`no member ${name}`)
    return found
  }
  return {
    replica,
    me: replica.member,
    id,
    member: async (name) => {
      const added = await replica.addMember(name)
      ids.set(name, added)
      return added
    },
    spend: async (payer, amountMinor, among, description = 'Dinner') => {
      await replica.addExpense({
        amountMinor,
        paidBy: id(payer),
        split: { kind: 'equal', members: among.map(id) },
        description,
        date: '2026-03-07',
      })
    },
  }
}
