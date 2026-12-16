import { describe, expect, it } from 'vitest'
import { inviteOfMove, type MoveLink, moveUrl, readMove, readMoveUrl } from './move-link.ts'

const AT = 29_400_000 * 60_000
const group = (n: number, name: string, settled = false) => ({ group: n.toString(16).padStart(32, '0'), token: `B${'ABCDEFGHIJ'[n] ?? 'Q'}UFBQUFBQUFBQUFBQUFBQ`, name, settled })
const MOVE: MoveLink = {
  as: 'Adé',
  colour: 1,
  at: AT,
  groups: [group(1, 'Ski house, Jan'), group(2, 'Flat 4B'), group(3, 'Lisbon'), group(4, 'Film crew'), group(5, 'Book club'), group(6, 'Allotment'), group(7, 'Porto', true), group(8, 'Berlin', true), group(9, 'Камчатка', true)],
}
const ORIGIN = 'https://chit.ilerioluwa.com'

describe('move links (ADR-0019 amendment 2026-12-12)', () => {
  it('round-trips every group, token, name and settled flag through the fragment', () => {
    const url = moveUrl(ORIGIN, MOVE)
    expect(url.startsWith(`${ORIGIN}/m#`)).toBe(true)
    expect(new URL(url).hash).toMatch(/^#[A-Za-z0-9_-]+$/)
    expect(readMove(new URL(url).hash)).toEqual(MOVE)
    expect(readMoveUrl(` ${url}\n`)).toEqual(MOVE)
  })

  it('is not held to the invite link’s 150 characters: nine groups come to about 550', () => {
    const length = moveUrl(ORIGIN, MOVE).length
    expect(length).toBeGreaterThan(150)
    expect(length).toBeLessThan(600)
  })

  it('reads nothing from an invite link, another path, or damage', () => {
    const url = moveUrl(ORIGIN, MOVE)
    expect(readMoveUrl(url.replace('/m#', '/j#'))).toBeUndefined()
    // Cut anywhere, as a chat app or a slow paste can: never a shorter last name.
    for (let end = url.length - 1; end > url.indexOf('#'); end--) expect(readMoveUrl(url.slice(0, end))).toBeUndefined()
    expect(readMoveUrl('not a link')).toBeUndefined()
    expect(readMove('#AAAA')).toBeUndefined()
    expect(readMoveUrl(moveUrl(ORIGIN, { ...MOVE, groups: [] }))).toBeUndefined()
  })

  it('gives each group an ordinary invite for the existing join, as you, from you', () => {
    const [first] = MOVE.groups
    if (first === undefined) throw new Error('no group')
    expect(inviteOfMove(MOVE, first)).toEqual({ group: first.group, token: first.token, hint: { group: 'Ski house, Jan', by: 'Adé', as: 'Adé', colour: 1, people: 0, expenses: 0, at: AT, faces: [] } })
  })
})
