import { describe, expect, it } from 'vitest'
import { footerLine, groupsFooterLine } from './footer-state.ts'

describe('footerLine: the sync footer’s states (DESIGN §3 Sync footer)', () => {
  it('01: saved on this phone, hollow, whenever nothing is held and the link is not live', () => {
    // 03, catching up, is not built: until it is, catching up reads as 01.
    for (const state of ['connecting', 'offline', 'catching-up', 'stopped'] as const) {
      expect(footerLine({ state, held: 0 })).toEqual({ dot: 'hollow', count: null, words: 'Saved on this phone' })
    }
  })

  it('02: held offline, hollow, with the count apart so it can be set as a figure (assertion 25)', () => {
    expect(footerLine({ state: 'offline', held: 3 })).toEqual({ dot: 'hollow', count: 3, words: 'held offline' })
    expect(footerLine({ state: 'live', held: 1 })).toEqual({ dot: 'hollow', count: 1, words: 'held offline' })
  })

  it('04: up to date, filled, with no age and no clock (assertion 15)', () => {
    expect(footerLine({ state: 'live', held: 0 })).toEqual({ dot: 'filled', count: null, words: 'Up to date' })
  })
})

describe('groupsFooterLine: the footer on the group list speaks for every group', () => {
  const live = (held: number) => ({ status: { state: 'live' as const, held } })
  const off = (held: number) => ({ status: { state: 'offline' as const, held } })

  it('anything held anywhere is 02, with the sum', () => {
    expect(groupsFooterLine([live(0), off(2), live(1)])).toEqual({ dot: 'hollow', count: 3, words: 'held offline' })
  })

  it('up to date only when every group is live', () => {
    expect(groupsFooterLine([live(0), live(0)]).words).toBe('Up to date')
    expect(groupsFooterLine([live(0), off(0)]).words).toBe('Saved on this phone')
    expect(groupsFooterLine([]).words).toBe('Saved on this phone')
  })
})
