// The People screen and person sheet (04-invite-2, -3, -6, 04-edit-name-*), as data. Nothing
// here is a money move: no signal (assertion 05 for Remind, DESIGN §10.37).
import type { MemberId, View } from 'chit-ledger'
import { amount, currencyOf, firstName } from '../format.ts'
import { type Face, faceOf } from '../people.ts'
import { daysBefore } from '../when.ts'

export type Chip = { readonly kind: 'invite' | 'resend' | 'remind'; readonly label: string; readonly name: string }

export type PersonRow = {
  readonly member: MemberId
  readonly face: Face
  readonly name: string
  readonly line: string
  readonly chip: Chip | null
}

export type PersonSheet = {
  readonly member: MemberId
  readonly face: Face
  readonly title: string
  readonly line: string
  readonly body: string | null
  readonly invite: string | null
  // "Cancel this link", while one of their links is live: unused, or used and under 7 days old (ADR-0022).
  readonly cancel: string | null
  // My own phones, on my own sheet only: nobody else may remove them (ADR-0022).
  readonly phones: readonly PhoneLine[]
  readonly remind: string | null
  // Recording a payment received (ADR-0004, second amendment): from someone who owes me.
  readonly received: { readonly words: string; readonly title: string; readonly owed: number } | null
  // "Edit Theo’s name", where this phone may rename them (DESIGN §10.6).
  readonly edit: string | null
  readonly nameTitle: string
  readonly nameNote: string
}

export type PhoneLine = { readonly device: string; readonly line: string; readonly remove: string | null }

export type PeopleScreen = { readonly group: string; readonly rows: readonly PersonRow[] }

// A record's local day, from its wall clock: display only (ADR-0002, DESIGN §10.29).
export type DayOf = (event: string) => string | undefined

type Status = { readonly phone: boolean; readonly invited: string | undefined; readonly open: boolean }

// Phones not removed, links not revoked (ADR-0022). `open`: a live link nobody has used.
// A used link can still bind another phone until the server's 7 days run out. Counted here
// from the day it was made, which is display data (ADR-0022, amendment 2026-12-13).
const USED_LINK_DAYS = 7

const statusOf = (view: View, id: MemberId, dayOf: DayOf, today: string): Status => {
  const person = view.people.find((p) => p.member === id)
  const used = new Set(person?.phones.map((p) => p.invite?.event))
  const live = person?.invites.filter((i) => i.revoked === null) ?? []
  const last = live.at(-1)
  return {
    phone: person?.phones.some((p) => p.removed === null) ?? false,
    invited: last === undefined ? undefined : (dayOf(last.event) ?? ''),
    open: live.some((i) => !used.has(i.event) || (dayOf(i.event) ?? '') >= daysBefore(today, USED_LINK_DAYS)),
  }
}

// "today", "yesterday", "3 days ago": a coarse age for a human fact (DESIGN §10.29).
export function ageWords(day: string, today: string): string {
  if (day === '' || day >= today) return 'today'
  if (day === daysBefore(today, 1)) return 'yesterday'
  for (let n = 2; n < 366; n++) if (day >= daysBefore(today, n)) return `${n} days ago`
  return 'over a year ago'
}

// What the settlement plan has them pay me, as a figure, or null (ADR-0005, 2026-12-11).
const owesMe = (view: View, me: MemberId, id: MemberId): number | null => view.plan.transfers.find((d) => d.from === id && d.to === me)?.amountMinor ?? null

export function peopleScreen(view: View, me: MemberId, today: string, dayOf: DayOf): PeopleScreen {
  const rows = view.members.map((m): PersonRow => {
    const face = faceOf(view, m.id, m.id === me ? 'You' : m.name)
    if (m.id === me) return { member: m.id, face, name: 'You', line: `This phone · others see you as ${m.name}`, chip: null }
    const first = firstName(m.name)
    const { phone, invited } = statusOf(view, m.id, dayOf, today)
    if (phone) {
      const chip: Chip | null = owesMe(view, me, m.id) === null ? null : { kind: 'remind', label: 'Remind', name: `Remind ${first}` }
      return { member: m.id, face, name: m.name, line: 'Joined', chip }
    }
    if (invited !== undefined) return { member: m.id, face, name: m.name, line: `Invited ${ageWords(invited, today)}`, chip: { kind: 'resend', label: 'Resend', name: `Resend ${first}’s invite` } }
    return { member: m.id, face, name: m.name, line: 'No phone yet', chip: { kind: 'invite', label: 'Invite', name: `Invite ${first}` } }
  })
  return { group: view.group?.name ?? '', rows }
}

