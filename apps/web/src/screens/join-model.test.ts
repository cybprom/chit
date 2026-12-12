import { describe, expect, it } from 'vitest'
import type { InviteHint } from '../invite-link.ts'
import { askMessage, cancelledBody, cancelledMessage, expiredBody, joinedNote, joiningTitle, previewBody, refusedSentence, stackOf, waitingWords } from './join-model.ts'

const DAY = 86_400_000
const AT = 1_764_000_000_000
const HINT: InviteHint = { group: 'Ski house, Jan', by: 'Priya S.', as: 'Theo B.', colour: 2, people: 9, expenses: 4, at: AT, faces: [['P', 3], ['Y', 1], ['I', 4], ['M', 5]] }

describe('the join screens (04-join-*)', () => {
  it('say who invited you and who you join as, the expense count as of the invite (DESIGN §10.15)', () => {
    expect(joiningTitle(HINT, 'Theo Brandt')).toBe('You’re joining Ski house, Jan as Theo Brandt')
    expect(previewBody(HINT, 'Theo B.')).toBe('Priya made this link for Theo. When Priya invited you, 4 expenses were waiting. Everyone in the group will see you as Theo B.')
    expect(previewBody({ ...HINT, expenses: 1 }, 'T')).toContain('1 expense was waiting')
    expect(previewBody({ ...HINT, expenses: 0 }, 'T')).toBe('Priya made this link for Theo. Everyone in the group will see you as T.')
  })

  it('stack everyone but the person joining: four faces, then +N', () => {
    expect(stackOf(HINT).faces.map((f) => [f.initial, f.colour])).toEqual([['P', 3], ['Y', 1], ['I', 4], ['M', 5]])
    expect(stackOf(HINT).more).toBe(4)
    expect(stackOf({ ...HINT, people: 2, faces: [['P', 3]] }).more).toBe(0)
  })

  it('wait with no signal, saying it finishes by itself (04-join-5)', () => {
    expect(waitingWords(HINT, 'offline', AT + 30 * DAY)).toEqual([
      'There’s no signal right now. Your phone will finish joining by itself the next time it has some, and everything added for Theo will appear.',
      'You can close Tally. Nothing is lost.',
    ])
  })

  it('wait for an unknown link quietly; from 1 day ask the inviter to open Tally, from 7 also for a new link (DESIGN §10.38)', () => {
    const first = 'Your phone will finish joining by itself, and everything added for Theo will appear.'
    const last = 'You can close Tally. Nothing is lost.'
    expect(waitingWords(HINT, 'not-known', AT + DAY - 1)).toEqual([first, last])
    expect(waitingWords(HINT, 'not-known', AT + DAY)).toEqual([first, 'This link starts working once Priya’s phone has had signal. Ask Priya to open Tally.', last])
    expect(waitingWords(HINT, 'not-known', AT + 7 * DAY - 1)[1]).toBe('This link starts working once Priya’s phone has had signal. Ask Priya to open Tally.')
    expect(waitingWords(HINT, 'not-known', AT + 7 * DAY)).toEqual([first, 'This link starts working once Priya’s phone has had signal. Ask Priya to open Tally, or ask Priya for a new link.', last])
  })

  it('a group of a move link waits on Tally where the link was made, not on an inviter (ADR-0019 amendment 2026-12-12)', () => {
    const own = { ...HINT, by: 'Ade', as: 'Ade' }
    expect(waitingWords(own, 'offline', AT, true)).toEqual([
      'There’s no signal right now. Your phone will finish joining by itself the next time it has some, and everything you added will appear.',
      'You can close Tally. Nothing is lost.',
    ])
    expect(waitingWords(own, 'not-known', AT + DAY - 1, true)).toEqual(['Your phone will finish joining by itself, and everything you added will appear.', 'You can close Tally. Nothing is lost.'])
    expect(waitingWords(own, 'not-known', AT + DAY, true)[1]).toBe('This link starts working once Tally where you made it has had signal. Open Tally there.')
    expect(waitingWords(own, 'not-known', AT + 7 * DAY, true)[1]).toBe('This link starts working once Tally where you made it has had signal. Open Tally there, or make a new move link there.')
  })

  it('say an expired link has expired, and what to do, naming the inviter (04-join-6)', () => {
    expect(expiredBody(HINT)).toBe('Invite links work for 7 days. Ask Priya for a new one; it takes one tap on their side, and everything added for Theo is still there.')
    expect(askMessage(HINT)).toBe('Hi Priya, my Tally invite to Ski house, Jan has expired. Could you send me a new link?')
    expect(refusedSentence(HINT, 'unauthorized')).toBe('This phone can’t join with this link. Ask Priya for a new one.')
    expect(cancelledBody(HINT)).toBe('This link was cancelled. Ask Priya for a new one; it takes one tap on their side, and everything added for Theo is still there.')
    expect(cancelledMessage(HINT)).toBe('Hi Priya, my Tally invite to Ski house, Jan was cancelled. Could you send me a new link?')
    expect(refusedSentence(HINT, 'revoked')).toBe('This phone was removed from Ski house, Jan, so it can’t join again.')
  })

  it('once joined, say so with what was already there (04-join-4)', () => {
    expect(joinedNote('Theo Brandt', 4)).toBe('You joined as Theo Brandt. 4 expenses were already here.')
    expect(joinedNote('Theo Brandt', 0)).toBe('You joined as Theo Brandt.')
  })
})
