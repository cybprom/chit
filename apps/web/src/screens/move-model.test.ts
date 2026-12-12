import { describe, expect, it } from 'vitest'
import type { MoveGroup, MoveLink } from '../move-link.ts'
import { moveBody, moveCommand, moveNote, moveTitle } from './move-model.ts'

const g = (name: string, settled = false): MoveGroup => ({ group: '0'.repeat(32), token: 'BQUFBQUFBQUFBQUFBQUFBQ', name, settled })
const move = (groups: MoveGroup[]): MoveLink => ({ as: 'Ade', colour: 1, at: 0, groups })
const NINE = move([g('Ski house, Jan'), g('Flat 4B'), g('Lisbon'), g('Film crew'), g('Book club'), g('Allotment'), g('Porto', true), g('Berlin', true), g('Oslo', true)])

describe('the move screens (14-install-ios-8, -10)', () => {
  it('says the frame’s words for nine groups, three of them settled', () => {
    expect(moveTitle(NINE)).toBe('You’re moving 9 groups to this phone as Ade')
    expect(moveBody(NINE)).toBe('Ski house, Jan, Flat 4B, Lisbon, Film crew, Book club, Allotment and 3 settled groups. Everything that reached the others comes across.')
    expect(moveCommand(NINE)).toBe('Join all 9 as Ade')
    expect(moveNote(NINE.groups, 'Ade')).toBe('One link for all 9 of your groups. Only for your own phones: whoever opens it joins every group as you, Ade.')
  })

  it('names one group instead of counting it', () => {
    const one = move([g('Flat 4B')])
    expect(moveTitle(one)).toBe('You’re moving Flat 4B to this phone as Ade')
    expect(moveBody(one)).toBe('Everything that reached the others comes across.')
    expect(moveCommand(one)).toBe('Join as Ade')
    expect(moveNote(one.groups, 'Ade')).toBe('One link for Flat 4B. Only for your own phones: whoever opens it joins it as you, Ade.')
  })

  it('lists only open groups, or only counts settled ones', () => {
    expect(moveBody(move([g('A'), g('B')]))).toBe('A and B. Everything that reached the others comes across.')
    expect(moveBody(move([g('A', true), g('B', true)]))).toBe('2 settled groups. Everything that reached the others comes across.')
    expect(moveBody(move([g('A'), g('B', true)]))).toBe('A and 1 settled group. Everything that reached the others comes across.')
  })
})
