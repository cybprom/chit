// The invite link (ADR-0021): /j#<payload>, the group, the token and a hint of what the
// inviter's phone knew, packed as bytes and base64url-encoded so the whole link stays under
// 150 characters (owner, 2026-11-26). The fragment never reaches a server.
import { fromBase64Url, type GroupId, isToken, type MemberId, toBase64Url, type View } from 'chit-ledger'
import { firstName } from './format.ts'
import { faceOf } from './people.ts'

// What the join screen shows before first contact. Stale by nature: say it as of the
// invite (DESIGN §10.15). `at`: when the invite was made, by the inviter's clock, to the
// minute. `by` is the inviter's first name, all the screen says.
export type InviteHint = {
  readonly group: string
  readonly by: string
  readonly as: string
  // The invitee's person colour, for the name card.
  readonly colour: number
  readonly people: number
  readonly expenses: number
  readonly at: number
  // Up to four others' initials and person colours, for the stack.
  readonly faces: readonly (readonly [string, number])[]
}

export type InviteLink = { readonly group: GroupId; readonly token: string; readonly hint: InviteHint }

export const JOIN_PATH = '/j'
export const MAX_LINK = 150
const VERSION = 2
const FACES = 4
const MINUTE = 60_000
// version, group (16), token (16), colour and face count, people, expenses, minutes (4)
const FIXED = 1 + 16 + 16 + 1 + 1 + 1 + 4

const hexBytes = (hex: string): number[] => Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16))
const bytesHex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const clean = (text: string): string => text.replace(/\0/g, '')

function pack(group: GroupId, token: string, hint: InviteHint, faces: InviteHint['faces'], groupName: string): string {
  const out: number[] = [VERSION, ...hexBytes(group), ...(fromBase64Url(token) ?? [])]
  const minutes = Math.max(0, Math.floor(hint.at / MINUTE))
  out.push((hint.colour << 4) | faces.length, Math.min(255, hint.people), Math.min(255, hint.expenses), (minutes >>> 24) & 255, (minutes >>> 16) & 255, (minutes >>> 8) & 255, minutes & 255)
  for (const [initial, colour] of faces) out.push(colour, ...new TextEncoder().encode(Array.from(initial)[0] ?? '?'))
  out.push(...new TextEncoder().encode([groupName, firstName(hint.by), hint.as].map(clean).join('\0')))
  return toBase64Url(Uint8Array.from(out))
}

// Fits MAX_LINK with this origin: the faces go first, then the group name shortens.
export function inviteUrl(origin: string, { group, token, hint }: InviteLink): string {
  const url = (faces: InviteHint['faces'], name: string) => `${origin}${JOIN_PATH}#${pack(group, token, hint, faces, name)}`
  const faces = hint.faces.slice(0, FACES)
  let link = url(faces, hint.group)
  if (link.length <= MAX_LINK) return link
  link = url([], hint.group)
  let name = Array.from(hint.group)
  while (link.length > MAX_LINK && name.length > 1) {
    name = name.slice(0, -1)
    link = url([], `${name.join('').trimEnd()}…`)
  }
  return link
}

// A location hash ("#…"), or undefined for anything that is not one of ours.
export function readInvite(hash: string): InviteLink | undefined {
  const bytes = fromBase64Url(hash.replace(/^#/, ''))
  if (bytes === undefined || bytes.length < FIXED + 4 || bytes[0] !== VERSION) return undefined
  const at = (i: number): number => bytes[i] ?? 0
  const group = bytesHex(bytes.slice(1, 17))
  const token = toBase64Url(bytes.slice(17, 33))
  const colour = at(33) >> 4
  const count = at(33) & 15
  if (!isToken(token) || colour < 1 || colour > 9 || count > FACES) return undefined
  const minutes = ((at(36) << 24) >>> 0) + (at(37) << 16) + (at(38) << 8) + at(39)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(FIXED))
  } catch {
    return undefined
  }
  const chars = Array.from(text)
  const faces: [string, number][] = []
  for (let i = 0; i < count; i++) {
    const c = chars.shift()?.codePointAt(0) ?? 0
    const initial = chars.shift()
    if (c < 1 || c > 9 || initial === undefined) return undefined
    faces.push([initial, c])
  }
  const [groupName, by, as] = chars.join('').split('\0')
  if (!groupName || !by || !as) return undefined
  return { group, token, hint: { group: groupName, by, as, colour, people: at(34), expenses: at(35), at: minutes * MINUTE, faces } }
}

// A pasted link, whole.
export function readInviteUrl(text: string): InviteLink | undefined {
  try {
    const url = new URL(text.trim())
    return url.pathname === JOIN_PATH ? readInvite(url.hash) : undefined
  } catch {
    return undefined
  }
}

// The hint, from what this phone holds now. Expenses are the ones the invitee is in.
export function hintOf(view: View, me: MemberId, invitee: MemberId, at: number): InviteHint {
  const name = (id: MemberId) => view.members.find((m) => m.id === id)?.name ?? ''
  const theirs = view.expenses.filter(
    (e) => e.status === 'live' && e.money !== null && (e.money.payers.some((p) => p.member === invitee) || e.money.split.shares.some((s) => s.member === invitee)),
  )
  const others = view.members.filter((m) => m.id !== invitee)
  // The inviter first: "Priya invited you" sits beside the stack.
  const ordered = [...others.filter((m) => m.id === me), ...others.filter((m) => m.id !== me)]
  return {
    group: view.group?.name ?? '',
    by: firstName(name(me)),
    as: name(invitee),
    colour: faceOf(view, invitee, name(invitee)).colour,
    people: view.members.length,
    expenses: theirs.length,
    at,
    faces: ordered.slice(0, FACES).map((m) => {
      const face = faceOf(view, m.id, m.name)
      return [face.initial, face.colour] as const
    }),
  }
}
