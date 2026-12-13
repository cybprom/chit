import type { MemberId, PersonView, View } from 'chit-ledger'
import { describe, expect, it } from 'vitest'
import { testGroup } from '../testing/group.ts'
import { ageWords, inviteMessage, inviteNote, peopleScreen, personSheet, remindMessage } from './people-model.ts'

const ME = 'Ade O.'
const TODAY = '2026-11-26'

// Ade's group: Priya joined and owes Ade 20.00; Theo has no phone; Hanna was invited.
async function skiHouse() {
  const g = await testGroup(ME, 'EUR', 'Ski house, Jan')
  for (const name of ['Priya S.', 'Theo B.', 'Hanna L.']) await g.member(name)
  await g.spend(ME, 4000, [ME, 'Priya S.'], 'Groceries')
  await g.replica.createInvite(g.id('Hanna L.'))
  return g
}

// A phone for `who`, as if their bind had arrived; `removed`: the event that removed it.
const withPhone = (view: View, who: MemberId, event = 'r:1', removed: string | null = null): View => ({
  ...view,
  people: view.people.map((p): PersonView => (p.member === who ? { ...p, phones: [...p.phones, { event, member: who, device: `k-${event}`, invite: null, was: null, removed }] } : p)),
})

// Every invite of `who` revoked.
const revoked = (view: View, who: MemberId): View => ({
  ...view,
  people: view.people.map((p): PersonView => (p.member === who ? { ...p, invites: p.invites.map((i) => ({ ...i, revoked: { event: 'x:9', by: who } })) } : p)),
})

describe('peopleScreen (04-invite-2, -6)', () => {
  it('lists me first as this phone, then each person with where their phone stands', async () => {
    const g = await skiHouse()
    const view = withPhone(g.replica.getSnapshot(), g.id('Priya S.'))
    const screen = peopleScreen(view, g.me, TODAY, () => TODAY)
    expect(screen.group).toBe('Ski house, Jan')
    expect(screen.rows.map((r) => [r.name, r.line, r.chip?.label ?? null, r.chip?.name ?? null])).toEqual([
      ['You', 'This phone · others see you as Ade O.', null, null],
      ['Priya S.', 'Joined', 'Remind', 'Remind Priya'],
      ['Theo B.', 'No phone yet', 'Invite', 'Invite Theo'],
      ['Hanna L.', 'Invited today', 'Resend', 'Resend Hanna’s invite'],
    ])
    expect(screen.rows[0]?.face.initial).toBe('Y')
  })

  it('never offers Remind to someone who owes me nothing', async () => {
    const g = await skiHouse()
    const view = withPhone(withPhone(g.replica.getSnapshot(), g.id('Priya S.')), g.id('Theo B.'))
    expect(peopleScreen(view, g.me, TODAY, () => TODAY).rows.find((r) => r.name === 'Theo B.')?.chip).toBeNull()
  })

  it('says how long ago someone was invited, coarsely (DESIGN §10.29)', () => {
    expect(ageWords('2026-11-26', TODAY)).toBe('today')
    expect(ageWords('2026-11-25', TODAY)).toBe('yesterday')
    expect(ageWords('2026-11-20', TODAY)).toBe('6 days ago')
    // A clock ahead of mine still reads today.
    expect(ageWords('2026-11-27', TODAY)).toBe('today')
  })
})

describe('personSheet (04-invite-3, 04-edit-name-1)', () => {
  it('offers to invite and rename someone with no phone yet', async () => {
    const g = await skiHouse()
    const sheet = personSheet(g.replica.getSnapshot(), g.me, g.id('Theo B.'), TODAY, () => TODAY)
    expect(sheet).toMatchObject({
      title: 'Theo B.',
      line: 'Added by you · no phone yet',
      body: 'Everything added for Theo is kept. When Theo opens their invite link, their phone picks all of it up.',
      invite: 'Invite Theo',
      remind: null,
      edit: 'Edit Theo’s name',
      nameTitle: 'Theo’s name',
      nameNote: 'This is how Theo appears to everyone in Ski house, Jan. Theo can change it again when they join.',
    })
  })

  it('once someone has a phone, only they may rename them (DESIGN §10.6); Remind if they owe me', async () => {
    const g = await skiHouse()
    const view = withPhone(g.replica.getSnapshot(), g.id('Priya S.'))
    expect(personSheet(view, g.me, g.id('Priya S.'), TODAY, () => TODAY)).toMatchObject({ line: 'Added by you · joined', body: null, edit: null, remind: 'Remind Priya' })
    expect(personSheet(view, g.me, g.me, TODAY, () => TODAY)).toMatchObject({ title: 'You', edit: 'Edit your name' })
  })
})

