// Console access to the ledger until the screens that write exist. Seeds data for the
// balance screen and the two-profile demo. Present only in dev, or with VITE_DEV_HOOK=1.
import type { GroupId, MemberId } from 'chit-ledger'
import { hintOf, type InviteHint, inviteUrl, readInviteUrl } from '../invite-link.ts'
import { groupPath, navigate, routeOf } from '../route.ts'
import { saveCopy } from '../save-copy.ts'
import { createGroup, joinGroup, type Ledger, openLedger, thisDevice } from './device.ts'
import { oneTabTesting } from './one-tab.ts'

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
  if (group === undefined) throw new Error('chit: open /g/<group> first')
  return openLedger(group)
}

// A member by id or by name, so the console reads like the screen.
function memberOf(ledger: Ledger, who: string): MemberId {
  const members = ledger.replica.getSnapshot().members
  const found = members.find((m) => m.id === who) ?? members.find((m) => m.name === who)
  if (found === undefined) throw new Error(`chit: no member ${who}`)
  return found.id
}

function liveExpense(ledger: Ledger, description: string) {
  const found = ledger.replica.getSnapshot().expenses.find((e) => e.status === 'live' && e.words.description === description)
  if (found === undefined || found.status !== 'live') throw new Error(`chit: no expense ${description}`)
  return found
}

const go = (group: GroupId) => navigate(groupPath(group))

export const devHook = {
  tab: oneTabTesting,
  // `stay`: on the screen showing, as a group a join brings lands on the list.
  async create(name: string, currency: string, you: string, { stay = false } = {}): Promise<GroupId> {
    const ledger = await createGroup({ name, currency, member: you })
    if (!stay) go(ledger.replica.group)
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
    if (payer === undefined) throw new Error('chit: no payer')
    await ledger.replica.editExpense(e.id, {
      amountMinor,
      payers: [{ member: payer, amountMinor }],
      split: { kind: 'equal', members: e.money.split.shares.map((share) => share.member) },
      description: e.words.description,
      date: e.words.date,
    })
  },
  // What it was for, everything else as it is. Beside a concurrent amount change, a merge.
  async retitle(description: string, to: string): Promise<void> {
    const ledger = await current()
    const e = liveExpense(ledger, description)
    await ledger.replica.editExpense(e.id, {
      amountMinor: e.money.amountMinor,
      payers: e.money.payers,
      split: { kind: 'equal', members: e.money.split.shares.map((share) => share.member) },
      description: to,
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
  // The invite link, as the share sheet would send it.
  async invite(who: string): Promise<string> {
    const ledger = await current()
    const member = memberOf(ledger, who)
    const token = await ledger.replica.createInvite(member)
    return inviteUrl(location.origin, { group: ledger.replica.group, token, hint: hintOf(ledger.replica.getSnapshot(), ledger.replica.member, member, Date.now()) })
  },
  // A link as another phone would have made it, for links no server knows.
  link(group: GroupId, token: string, hint: InviteHint): string {
    return inviteUrl(location.origin, { group, token, hint })
  },
  // Joins under the link's own name unless given another; 'waiting' or the refusal otherwise.
  async join(url: string, name?: string): Promise<string> {
    const link = readInviteUrl(url)
    if (link === undefined) throw new Error('chit: not an invite link')
    const result = await joinGroup(link, name ?? link.hint.as, name !== undefined)
    if (typeof result !== 'string') return 'waiting'
    if (result !== 'joined') return result
    // Resolves once this phone has caught up and written its own bind (ADR-0021), so a
    // test that cuts the link next has nothing of the join still in flight.
    const ledger = await openLedger(link.group)
    const device = await thisDevice()
    const bound = () => ledger.replica.getSnapshot().people.some((p) => p.phones.some((phone) => phone.event.startsWith(`${device}:`)))
    await new Promise<void>((resolve) => {
      if (bound()) return resolve()
      const off = ledger.replica.subscribe(() => {
        if (!bound()) return
        off()
        resolve()
      })
    })
    go(link.group)
    return result
  },
  // "Save a copy" for the group on screen (ADR-0014).
  async saveCopy(): Promise<void> {
    saveCopy((await current()).replica)
  },
  async sync(): Promise<{ state: string; held: number }> {
    const { status } = (await current()).sync.getSnapshot()
    return { state: status.state, held: status.held }
  },
}

declare global {
  interface Window {
    chit?: typeof devHook
  }
}
