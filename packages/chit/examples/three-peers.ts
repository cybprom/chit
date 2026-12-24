// Three people, three devices, one group. They join by invite, go offline, write things
// that conflict, reconnect, and end up with identical balances and the conflict kept.
// Everything runs in memory on a clock that moves only when told, so the output is the
// same on every run. Run: node examples/three-peers.ts
import { type ExpenseInput, ManualRuntime, MemoryHub, MemorySigner, MemoryStorage, Replica, SyncDriver } from 'chit-ledger'

const runtime = new ManualRuntime(1)
const hub = new MemoryHub(runtime)
const url = 'memory://lisbon'
const drivers: SyncDriver[] = []

// Moves the fake clock on, letting every device finish what it has to do.
const wait = async (ms: number) => {
  for (let t = 0; t < ms; t += 50) {
    runtime.advance(50)
    for (const driver of drivers) await driver.idle()
    await new Promise((resolve) => setImmediate(resolve))
  }
}

const online = (replica: Replica) => {
  const driver = new SyncDriver(replica, { transport: hub.transport(), runtime, url })
  drivers.push(driver)
  driver.start()
  return replica
}

const join = async (name: string, token: string, group: string) => {
  const joining = Replica.join({ storage: new MemoryStorage(), runtime, signer: new MemorySigner(name), transport: hub.joins(), url }, { group, token })
  await wait(500)
  const result = await joining
  if (result.status !== 'joined') throw new Error(`${name} could not join: ${result.status}`)
  return online(result.replica)
}

// Ada starts the group on her phone. It needs no server.
const ada = online(await Replica.createGroup({ storage: new MemoryStorage(), runtime, signer: new MemorySigner('ada') }, { name: 'Lisbon, March', currency: 'EUR', member: 'Ada' }))
const tobiId = await ada.addMember('Tobi')
const inesId = await ada.addMember('Inés')
const tobiInvite = await ada.createInvite(tobiId)
const inesInvite = await ada.createInvite(inesId)
await wait(500)

// The tokens travel in links; each phone redeems its own.
const tobi = await join('tobi', tobiInvite, ada.group)
const ines = await join('ines', inesInvite, ada.group)

const everyone = [ada.member, tobiId, inesId]
const spend = (by: string, amountMinor: number, description: string): ExpenseInput => ({
  amountMinor,
  payers: [{ member: by, amountMinor }],
  split: { kind: 'equal', members: everyone },
  description,
  date: '2026-03-07',
})

const boat = await ada.addExpense(spend(ada.member, 12000, 'Boat ticket'))
await wait(500)

// Everyone loses signal. Each keeps writing.
hub.online = false
await tobi.editExpense(boat, spend(ada.member, 15000, 'Boat ticket'))
await ines.removeExpense(boat)
await ada.addExpense(spend(ada.member, 4250, 'Dinner'))

const name = (id: string) => ada.getSnapshot().members.find((m) => m.id === id)?.name ?? id
const euros = (minor: number) => `${minor < 0 ? '-' : ''}${(Math.abs(minor) / 100).toFixed(2)}`
const show = (who: string, replica: Replica) => {
  const view = replica.getSnapshot()
  const net = view.balances.net.map((b) => `${name(b.member)} ${euros(b.amountMinor)}`).sort().join(', ')
  const contested = view.expenses.filter((e) => e.contested.length > 0).length
  console.log(`  ${who.padEnd(5)} ${net}${contested > 0 ? `  (${contested} needs a decision)` : ''}`)
}

console.log('Offline, each phone has its own picture:')
show('Ada', ada)
show('Tobi', tobi)
show('Inés', ines)

hub.online = true
await wait(5000)

console.log('Back online:')
show('Ada', ada)
show('Tobi', tobi)
show('Inés', ines)

const same = [tobi, ines].every((r) => JSON.stringify(r.getSnapshot()) === JSON.stringify(ada.getSnapshot()))
console.log(same ? 'All three hold the same view.' : 'The views differ.')
for (const driver of drivers) driver.stop()
if (!same) process.exitCode = 1
