// The invite link (ADR-0021): /j#<payload>, base64url JSON of the group, the token and a
// hint of what the inviter's phone knew. The fragment never reaches a server.
import { type GroupId, isToken, type MemberId, type View } from 'chit-ledger'
import { faceOf } from './people.ts'

// What the join screen shows before first contact. Stale by nature: say it as of the
// invite (DESIGN §10.15). `at`: when the invite was made, by the inviter's clock.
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
const VERSION = 1
const FACES = 4

const toBase64Url = (text: string): string => {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const fromBase64Url = (text: string): string | undefined => {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return undefined
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))
  } catch {
    return undefined
  }
}

export function inviteUrl(origin: string, { group, token, hint }: InviteLink): string {
  const payload = { v: VERSION, g: group, t: token, h: { g: hint.group, b: hint.by, a: hint.as, c: hint.colour, n: hint.people, x: hint.expenses, d: hint.at, f: hint.faces } }
  return `${origin}${JOIN_PATH}#${toBase64Url(JSON.stringify(payload))}`
}

const isText = (x: unknown): x is string => typeof x === 'string' && x.length > 0
const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0
const isColour = (x: unknown): x is number => isCount(x) && x >= 1 && x <= 9

// A location hash ("#…"), or undefined for anything that is not one of ours.
export function readInvite(hash: string): InviteLink | undefined {
  const text = fromBase64Url(hash.replace(/^#/, ''))
  if (text === undefined) return undefined
  let x: unknown
  try {
    x = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof x !== 'object' || x === null) return undefined
  const { v, g, t, h } = x as { v?: unknown; g?: unknown; t?: unknown; h?: unknown }
  if (v !== VERSION || typeof g !== 'string' || !/^[0-9a-f]{32}$/.test(g) || !isToken(t) || typeof h !== 'object' || h === null) return undefined
  const hint = h as { g?: unknown; b?: unknown; a?: unknown; c?: unknown; n?: unknown; x?: unknown; d?: unknown; f?: unknown }
  if (!isText(hint.g) || !isText(hint.b) || !isText(hint.a) || !isColour(hint.c) || !isCount(hint.n) || !isCount(hint.x) || !isCount(hint.d) || !Array.isArray(hint.f)) return undefined
  const faces = hint.f.filter((f): f is [string, number] => Array.isArray(f) && isText(f[0]) && isColour(f[1])).slice(0, FACES)
  return { group: g, token: t, hint: { group: hint.g, by: hint.b, as: hint.a, colour: hint.c, people: hint.n, expenses: hint.x, at: hint.d, faces } }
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
    by: name(me),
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
