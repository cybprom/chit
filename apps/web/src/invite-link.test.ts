import { describe, expect, it } from 'vitest'
import { type InviteLink, inviteUrl, readInvite, readInviteUrl } from './invite-link.ts'

const LINK: InviteLink = {
  group: '0a1b2c3d4e5f60718293a4b5c6d7e8f9',
  token: 'BQUFBQUFBQUFBQUFBQUFBQ',
  hint: { group: 'Ski house, Jan', by: 'Priya S.', as: 'Inés R.', colour: 4, people: 9, expenses: 4, at: 1_764_000_000_000, faces: [['P', 3], ['T', 2]] },
}

describe('invite links (ADR-0021)', () => {
  it('round-trips the group, token and hint through the fragment, names in any script', () => {
    const url = inviteUrl('https://tally.example', LINK)
    expect(url.startsWith('https://tally.example/j#')).toBe(true)
    expect(new URL(url).hash).toMatch(/^#[A-Za-z0-9_-]+$/)
    expect(readInvite(new URL(url).hash)).toEqual(LINK)
    expect(readInviteUrl(url)).toEqual(LINK)
  })

  it('keeps the token out of the path and query, so no server sees it', () => {
    const url = new URL(inviteUrl('https://tally.example', LINK))
    expect(url.pathname).toBe('/j')
    expect(url.search).toBe('')
    expect(url.pathname + url.search).not.toContain(LINK.token)
  })

  it('reads a pasted link with spaces around it, and refuses anything that is not one', () => {
    const url = inviteUrl('https://tally.example', LINK)
    expect(readInviteUrl(`  ${url}\n`)).toEqual(LINK)
    for (const bad of ['', 'hello', 'https://tally.example/j', 'https://tally.example/j#', 'https://tally.example/j#notbase64!', `${url.slice(0, -4)}`]) {
      expect(readInviteUrl(bad)).toBeUndefined()
    }
    const wrong = (value: unknown) => `#${Buffer.from(JSON.stringify(value)).toString('base64url')}`
    expect(readInvite(wrong({ v: 2, g: LINK.group, t: LINK.token, h: {} }))).toBeUndefined()
    expect(readInvite(wrong({ v: 1, g: LINK.group, t: 'short', h: LINK.hint }))).toBeUndefined()
    expect(readInvite(wrong({ v: 1, g: LINK.group, t: LINK.token, h: { ...LINK.hint, people: -1 } }))).toBeUndefined()
  })
})