export function personSheet(view: View, me: MemberId, id: MemberId, today: string, dayOf: DayOf, thisPhone: (event: string) => boolean = () => false): PersonSheet | null {
  const m = view.members.find((x) => x.id === id)
  if (m === undefined) return null
  const group = view.group?.name ?? ''
  const { phone, invited, open } = statusOf(view, id, dayOf, today)
  const cancel = open ? 'Cancel this link' : null
  if (id === me) {
    const mine = view.people.find((p) => p.member === me)?.phones.filter((p) => p.removed === null) ?? []
    const phones = [
      ...mine.filter((p) => thisPhone(p.event)).map((p): PhoneLine => ({ device: p.device, line: 'This phone', remove: null })),
      ...mine
        .filter((p) => !thisPhone(p.event))
        .map((p): PhoneLine => {
          const age = ageWords(dayOf(p.event) ?? '', today)
          return { device: p.device, line: `Another phone · joined ${age}`, remove: `Remove the phone that joined ${age}` }
        }),
    ]
    return {
      member: id,
      face: faceOf(view, id, 'You'),
      title: 'You',
      line: `This phone · others see you as ${m.name}`,
      body: null,
      invite: 'Invite another phone',
      cancel,
      phones,
      remind: null,
      received: null,
      edit: 'Edit your name',
      nameTitle: 'Your name',
      nameNote: `This is how you appear to everyone in ${group}.`,
    }
  }
  const first = firstName(m.name)
  const addedBy = view.people.find((p) => p.member === id)?.addedBy
  const by = addedBy === me ? 'you' : firstName(view.members.find((x) => x.id === addedBy)?.name ?? '')
  const status = phone ? 'joined' : invited !== undefined ? `invited ${ageWords(invited, today)}` : 'no phone yet'
  return {
    member: id,
    face: faceOf(view, id, m.name),
    title: m.name,
    line: by === '' ? status.charAt(0).toUpperCase() + status.slice(1) : `Added by ${by} · ${status}`,
    body: phone ? null : `Everything added for ${first} is kept. When ${first} opens their invite link, their phone picks all of it up.`,
    invite: phone ? 'Invite another phone' : `Invite ${first}`,
    cancel,
    phones: [],
    remind: owesMe(view, me, id) === null ? null : `Remind ${first}`,
    received: (() => {
      const owed = owesMe(view, me, id)
      return owed === null ? null : { words: `${first} paid me`, title: `${first} paid you`, owed }
    })(),
    edit: phone ? null : `Edit ${first}’s name`,
    nameTitle: `${first}’s name`,
    nameNote: `This is how ${first} appears to everyone in ${group}. ${first} can change it again when they join.`,
  }
}

// The words the share sheet fills in (04-invite-5); the link goes last, so it survives a
// target that drops a separate url.
export function inviteMessage(view: View, id: MemberId, expenses: number, url: string): string {
  const name = view.members.find((m) => m.id === id)?.name ?? ''
  const waiting = expenses === 0 ? '' : expenses === 1 ? ', and your expense is waiting' : `, and your ${expenses} expenses are waiting`
  return `Join ${view.group?.name ?? ''} on Tally. You’re in as ${name}${waiting}: ${url}`
}

// Remind (DESIGN §10.37): the amount and the group. Tally sends nothing itself.
export function remindMessage(view: View, me: MemberId, id: MemberId): string | null {
  const minor = owesMe(view, me, id)
  if (minor === null) return null
  const { glyph, digits } = currencyOf(view.group?.currency ?? '')
  const money = `${glyph}${glyph.length > 1 ? ' ' : ''}${amount(minor, digits)}`
  const first = firstName(view.members.find((m) => m.id === id)?.name ?? '')
  return `Hi ${first}, a reminder from ${view.group?.name ?? ''} on Tally: you owe me ${money}.`
}

// The invite sheet's note (04-invite-4). The frame's "stops working once Theo has joined" is
// false: a link works until it expires (ADR-0019, DESIGN §9).
export const inviteNote = (view: View, id: MemberId): string => `This link is for ${firstName(view.members.find((m) => m.id === id)?.name ?? '')} only. It works for 7 days.`