describe('phones and links (ADR-0022, owner 2026-12-04)', () => {
  it('counts only phones not removed, and only links not revoked', async () => {
    const g = await skiHouse()
    const view = revoked(withPhone(g.replica.getSnapshot(), g.id('Priya S.'), 'r:1', 'r:2'), g.id('Hanna L.'))
    const rows = peopleScreen(view, g.me, TODAY, () => TODAY).rows
    expect(rows.find((r) => r.name === 'Priya S.')?.line).toBe('No phone yet')
    expect(rows.find((r) => r.name === 'Hanna L.')?.line).toBe('No phone yet')
    expect(personSheet(view, g.me, g.id('Priya S.'), TODAY, () => TODAY)?.edit).toBe('Edit Priya’s name')
  })

  it('offers another phone for someone who has joined, and cancelling a link nobody used', async () => {
    const g = await skiHouse()
    const view = withPhone(g.replica.getSnapshot(), g.id('Priya S.'))
    expect(personSheet(view, g.me, g.id('Priya S.'), TODAY, () => TODAY)).toMatchObject({ invite: 'Invite another phone', cancel: null })
    expect(personSheet(view, g.me, g.id('Hanna L.'), TODAY, () => TODAY)).toMatchObject({ invite: 'Invite Hanna', cancel: 'Cancel this link' })
    expect(personSheet(revoked(view, g.id('Hanna L.')), g.me, g.id('Hanna L.'), TODAY, () => TODAY)).toMatchObject({ line: 'Added by you · no phone yet', cancel: null })
  })

  // While it can still bind another phone: 7 days from the day it was made (ADR-0022,
  // amendment 2026-12-13).
  it('offers to cancel a link someone already joined through, for 7 days from the day it was made', async () => {
    const g = await skiHouse()
    await g.replica.createInvite(g.id('Priya S.'))
    const made = g.replica.getSnapshot()
    const link = made.people.find((p) => p.member === g.id('Priya S.'))?.invites[0] ?? null
    const view: View = {
      ...made,
      people: made.people.map((p): PersonView => (p.member === g.id('Priya S.') ? { ...p, phones: [{ event: 'r:1', member: p.member, device: 'k', invite: link, was: null, removed: null, added: 9 }] } : p)),
    }
    const on = (day: string) => personSheet(view, g.me, g.id('Priya S.'), TODAY, (e) => (e === link?.event ? day : TODAY))
    expect(on(TODAY)).toMatchObject({ invite: 'Invite another phone', cancel: 'Cancel this link' })
    expect(on('2026-11-19')?.cancel).toBe('Cancel this link')
    expect(on('2026-11-18')?.cancel).toBeNull()
    expect(personSheet(revoked(view, g.id('Priya S.')), g.me, g.id('Priya S.'), TODAY, () => TODAY)?.cancel).toBeNull()
    // A link nobody used keeps its Cancel however old it is.
    expect(personSheet(view, g.me, g.id('Hanna L.'), TODAY, () => '2026-01-01')?.cancel).toBe('Cancel this link')
  })

  it('lists my own phones on my sheet, this one first and never removable, the others each with Remove', async () => {
    const g = await skiHouse()
    const created = g.replica.getSnapshot()
    const here = created.people.find((p) => p.member === g.me)?.phones[0]
    const view = withPhone(withPhone(created, g.me, 'old:1'), g.me, 'gone:1', 'gone:2')
    const sheet = personSheet(view, g.me, g.me, TODAY, (e) => (e === 'old:1' ? '2026-11-24' : TODAY), (e) => e === here?.event)
    expect(sheet?.invite).toBe('Invite another phone')
    expect(sheet?.phones).toEqual([
      { device: here?.device, line: 'This phone', remove: null },
      { device: 'k-old:1', line: 'Another phone · joined 2 days ago', remove: 'Remove the phone that joined 2 days ago' },
    ])
    // Nobody lists another member's phones.
    expect(personSheet(withPhone(view, g.id('Priya S.')), g.me, g.id('Priya S.'), TODAY, () => TODAY)?.phones).toEqual([])
  })
})

describe('messages the share sheet fills in', () => {
  it('an invite names the group, the person and the link, last (04-invite-5)', async () => {
    const g = await skiHouse()
    const view = g.replica.getSnapshot()
    expect(inviteMessage(view, g.id('Theo B.'), 4, 'https://x/j#abc')).toBe('Join Ski house, Jan on Tally. You’re in as Theo B., and your 4 expenses are waiting: https://x/j#abc')
    expect(inviteMessage(view, g.id('Theo B.'), 0, 'L')).toBe('Join Ski house, Jan on Tally. You’re in as Theo B.: L')
    expect(inviteNote(view, g.id('Theo B.'))).toBe('This link is for Theo only. It works for 7 days.')
  })

  it('someone who owes me can be recorded as having paid, the amount they owe pre-filled; never a money move (assertion 05)', async () => {
    const g = await skiHouse()
    const view = g.replica.getSnapshot()
    expect(personSheet(view, g.me, g.id('Priya S.'), TODAY, () => TODAY)).toMatchObject({ received: { words: 'Priya paid me', title: 'Priya paid you', owed: 2000 } })
    expect(personSheet(view, g.me, g.id('Theo B.'), TODAY, () => TODAY)?.received).toBeNull()
    expect(personSheet(view, g.me, g.me, TODAY, () => TODAY)?.received).toBeNull()
  })

  it('a reminder names the amount and the group, and only for someone who owes me (DESIGN §10.37)', async () => {
    const g = await skiHouse()
    const view = g.replica.getSnapshot()
    expect(remindMessage(view, g.me, g.id('Priya S.'))).toBe('Hi Priya, a reminder from Ski house, Jan on Tally: you owe me €20.00.')
    expect(remindMessage(view, g.me, g.id('Theo B.'))).toBeNull()
  })
})
