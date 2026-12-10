// Who added each member, the invites written for them, and the phones bound to them
// (ADR-0007, ADR-0021), and which were removed or revoked (ADR-0022). Display only: nothing
// here moves money.
import { deviceIdOf, fromBase64Url } from '../auth.ts'
import { compareDots, inPast } from '../clock.ts'
import { hasExactly, isName, type MemberId } from '../record.ts'
import { foldMembers, type Ordered } from './members.ts'

// `event`: the record's dot as "replica:seq", as on expense events.
export type InviteView = {
  readonly event: string
  readonly member: MemberId
  readonly by: MemberId
  readonly hash: string
  // The first `invite.revoke` for its hash, from anyone.
  readonly revoked: { readonly event: string; readonly by: MemberId } | null
}

export type PhoneView = {
  readonly event: string
  readonly member: MemberId
  // The bound device's public key, base64url.
  readonly device: string
  // The invite it joined through; the creator's phone has none.
  readonly invite: InviteView | null
  // What the member was called where the phone joined, when its own batch renamed them.
  readonly was: string | null
  // The first `device.revoke` for its key from its own member.
  readonly removed: string | null
  // The bind's lamport. For ordering lists, never shown (DESIGN §4).
  readonly added: number
}

export type PersonView = {
  readonly member: MemberId
  readonly addedBy: MemberId | null
  readonly invites: readonly InviteView[]
  readonly phones: readonly PhoneView[]
}

const HASH = /^[0-9a-f]{64}$/

const eventOf = (r: Ordered): string => `${r.dot.replica}:${r.dot.seq}`
const later = (a: Ordered, b: Ordered): number => a.lamport - b.lamport || compareDots(a.dot, b.dot)

type Invite = { readonly event: string; readonly member: MemberId; readonly by: MemberId; readonly hash: string }

const readInvite = (r: Ordered): Invite | undefined => {
  const { body } = r
  if (body.type !== 'invite.create' || !hasExactly(body, ['type', 'memberId', 'tokenHash'])) return undefined
  if (!isName(body.memberId) || typeof body.tokenHash !== 'string' || !HASH.test(body.tokenHash)) return undefined
  return { event: eventOf(r), member: body.memberId, by: r.author, hash: body.tokenHash }
}

// `type` with one string `field`. It counts only by matching a bound key's id or an
// invite's hash, which are checked where they are read.
const isRevoke = (r: Ordered, type: string, field: string): boolean =>
  r.body.type === type && hasExactly(r.body, ['type', field]) && typeof r.body[field] === 'string'

const keyId = (key: string): string | undefined => {
  const bytes = fromBase64Url(key)
  return bytes === undefined ? undefined : deviceIdOf(bytes)
}

type Bind = { readonly record: Ordered; readonly member: MemberId; readonly device: string; readonly invite: string | undefined }

// Only the member's own devices bind to it; the server checks the author (I13).
const readBind = (r: Ordered): Bind | undefined => {
  const { body } = r
  if (body.type !== 'device.bind') return undefined
  const withInvite = Object.hasOwn(body, 'invite')
  if (!hasExactly(body, withInvite ? ['type', 'memberId', 'devicePublicKey', 'invite'] : ['type', 'memberId', 'devicePublicKey'])) return undefined
  if (!isName(body.memberId) || !isName(body.devicePublicKey) || body.memberId !== r.author) return undefined
  if (withInvite && (typeof body.invite !== 'string' || !HASH.test(body.invite))) return undefined
  return { record: r, member: body.memberId, device: body.devicePublicKey, invite: withInvite ? String(body.invite) : undefined }
}

// The rename the joining phone wrote next, and the name it replaced. A batch is not visible
// in the records, so "next" is the next seq.
function wasOf(bind: Bind, records: readonly Ordered[]): string | null {
  const { dot } = bind.record
  const next = records.find((r) => r.dot.replica === dot.replica && r.dot.seq === dot.seq + 1)
  const body = next?.body
  if (body?.type !== 'member.rename' || !hasExactly(body, ['type', 'memberId', 'name']) || body.memberId !== bind.member || !isName(body.name)) return null
  const before = foldMembers(records.filter((r) => inPast(r.dot, bind.record))).find((m) => m.id === bind.member)?.name
  return before === undefined || before === '' || before === body.name ? null : before
}

export function foldPeople(records: readonly Ordered[]): PersonView[] {
  const sorted = [...records].sort(later)
  const invites = sorted.map(readInvite).filter((i): i is Invite => i !== undefined)
  const seen = new Set<string>()
  const binds = sorted
    .map(readBind)
    .filter((b): b is Bind => b !== undefined)
    // A key is one phone, listed at its first bind.
    .filter((b) => !seen.has(b.device) && seen.add(b.device) !== undefined)
  const inviteRevokes = sorted.filter((r) => isRevoke(r, 'invite.revoke', 'tokenHash'))
  const deviceRevokes = sorted.filter((r) => isRevoke(r, 'device.revoke', 'deviceId'))
  const firstAdd = (id: MemberId): Ordered | undefined => sorted.find((r) => r.body.type === 'member.add' && r.body.memberId === id && hasExactly(r.body, ['type', 'memberId', 'name']) && isName(r.body.name))

  return foldMembers(records).map(({ id }) => {
    const mine = invites.filter((i) => i.member === id)
    const view = (i: Invite): InviteView => {
      const revoke = inviteRevokes.find((r) => r.body.tokenHash === i.hash)
      return { ...i, revoked: revoke === undefined ? null : { event: eventOf(revoke), by: revoke.author } }
    }
    return {
      member: id,
      addedBy: firstAdd(id)?.author ?? null,
      invites: mine.map(view),
      phones: binds
        .filter((b) => b.member === id)
        .map((b) => {
          const through = b.invite === undefined ? undefined : mine.find((i) => i.hash === b.invite)
          const device = keyId(b.device)
          const removed = deviceRevokes.find((r) => r.author === id && r.body.deviceId === device)
          return {
            event: eventOf(b.record),
            member: id,
            device: b.device,
            invite: through === undefined ? null : view(through),
            was: wasOf(b, records),
            removed: removed === undefined ? null : eventOf(removed),
            added: b.record.lamport,
          }
        }),
    }
  })
}

