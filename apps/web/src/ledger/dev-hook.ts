// Console access to the ledger until the screens that write exist. Seeds data for the
// balance screen and the two-profile demo. Present only in dev, or with VITE_DEV_HOOK=1.
import type { GroupId, MemberId } from 'chit-ledger'
import { groupPath, navigate, routeOf } from '../route.ts'
import { createGroup, joinGroup, type Ledger, openLedger } from './device.ts'

type SpendInput = {
  readonly amountMinor: number
  readonly paidBy: string
  readonly among?: readonly string[]
  readonly description?: string
  readonly date?: string
}

const groupInPath = (): GroupId | undefined => {
  const route = routeOf(location.pathname)
  return route.screen === 'group' ? route.group : undefined
}

async function current(): Promise<Ledger> {
  const group = groupInPath()
  if (group === undefined) throw new Error('tally: open /g/<group> first')
  return openLedger(group)
}

// A member by id or by name, so the console reads like the screen.
function memberOf(ledger: Ledger, who: string): MemberId {
  const members = ledger.replica.getSnapshot().members
  const found = members.find((m) => m.id === who) ?? members.find((m) => m.name === who)
  if (found === undefined) throw new Error(`tally: no member ${who}`)
  return found.id
}

function liveExpense(ledger: Ledger, description: string) {
  const found = ledger.replica.getSnapshot().expenses.find((e) => e.status === 'live' && e.words.description === description)
  if (found === undefined || found.status !== 'live') throw new Error(`tally: no expense ${description}`)
  return found
}

const go = (group: GroupId) => navigate(groupPath(group))

export const devHook = {
  async create(name: string, currency: string, you: string): Promise<GroupId> {
    const ledger = await createGroup({ name, currency, member: you })
    go(ledger.replica.group)
    return ledger.replica.group
  },
  async member(name: string): Promise<MemberId> {
    return (await current()).replica.addMember(name)
  },
  async members(): Promise<readonly { id: MemberId; name: string }[]> {
    return (await current()).replica.getSnapshot().members
  },
  async spend({ amountMinor, paidBy, among, description = 'Dinner', date = '2026-03-07' }: SpendInput): Promise<string> {
    const ledger = await current()
    const everyone = ledger.replica.getSnapshot().members.map((m) => m.id)
    const members = among === undefined ? everyone : among.map((who) => memberOf(ledger, who))
    return ledger.replica.addExpense({ amountMinor, payers: [{ member: memberOf(ledger, paidBy), amountMinor }], split: { kind: 'equal', members }, description, date })
  },
  // Until the expense screens exist: change the amount of the live expense with this
  // description, same payer and people, or remove it. Two profiles doing this offline
  // contest the expense.
  async change(description: string, amountMinor: number): Promise<void> {
    const ledger = await current()
    const e = liveExpense(ledger, description)
    const payer = e.money.payers[0]?.member
    if (payer === undefined) throw new Error('tally: no payer')
    await ledger.replica.editExpense(e.id, {
      amountMinor,
      payers: [{ member: payer, amountMinor }],
      split: { kind: 'equal', members: e.money.split.shares.map((share) => share.member) },
      description: e.words.description,
      date: e.words.date,
    })
  },
  async remove(description: string): Promise<void> {
    const ledger = await current()
    await ledger.replica.removeExpense(liveExpense(ledger, description).id)
  },
  // What was written, as the screen that shows it in full does not exist yet.
  async expenses(): Promise<readonly { description: string; date: string; amountMinor: number; payers: readonly string[] }[]> {
    return (await current()).replica.getSnapshot().expenses.flatMap((e) =>
      e.status === 'live' && e.money !== null && e.words !== null ? [{ description: e.words.description, date: e.words.date, amountMinor: e.money.amountMinor, payers: e.money.payers.map((p) => p.member) }] : [],
    )
  },
  async invite(who: string): Promise<{ group: GroupId; token: string }> {
    const ledger = await current()
    return { group: ledger.replica.group, token: await ledger.replica.createInvite(memberOf(ledger, who)) }
  },
  async join(group: GroupId, token: string): Promise<string> {
    const result = await joinGroup(group, token)
    if (typeof result === 'string') return result
    go(group)
    return 'joined'
  },
  async sync(): Promise<{ state: string; held: number }> {
    const { status } = (await current()).sync.getSnapshot()
    return { state: status.state, held: status.held }
  },
}

declare global {
  interface Window {
    tally?: typeof devHook
  }
}
