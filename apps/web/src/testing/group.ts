// A real Replica over memory adapters, for tests that need a View the fold produced.
import { ManualRuntime, type MemberId, MemorySigner, MemoryStorage, Replica, type ReplicaOptions, type View } from 'chit-ledger'

export type TestGroup = {
  readonly replica: Replica
  readonly options: ReplicaOptions
  readonly me: MemberId
  readonly id: (name: string) => MemberId
  member(name: string): Promise<MemberId>
  spend(payer: string, amountMinor: number, among: readonly string[], description?: string): Promise<void>
}

export async function testGroup(you = 'Aleks R.', currency = 'EUR', name = 'Lisbon, March', seed = 7): Promise<TestGroup> {
  const options: ReplicaOptions = { storage: new MemoryStorage(), runtime: new ManualRuntime(seed), signer: new MemorySigner('me') }
  const replica = await Replica.createGroup(options, { name, currency, member: you })
  const ids = new Map<string, MemberId>([[you, replica.member]])
  const id = (name: string): MemberId => {
    const found = ids.get(name)
    if (found === undefined) throw new Error(`no member ${name}`)
    return found
  }
  return {
    replica,
    options,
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

// 09-settle-1-action-view's group: I owe Theo 18.00 and Priya 64.20; Inés owes me 35.00,
// Maya 15.00, Jonas 10.00; Jonas owes Nkem 22.20, whom I share nothing with. The plan has
// me pay Nkem 22.20.
export async function skiHouse(you = 'Aleks R.'): Promise<TestGroup> {
  const g = await testGroup(you, 'EUR', 'Ski house, Jan')
  for (const name of ['Theo B.', 'Priya S.', 'Inés R.', 'Maya O.', 'Jonas K.', 'Nkem A.']) await g.member(name)
  await g.spend('Theo B.', 3600, [you, 'Theo B.'])
  await g.spend('Priya S.', 12840, [you, 'Priya S.'])
  await g.spend(you, 7000, [you, 'Inés R.'])
  await g.spend(you, 3000, [you, 'Maya O.'])
  await g.spend(you, 2000, [you, 'Jonas K.'])
  await g.spend('Nkem A.', 4440, ['Nkem A.', 'Jonas K.'])
  return g
}

// Phones that write without seeing each other, then meet, as sync would leave them. A phone
// is reopened from its storage to read what it was given.
export type Phone = { readonly replica: Replica; readonly options: ReplicaOptions }

export const phoneOf = (g: TestGroup): Phone => ({ replica: g.replica, options: g.options })

// Another member's phone holding the same records. The key is the core's identity key.
export async function otherPhone(from: Phone, member: MemberId, seed: number): Promise<Phone> {
  const storage = new MemoryStorage()
  await storage.setMeta(`member:${from.replica.group}`, member)
  await storage.append(from.replica.group, [...from.replica.records()])
  const options = { storage, runtime: new ManualRuntime(seed), signer: new MemorySigner(`phone-${seed}`) }
  return { replica: await Replica.open(options, from.replica.group), options }
}

export async function meet(a: Phone, b: Phone): Promise<[Phone, Phone]> {
  const { group } = a.replica
  const missing = (to: Phone, from: Phone) => from.replica.records().filter((r) => to.replica.records().every((x) => x.dot.replica !== r.dot.replica || x.dot.seq !== r.dot.seq))
  await a.options.storage.append(group, missing(a, b))
  await b.options.storage.append(group, missing(b, a))
  return [
    { replica: await Replica.open(a.options, group), options: a.options },
    { replica: await Replica.open(b.options, group), options: b.options },
  ]
}

// The fold needs two replicas editing at once to contest an expense; screens only read the
// result, so mark the first expense contested on a copy of the View.
export const withContested = (view: View): View => ({
  ...view,
  expenses: view.expenses.map((e, i) => (i === 0 ? { ...e, contested: ['money'] } : e)),
})
