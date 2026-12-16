import { describe, expect, it } from 'vitest'
import { type InviteLink, inviteUrl, MAX_LINK, readInvite, readInviteUrl } from './invite-link.ts'

const AT = 29_400_000 * 60_000
const LINK: InviteLink = {
  group: '0a1b2c3d4e5f60718293a4b5c6d7e8f9',
  token: 'BQUFBQUFBQUFBQUFBQUFBQ',
  hint: { group: 'Ski house, Jan', by: 'Priya', as: 'Inés R.', colour: 4, people: 9, expenses: 4, at: AT, faces: [['P', 3], ['T', 2], ['É', 5], ['M', 5]] },
}
const ORIGIN = 'https://chit.ilerioluwa.com'

describe('invite links (ADR-0021)', () => {
  it('round-trips the group, token and hint through the fragment, names in any script', () => {
    const url = inviteUrl(ORIGIN, LINK)
    expect(url.startsWith(`${ORIGIN}/j#`)).toBe(true)
    expect(new URL(url).hash).toMatch(/^#[A-Za-z0-9_-]+$/)
    expect(readInvite(new URL(url).hash)).toEqual(LINK)
    expect(readInviteUrl(url)).toEqual(LINK)
  })

  it('stays under 150 characters: whole for a usual group, faces then the group name giving way for a long one (owner, 2026-11-26)', () => {
    expect(inviteUrl(ORIGIN, LINK).length).toBeLessThan(MAX_LINK)
    const long = { ...LINK, hint: { ...LINK.hint, group: 'The annual reunion trip to the mountains of northern Portugal, 2027', as: 'Anna-Katharina Oberhauser' } }
    const url = inviteUrl(ORIGIN, long)
    expect(url.length).toBeLessThanOrEqual(MAX_LINK)
    const read = readInviteUrl(url)
    expect(read?.hint.faces).toEqual([])
    expect(read?.hint.as).toBe('Anna-Katharina Oberhauser')
    expect(read?.hint.group).toMatch(/^The annual reun…$/)
    expect(read?.token).toBe(LINK.token)
  })

  it('only the inviter’s first name and the minute travel', () => {
    const read = readInviteUrl(inviteUrl(ORIGIN, { ...LINK, hint: { ...LINK.hint, by: 'Priya Sharma', at: AT + 59_999 } }))
    expect(read?.hint.by).toBe('Priya')
    expect(read?.hint.at).toBe(AT)
  })

  it('keeps the token out of the path and query, so no server sees it', () => {
    const url = new URL(inviteUrl(ORIGIN, LINK))
    expect(url.pathname).toBe('/j')
    expect(url.search).toBe('')
  })

  it('reads a pasted link with spaces around it, and refuses anything that is not one', () => {
    const url = inviteUrl(ORIGIN, LINK)
    expect(readInviteUrl(`  ${url}\n`)).toEqual(LINK)
    for (const bad of ['', 'hello', `${ORIGIN}/j`, `${ORIGIN}/j#`, `${ORIGIN}/j#notbase64!`, url.slice(0, -10), `${ORIGIN}/x#${new URL(url).hash.slice(1)}`]) {
      expect(readInviteUrl(bad)).toBeUndefined()
    }
  })
})
