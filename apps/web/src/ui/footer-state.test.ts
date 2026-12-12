import { describe, expect, it } from 'vitest'
import { footerLine, groupsFooterLine } from './footer-state.ts'

const catching = (done: number, total: number, held = 0) => ({ state: 'catching-up' as const, held, progress: { done, total } })

describe('footerLine: the sync footer’s states (DESIGN §3 Sync footer)', () => {
  it('01: saved on this phone, hollow, whenever nothing is held, nothing is moving and the link is not live', () => {
    for (const state of ['connecting', 'offline', 'catching-up'] as const) {
      expect(footerLine({ state, held: 0 })).toEqual({ mark: 'hollow', parts: ['Saved on this phone'] })
    }
  })

  it('02: held offline, hollow, with the count apart so it can be set as a figure (assertion 25)', () => {
    expect(footerLine({ state: 'offline', held: 3 })).toEqual({ mark: 'hollow', parts: [3, ' held offline'] })
    expect(footerLine({ state: 'live', held: 1 })).toEqual({ mark: 'hollow', parts: [1, ' held offline'] })
  })

  it('03: catching up, a bar and both counts, over 02 (DESIGN §10.12)', () => {
    expect(footerLine(catching(3, 7))).toEqual({ mark: { done: 3, total: 7 }, parts: ['Catching up, ', 3, ' of ', 7] })
    expect(footerLine(catching(0, 2, 4))).toEqual({ mark: { done: 0, total: 2 }, parts: ['Catching up, ', 0, ' of ', 2] })
  })

  it('03 only while something is moving: a session with nothing to move reads as 01 or 02', () => {
    expect(footerLine(catching(0, 0))).toEqual({ mark: 'hollow', parts: ['Saved on this phone'] })
    expect(footerLine(catching(0, 0, 2))).toEqual({ mark: 'hollow', parts: [2, ' held offline'] })
  })

  it('07: refused for good never says held offline; with nothing held it says it cannot sync', () => {
    expect(footerLine({ state: 'stopped', held: 2 })).toEqual({ mark: 'hollow', parts: [2, ' can’t reach the others'] })
    expect(footerLine({ state: 'stopped', held: 0 })).toEqual({ mark: 'hollow', parts: ['This phone can’t sync with the group'] })
    expect(footerLine({ state: 'stopped', held: 0, reason: 'revoked' })).toEqual({ mark: 'hollow', parts: ['This phone was removed from the group'] })
    expect(groupsFooterLine([{ status: { state: 'stopped', held: 2 } }, { status: { state: 'offline', held: 5 } }]).parts).toEqual([2, ' can’t reach the others'])
  })

  it('04: up to date, filled, with no age and no clock (assertion 15)', () => {
    expect(footerLine({ state: 'live', held: 0 })).toEqual({ mark: 'filled', parts: ['Up to date'] })
  })

  const ines = { face: { key: 'm2', initial: 'I', colour: 4 as const }, name: 'Inés' }
  const theo = { face: { key: 'm3', initial: 'T', colour: 1 as const }, name: 'Theo' }
  const maya = { face: { key: 'm4', initial: 'M', colour: 2 as const }, name: 'Maya' }

  it('05: who is adding, by the first one’s face, naming two and counting the rest in words (§10.21)', () => {
    const live = { state: 'live' as const, held: 0 }
    expect(footerLine(live, [ines])).toEqual({ mark: { presence: ines.face }, parts: ['Inés is adding something'] })
    expect(footerLine(live, [ines, theo]).parts).toEqual(['Inés and Theo are adding something'])
    expect(footerLine(live, [ines, theo, maya]).parts).toEqual(['Inés and 2 others are adding something'])
  })

  it('precedence 06, 03, 02, 05, 04, 01 (§10.12): 05 above up to date, below catching up and held', () => {
    expect(footerLine(catching(3, 7), [ines]).parts).toEqual(['Catching up, ', 3, ' of ', 7])
    expect(footerLine({ state: 'live', held: 2 }, [ines]).parts).toEqual([2, ' held offline'])
    expect(footerLine({ state: 'live', held: 0 }, [ines]).parts).toEqual(['Inés is adding something'])
    expect(footerLine({ state: 'live', held: 0 }, []).parts).toEqual(['Up to date'])
    expect(footerLine({ state: 'stopped', held: 0 }, [ines]).parts).toEqual(['This phone can’t sync with the group'])
  })
})

describe('groupsFooterLine: the footer on the group list speaks for every group', () => {
  const live = (held: number) => ({ status: { state: 'live' as const, held } })
  const off = (held: number) => ({ status: { state: 'offline' as const, held } })

  it('storage risk anywhere wins over held and catching up, counting only the groups at risk; refused wins over it', () => {
    const risky = (held: number) => ({ ...off(held), risk: true })
    expect(groupsFooterLine([off(4), risky(3), live(0)])).toEqual({ mark: 'hollow', parts: [3, ' exist only on this phone'] })
    expect(groupsFooterLine([risky(1)]).parts).toEqual([1, ' exists only on this phone'])
    expect(groupsFooterLine([risky(3), { status: { state: 'stopped' as const, held: 2 } }]).parts).toEqual([2, ' can’t reach the others'])
  })

  it('anything held anywhere is 02, with the sum', () => {
    expect(groupsFooterLine([live(0), off(2), live(1)])).toEqual({ mark: 'hollow', parts: [3, ' held offline'] })
  })

  it('groups catching up add their counts into one 03', () => {
    expect(groupsFooterLine([{ status: catching(1, 4) }, off(2), { status: catching(2, 3) }])).toEqual({
      mark: { done: 3, total: 7 },
      parts: ['Catching up, ', 3, ' of ', 7],
    })
  })

  it('up to date only when every group is live', () => {
    expect(groupsFooterLine([live(0), live(0)]).parts).toEqual(['Up to date'])
    expect(groupsFooterLine([live(0), off(0)]).parts).toEqual(['Saved on this phone'])
    expect(groupsFooterLine([]).parts).toEqual(['Saved on this phone'])
  })
})
