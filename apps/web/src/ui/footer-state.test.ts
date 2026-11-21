import { describe, expect, it } from 'vitest'
import { footerWords, groupsFooterWords } from './footer-state.ts'

const MIN = 60_000

describe('footerWords: the sync footer’s states (screen 15)', () => {
  it('01 when nothing is held and the server is out of reach', () => {
    for (const state of ['offline', 'connecting', 'catching-up', 'stopped'] as const) {
      expect(footerWords({ state, held: 0 }, undefined, 0)).toBe('SAVED ON THIS PHONE · NOTHING WAITING')
    }
  })

  it('02 whenever own records are held, whatever the connection (DESIGN §10.11)', () => {
    expect(footerWords({ state: 'offline', held: 3 }, undefined, 0)).toBe('3 HELD OFFLINE · THEY’LL SEND THEMSELVES')
    expect(footerWords({ state: 'live', held: 1 }, 0, 0)).toBe('1 HELD OFFLINE · THEY’LL SEND THEMSELVES')
  })

  it('04 when live with nothing held; the age appears from one minute (DESIGN §10.25)', () => {
    expect(footerWords({ state: 'live', held: 0 }, 1000, 1000 + MIN - 1)).toBe('EVERYONE’S UP TO DATE')
    expect(footerWords({ state: 'live', held: 0 }, 0, 2 * MIN + 5)).toBe('EVERYONE’S UP TO DATE · 2 MIN AGO')
    expect(footerWords({ state: 'live', held: 0 }, 0, 59 * MIN)).toBe('EVERYONE’S UP TO DATE · 59 MIN AGO')
    expect(footerWords({ state: 'live', held: 0 }, 0, 130 * MIN)).toBe('EVERYONE’S UP TO DATE · 2 HR AGO')
    expect(footerWords({ state: 'live', held: 0 }, 0, 24 * 60 * MIN - 1)).toBe('EVERYONE’S UP TO DATE · 23 HR AGO')
    expect(footerWords({ state: 'live', held: 0 }, 0, 24 * 60 * MIN)).toBe('EVERYONE’S UP TO DATE · 1 DAY AGO')
    expect(footerWords({ state: 'live', held: 0 }, 0, 3 * 24 * 60 * MIN + 5)).toBe('EVERYONE’S UP TO DATE · 3 DAYS AGO')
  })

  it('never prints a clock time (assertion 15)', () => {
    expect(footerWords({ state: 'live', held: 0 }, 0, 26 * 60 * MIN)).not.toMatch(/\d:\d/)
  })
})

describe('groupsFooterWords: the footer on the group list speaks for every group (DESIGN §10.39)', () => {
  const live = (held: number, movedAt?: number) => ({ status: { state: 'live' as const, held }, movedAt })
  const off = (held: number) => ({ status: { state: 'offline' as const, held }, movedAt: undefined })

  it('anything held anywhere is 02, with the sum', () => {
    expect(groupsFooterWords([live(0, 0), off(2), live(1, 0)], 0)).toBe('3 HELD OFFLINE · THEY’LL SEND THEMSELVES')
  })

  it('up to date only when every group is live; the age is the most recent move', () => {
    expect(groupsFooterWords([live(0, 0), live(0, 4 * MIN)], 10 * MIN)).toBe('EVERYONE’S UP TO DATE · 6 MIN AGO')
    expect(groupsFooterWords([live(0, 0), off(0)], 10 * MIN)).toBe('SAVED ON THIS PHONE · NOTHING WAITING')
  })
})
