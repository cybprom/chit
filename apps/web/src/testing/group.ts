// A real Replica over memory adapters, for tests that need a View the fold produced.
import { ManualRuntime, type MemberId, MemorySigner, MemoryStorage, Replica, type View } from 'chit-ledger'

export type TestGroup = {
  readonly replica: Replica
  readonly me: MemberId
  readonly id: (name: string) => MemberId
  member(name: string): Promise<MemberId>
  spend(payer: string, amountMinor: number, among: readonly string[], description?: string): Promise<void>
}

export async function testGroup(you = 'Aleks R.', currency = 'EUR', name = 'Lisbon, March', seed = 7): Promise<TestGroup> {
  const replica = await Replica.createGroup(
    { storage: new MemoryStorage(), runtime: new ManualRuntime(seed), signer: new MemorySigner('me') },
    { name, currency, member: you },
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
        payers: [{ member: id(payer), amountMinor }],
        split: { kind: 'equal', members: among.map(id) },
        description,
        date: '2026-03-07',
      })
    },
  }
}

// The fold needs two replicas editing at once to contest an expense; screens only read the
// result, so mark the first expense contested on a copy of the View.
export const withContested = (view: View): View => ({
  ...view,
  expenses: view.expenses.map((e, i) => (i === 0 ? { ...e, contested: ['money'] } : e)),
})
