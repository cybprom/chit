// The move link (ADR-0019 amendment 2026-12-12): one invite for your own member in every
// group, bundled in the fragment of /m#<payload>, so a new phone (or an iPhone's Home Screen
// app) joins all of them as you. Copied, never typed, so it is not held to 150 characters.
import { fromBase64Url, type GroupId, isToken, toBase64Url } from 'chit-ledger'
import type { InviteLink } from './invite-link.ts'

export type MoveGroup = { readonly group: GroupId; readonly token: string; readonly name: string; readonly settled: boolean }
// `at`: when the link was made, by this phone's clock, to the minute; display only.
export type MoveLink = { readonly as: string; readonly colour: number; readonly at: number; readonly groups: readonly MoveGroup[] }

export const MOVE_PATH = '/m'
const VERSION = 1
const MINUTE = 60_000
// version, colour, minutes (4), count
const HEAD = 1 + 1 + 4 + 1
// group (16), token (16), flags
const EACH = 16 + 16 + 1

const hexBytes = (hex: string): number[] => Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16))
const bytesHex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const clean = (text: string): string => text.replace(/\0/g, '')

export function moveUrl(origin: string, move: MoveLink): string {
  const minutes = Math.max(0, Math.floor(move.at / MINUTE))
  const out: number[] = [VERSION, move.colour, (minutes >>> 24) & 255, (minutes >>> 16) & 255, (minutes >>> 8) & 255, minutes & 255, move.groups.length]
  for (const g of move.groups) out.push(...hexBytes(g.group), ...(fromBase64Url(g.token) ?? []), g.settled ? 1 : 0)
  // The closing NUL: a link cut short anywhere reads as nothing, never as fewer or shorter names.
  out.push(...new TextEncoder().encode(`${[move.as, ...move.groups.map((g) => g.name)].map(clean).join('\0')}\0`))
  return `${origin}${MOVE_PATH}#${toBase64Url(Uint8Array.from(out))}`
}

export function readMove(hash: string): MoveLink | undefined {
  const bytes = fromBase64Url(hash.replace(/^#/, ''))
  if (bytes === undefined || bytes.length < HEAD || bytes[0] !== VERSION) return undefined
  const at = (i: number): number => bytes[i] ?? 0
  const colour = at(1)
  const count = at(6)
  if (colour < 1 || colour > 9 || count === 0 || bytes.length < HEAD + count * EACH) return undefined
  const minutes = ((at(2) << 24) >>> 0) + (at(3) << 16) + (at(4) << 8) + at(5)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(HEAD + count * EACH))
  } catch {
    return undefined
  }
  if (!text.endsWith('\0')) return undefined
  const [as, ...names] = text.slice(0, -1).split('\0')
  if (!as || names.length !== count) return undefined
  const groups: MoveGroup[] = []
  for (let i = 0; i < count; i++) {
    const start = HEAD + i * EACH
    const token = toBase64Url(bytes.slice(start + 16, start + 32))
    const name = names[i]
    if (!isToken(token) || !name) return undefined
    groups.push({ group: bytesHex(bytes.slice(start, start + 16)), token, name, settled: (at(start + 32) & 1) === 1 })
  }
  return { as, colour, at: minutes * MINUTE, groups }
}

// A pasted link, whole.
export function readMoveUrl(text: string): MoveLink | undefined {
  try {
    const url = new URL(text.trim())
    return url.pathname === MOVE_PATH ? readMove(url.hash) : undefined
  } catch {
    return undefined
  }
}

// One group of the move as an ordinary invite, for the existing join and its waiting.
export const inviteOfMove = (move: MoveLink, g: MoveGroup): InviteLink => ({
  group: g.group,
  token: g.token,
  hint: { group: g.name, by: move.as, as: move.as, colour: move.colour, people: 0, expenses: 0, at: move.at, faces: [] },
})
