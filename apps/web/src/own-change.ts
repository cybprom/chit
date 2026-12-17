// The change this person just made, for the next screen that shows it (ADR-0025 rule 2).
// Kept for one visit, in memory: a reload forgets it, so nothing plays on a cold start.
import type { GroupId, Replica, View } from 'chit-ledger'
import { balanceTotal, moneyIn, type Total } from './screens/balance-model.ts'
import { countsPayment } from './screens/history-model.ts'

export type Shown = 'balance' | 'history'
// `total`: what the balance said before it. `settled`: payments it settled. `added`: what it put
// in the group that was not among `had`, what the group held before it.
export type OwnChange = { readonly total: Total; readonly settled: ReadonlySet<string>; readonly had: ReadonlySet<string>; readonly added: ReadonlySet<string> }

const keyOf = (group: GroupId, screen: Shown): string => `${screen}:${group}`
const changes = new Map<string, OwnChange>()
const onScreen = new Map<string, number>()

export const ownChange = (group: GroupId, screen: Shown): OwnChange | undefined => changes.get(keyOf(group, screen))
export const forgetOwnChange = (group: GroupId, screen: Shown): void => void changes.delete(keyOf(group, screen))

// While a screen shows, it plays changes as they come and needs no note of them.
export function showingScreen(group: GroupId, screen: Shown): () => void {
  const key = keyOf(group, screen)
  onScreen.set(key, (onScreen.get(key) ?? 0) + 1)
  return () => void onScreen.set(key, (onScreen.get(key) ?? 1) - 1)
}

const settledIn = (view: View): string[] => view.payments.filter(countsPayment).map((p) => p.id)

export async function ownWrite<T>(replica: Replica, write: () => Promise<T>): Promise<T> {
  const { group, member } = replica
  const before = replica.getSnapshot()
  const written = await write()
  const after = replica.getSnapshot()
  const note = (screen: Shown, change: OwnChange) => {
    const key = keyOf(group, screen)
    if ((onScreen.get(key) ?? 0) > 0) return
    const earlier = changes.get(key)
    if (earlier === undefined) changes.set(key, change)
    else changes.set(key, { total: earlier.total, settled: new Set([...earlier.settled, ...change.settled]), had: earlier.had, added: new Set([...earlier.added, ...[...change.added].filter((id) => !earlier.had.has(id))]) })
  }
  const total = balanceTotal(before, member)
  const now = balanceTotal(after, member)
  const had = new Set(moneyIn(before).keys())
  const has = moneyIn(after)
  const added = new Set([...has.keys()].filter((id) => !had.has(id)))
  const gone = [...had].some((id) => !has.has(id))
  if (total.figure !== now.figure || total.label !== now.label || added.size > 0 || gone) note('balance', { total, settled: new Set(), had, added })
  const already = new Set(settledIn(before))
  const settled = settledIn(after).filter((id) => !already.has(id))
  if (settled.length > 0) note('history', { total, settled: new Set(settled), had, added })
  return written
}
