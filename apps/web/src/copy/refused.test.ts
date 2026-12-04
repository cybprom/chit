import { describe, expect, it } from 'vitest'
import { askForLinkMessage, isRefusal, refusedCopy } from './refused.ts'

describe('a phone the server refused for good (state 07)', () => {
  it('says what can’t reach anyone, why, and the fix where there is one', () => {
    expect(refusedCopy('unauthorized', 3, 'Ski house, Jan')).toEqual({
      title: '3 can’t reach the others',
      body: 'The server doesn’t know this phone in Ski house, Jan any more. What you added is safe on this phone. Ask someone for a new invite link: once you join again, it sends.',
      fix: { kind: 'ask', label: 'Ask for a new link' },
    })
    expect(refusedCopy('protocol', 1, 'X')).toMatchObject({ body: 'This version of Tally is too old for the group’s server. Update Tally and what you added will send.', fix: { kind: 'update', label: 'Update Tally' } })
    expect(refusedCopy('mismatch', 2, 'X')).toMatchObject({ body: 'This phone and the server disagree about what was saved. What you added stays on this phone.', fix: null })
    // A removed phone: no fix, only Save a copy (ADR-0022, owner 2026-12-04).
    expect(refusedCopy('revoked', 2, 'Ski house, Jan')).toEqual({
      title: '2 can’t reach the others',
      body: 'This phone was removed from Ski house, Jan. What you added after that stays on this phone and won’t reach the group.',
      fix: null,
    })
    expect(askForLinkMessage('Ski house, Jan')).toBe('Hi, Tally can’t sync my phone in Ski house, Jan any more. Could you send me a new invite link?')
  })

  it('is only the final reasons; a retried close is not a refusal', () => {
    expect(['unauthorized', 'protocol', 'mismatch', 'revoked'].every((r) => isRefusal(r as never))).toBe(true)
    expect(isRefusal('stalled')).toBe(false)
    expect(isRefusal(undefined)).toBe(false)
  })
})
