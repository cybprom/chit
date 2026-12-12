// What the join screens say (04-join-*), from the link's hint. The hint is what the inviter's
// phone knew when it made the link, so it is said as of the invite (DESIGN §10.15).
import { firstName } from '../format.ts'
import type { InviteHint } from '../invite-link.ts'
import type { Face, PersonColour } from '../people.ts'

const DAY = 86_400_000
// An unknown link's extra sentences, from when the invite was made (DESIGN §10.38,
// ADR-0007 amendment, owner 2026-11-26).
export const ASK_TO_OPEN_AFTER = DAY
export const ASK_FOR_NEW_AFTER = 7 * DAY

export type Stack = { readonly faces: readonly Face[]; readonly more: number }

export function stackOf(hint: InviteHint): Stack {
  const faces = hint.faces.map(([initial, colour], i): Face => ({ key: String(i), initial, colour: colour as PersonColour }))
  // Everyone but the person joining.
  return { faces, more: Math.max(0, hint.people - 1 - faces.length) }
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
// "as Theo B." ends the sentence already; the frame's "Theo B.." does not.
const ended = (text: string): string => (text.endsWith('.') ? text : `${text}.`)

export const invitedBy = (hint: InviteHint): string => `${firstName(hint.by)} invited you`
export const joiningTitle = (hint: InviteHint, name: string): string => `You’re joining ${hint.group} as ${name}`

export function previewBody(hint: InviteHint, name: string): string {
  const by = firstName(hint.by)
  const waiting = hint.expenses === 0 ? '' : ` When ${by} invited you, ${plural(hint.expenses, 'expense was', 'expenses were')} waiting.`
  return `${by} made this link for ${firstName(hint.as)}.${waiting} Everyone in the group will see you as ${ended(name)}`
}

export const renameNote = (hint: InviteHint): string => `This changes how you appear to everyone in ${hint.group}. Everything added for ${firstName(hint.as)} stays yours.`

// 04-join-5, and the unknown link that keeps waiting (DESIGN §10.38). No error, no retry.
export function waitingWords(hint: InviteHint, reason: 'offline' | 'not-known', now: number, move = false): readonly string[] {
  const as = firstName(hint.as)
  const by = firstName(hint.by)
  const appear = move ? 'and everything you added will appear' : `and everything added for ${as} will appear`
  const lines =
    reason === 'offline'
      ? [`There’s no signal right now. Your phone will finish joining by itself the next time it has some, ${appear}.`]
      : [`Your phone will finish joining by itself, ${appear}.`]
  const age = now - hint.at
  if (reason === 'not-known' && age >= ASK_TO_OPEN_AFTER) {
    // A move link was made by you, so there is no one to ask (ADR-0019 amendment 2026-12-12).
    const late = age >= ASK_FOR_NEW_AFTER
    if (move) lines.push(`This link starts working once Tally where you made it has had signal. Open Tally there${late ? ', or make a new move link there.' : '.'}`)
    else {
      const ask = `This link starts working once ${by}’s phone has had signal. Ask ${by} to open Tally`
      lines.push(late ? `${ask}, or ask ${by} for a new link.` : `${ask}.`)
    }
  }
  return [...lines, 'You can close Tally. Nothing is lost.']
}

// 04-join-6.
export const expiredTitle = 'This invite has expired'
export const expiredBody = (hint: InviteHint): string =>
  `Invite links work for 7 days. Ask ${firstName(hint.by)} for a new one; it takes one tap on their side, and everything added for ${firstName(hint.as)} is still there.`
export const askLabel = (hint: InviteHint): string => `Ask ${firstName(hint.by)} for a new link`
export const askMessage = (hint: InviteHint): string => `Hi ${firstName(hint.by)}, my Tally invite to ${hint.group} has expired. Could you send me a new link?`

// A revoked link (ADR-0022 amendment, owner 2026-12-05). Said without a name: whoever
// cancelled it may not be the inviter.
export const cancelledTitle = 'This invite was cancelled'
export const cancelledBody = (hint: InviteHint): string =>
  `This link was cancelled. Ask ${firstName(hint.by)} for a new one; it takes one tap on their side, and everything added for ${firstName(hint.as)} is still there.`
export const cancelledMessage = (hint: InviteHint): string => `Hi ${firstName(hint.by)}, my Tally invite to ${hint.group} was cancelled. Could you send me a new link?`

// One sentence where the result would have been (DESIGN §10.11).
export function refusedSentence(hint: InviteHint, reason: 'unauthorized' | 'revoked' | 'malformed'): string {
  if (reason === 'revoked') return `This phone was removed from ${hint.group}, so it can’t join again.`
  return reason === 'unauthorized' ? `This phone can’t join with this link. Ask ${firstName(hint.by)} for a new one.` : `This link didn’t work. Ask ${firstName(hint.by)} for a new one.`
}
export const NOT_A_LINK = 'This isn’t a Tally invite link.'

// 04-join-4, on the balance once joined.
export const joinedNote = (name: string, expenses: number): string => `You joined as ${ended(name)}${expenses === 0 ? '' : ` ${plural(expenses, 'expense was', 'expenses were')} already here.`}`
