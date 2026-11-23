// group.meta and member names are last-writer by (lamport, replica): a name is not money.
import { compareDots, compareText, inPast } from '../clock.ts'
import { type FoldRecord, hasExactly, isName, type MemberId } from '../record.ts'

// lamport is derived by the set from deps (ARCHITECTURE §5), never read from the record.
export type Ordered = FoldRecord & { readonly lamport: number }

export type GroupView = { readonly name: string; readonly currency: string }
export type MemberView = { readonly id: MemberId; readonly name: string }

const later = (a: Ordered, b: Ordered): number => a.lamport - b.lamport || compareDots(a.dot, b.dot)

const last = <T extends Ordered>(records: readonly T[]): T | undefined => [...records].sort(later).at(-1)

export function foldGroup(records: readonly Ordered[]): GroupView | null {
  const metas = records.filter(({ body }) => body.type === 'group.meta' && hasExactly(body, ['type', 'name', 'currency']) && isName(body.name) && isName(body.currency))
  const top = last(metas)?.body
  return top && isName(top.name) && isName(top.currency) ? { name: top.name, currency: top.currency } : null
}

type Naming = Ordered & { readonly memberId: MemberId; readonly name: string; readonly adds: boolean }

const readNaming = (record: Ordered): Naming | undefined => {
  const { body } = record
  if (body.type !== 'member.add' && body.type !== 'member.rename') return undefined
  if (!hasExactly(body, ['type', 'memberId', 'name']) || !isName(body.memberId) || !isName(body.name)) return undefined
  return { ...record, memberId: body.memberId, name: body.name, adds: body.type === 'member.add' }
}

// A member exists once added. A rename counts only if its author had seen the member added.
// Members are in the order of their first add, by (lamport, replica): the same on every
// peer, and a member already listed never moves, so a place can carry their colour.
export function foldMembers(records: readonly Ordered[]): MemberView[] {
  const namings = records.map(readNaming).filter((n): n is Naming => n !== undefined)
  const adds = namings.filter((n) => n.adds)
  const ids = [...new Set(adds.map((n) => n.memberId))].sort(compareText)
  const first = new Map(ids.map((id) => [id, adds.filter((n) => n.memberId === id).sort(later)[0]]))
  ids.sort((a, b) => {
    const x = first.get(a)
    const y = first.get(b)
    return x === undefined || y === undefined ? compareText(a, b) : later(x, y) || compareText(a, b)
  })
  return ids.map((id) => {
    const added = adds.filter((n) => n.memberId === id)
    const counted = namings.filter((n) => n.memberId === id && (n.adds || added.some((a) => inPast(a.dot, n))))
    return { id, name: last(counted)?.name ?? '' }
  })
}
